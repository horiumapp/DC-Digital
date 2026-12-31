-- Isola professor_horarios por ano_letivo para que novos anos letivos iniciem sem horários
-- herdados de anos anteriores e o histórico de anos encerrados seja preservado.

ALTER TABLE public.professor_horarios
  ADD COLUMN IF NOT EXISTS ano_letivo text;

UPDATE public.professor_horarios ph
SET ano_letivo = COALESCE(
  (SELECT t.ano_letivo::text FROM public.turmas t WHERE t.id = ph.turma_id LIMIT 1),
  '2026'
)
WHERE ph.ano_letivo IS NULL OR TRIM(ph.ano_letivo) = '';

ALTER TABLE public.professor_horarios
  ALTER COLUMN ano_letivo SET DEFAULT '2026',
  ALTER COLUMN ano_letivo SET NOT NULL;

ALTER TABLE public.professor_horarios
  DROP CONSTRAINT IF EXISTS professor_horarios_professor_escola_tipo_dia_tempo_key;
DROP INDEX IF EXISTS public.professor_horarios_professor_escola_tipo_dia_tempo_key;

CREATE UNIQUE INDEX IF NOT EXISTS professor_horarios_professor_escola_ano_tipo_dia_tempo_key
  ON public.professor_horarios USING btree (professor_id, escola_id, ano_letivo, tipo_grade, dia_semana, tempo_ordem);

CREATE INDEX IF NOT EXISTS idx_professor_horarios_ano_letivo
  ON public.professor_horarios USING btree (ano_letivo);

-- Remove a assinatura antiga de 4 argumentos para evitar ambiguidade no PostgREST
DROP FUNCTION IF EXISTS public.replace_professor_horarios(uuid, uuid, jsonb, text);

CREATE OR REPLACE FUNCTION public.replace_professor_horarios(
  p_professor_id uuid,
  p_escola_id uuid,
  p_horarios jsonb,
  p_tipo_grade text DEFAULT 'REGULAR'::text,
  p_ano_letivo text DEFAULT NULL::text
)
RETURNS void
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
DECLARE
  v_item jsonb;
  v_turma_id uuid;
  v_dia_semana int;
  v_tempo_ordem int;
  v_componente text;
  v_tipo_grade text := UPPER(COALESCE(NULLIF(TRIM(p_tipo_grade), ''), 'REGULAR'));
  v_ano_letivo text := NULLIF(TRIM(p_ano_letivo), '');
  v_turma_ano text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado';
  END IF;

  IF v_tipo_grade NOT IN ('REGULAR', 'RECUPERACAO') THEN
    RAISE EXCEPTION 'Tipo de grade inválido: %', v_tipo_grade;
  END IF;

  IF NOT public.p_escola_permitida(p_escola_id) THEN
    RAISE EXCEPTION 'Acesso negado: usuário sem permissão para esta escola';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.professores WHERE id = p_professor_id) THEN
    RAISE EXCEPTION 'Professor não encontrado: %', p_professor_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.escolas WHERE id = p_escola_id) THEN
    RAISE EXCEPTION 'Escola não encontrada: %', p_escola_id;
  END IF;

  IF jsonb_typeof(p_horarios) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Horários devem ser uma lista';
  END IF;

  IF v_ano_letivo IS NULL AND p_horarios IS NOT NULL AND jsonb_array_length(p_horarios) > 0 THEN
    SELECT t.ano_letivo::text INTO v_ano_letivo
    FROM public.turmas t
    WHERE t.id = ((p_horarios->0)->>'turma_id')::uuid
    LIMIT 1;
  END IF;

  IF v_ano_letivo IS NULL THEN
    SELECT al.ano INTO v_ano_letivo
    FROM public.anos_letivos al
    WHERE al.status = 'ABERTO'
    ORDER BY al.ano DESC
    LIMIT 1;
  END IF;

  v_ano_letivo := COALESCE(v_ano_letivo, '2026');

  PERFORM pg_advisory_xact_lock(
    hashtextextended('schedule:' || p_professor_id::text || ':' || v_ano_letivo || ':' || v_tipo_grade, 0)
  );

  DELETE FROM public.professor_horarios
  WHERE professor_id = p_professor_id
    AND escola_id = p_escola_id
    AND tipo_grade = v_tipo_grade
    AND ano_letivo = v_ano_letivo;

  IF p_horarios IS NOT NULL AND jsonb_array_length(p_horarios) > 0 THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_horarios)
    LOOP
      v_turma_id := (v_item->>'turma_id')::uuid;
      v_dia_semana := (v_item->>'dia_semana')::int;
      v_tempo_ordem := (v_item->>'tempo_ordem')::int;
      v_componente := COALESCE(TRIM(v_item->>'componente'), '');

      IF v_turma_id IS NULL OR v_dia_semana IS NULL OR v_tempo_ordem IS NULL THEN
        RAISE EXCEPTION 'Dados inválidos no item de horário: turma_id, dia_semana e tempo_ordem são obrigatórios';
      END IF;

      IF v_dia_semana NOT BETWEEN 0 AND 6 OR v_tempo_ordem NOT BETWEEN 1 AND 20 OR v_componente = '' THEN
        RAISE EXCEPTION 'Dia, tempo ou componente inválido';
      END IF;

      SELECT t.ano_letivo::text INTO v_turma_ano
      FROM public.turmas t
      WHERE t.id = v_turma_id
      LIMIT 1;

      INSERT INTO public.professor_horarios (
        professor_id,
        turma_id,
        escola_id,
        ano_letivo,
        tipo_grade,
        dia_semana,
        tempo_ordem,
        componente
      ) VALUES (
        p_professor_id,
        v_turma_id,
        p_escola_id,
        COALESCE(v_turma_ano, v_ano_letivo),
        v_tipo_grade,
        v_dia_semana,
        v_tempo_ordem,
        v_componente
      );
    END LOOP;
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.replace_professor_horarios(uuid, uuid, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_professor_horarios(uuid, uuid, jsonb, text, text) TO authenticated;
