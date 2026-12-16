-- Suporte a grade de horário específica para o período de Recuperação (15/12 a 18/12)

ALTER TABLE public.professor_horarios
  ADD COLUMN IF NOT EXISTS tipo_grade text NOT NULL DEFAULT 'REGULAR';

ALTER TABLE public.professor_horarios
  DROP CONSTRAINT IF EXISTS professor_horarios_tipo_grade_check;

ALTER TABLE public.professor_horarios
  ADD CONSTRAINT professor_horarios_tipo_grade_check
  CHECK (tipo_grade IN ('REGULAR', 'RECUPERACAO'));

ALTER TABLE public.professor_horarios
  DROP CONSTRAINT IF EXISTS professor_horarios_professor_escola_dia_tempo_key;

ALTER TABLE public.professor_horarios
  DROP CONSTRAINT IF EXISTS professor_horarios_professor_escola_tipo_dia_tempo_key;

ALTER TABLE public.professor_horarios
  ADD CONSTRAINT professor_horarios_professor_escola_tipo_dia_tempo_key
  UNIQUE (professor_id, escola_id, tipo_grade, dia_semana, tempo_ordem);

CREATE INDEX IF NOT EXISTS idx_professor_horarios_turma_tipo_grade
  ON public.professor_horarios (turma_id, tipo_grade);

CREATE INDEX IF NOT EXISTS idx_professor_horarios_prof_escola_tipo
  ON public.professor_horarios (professor_id, escola_id, tipo_grade);

DROP FUNCTION IF EXISTS public.replace_professor_horarios(uuid, uuid, jsonb);

CREATE OR REPLACE FUNCTION public.replace_professor_horarios(
  p_professor_id uuid,
  p_escola_id uuid,
  p_horarios jsonb,
  p_tipo_grade text DEFAULT 'REGULAR'
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_item jsonb;
  v_turma_id uuid;
  v_dia_semana int;
  v_tempo_ordem int;
  v_componente text;
  v_tipo_grade text := UPPER(COALESCE(NULLIF(TRIM(p_tipo_grade), ''), 'REGULAR'));
BEGIN
  -- 1. Validar autenticação
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Acesso negado: usuário não autenticado';
  END IF;

  -- 2. Validar tipo_grade
  IF v_tipo_grade NOT IN ('REGULAR', 'RECUPERACAO') THEN
    RAISE EXCEPTION 'Tipo de grade inválido: %', v_tipo_grade;
  END IF;

  -- 3. Validar perfil e permissão para a escola
  IF NOT public.p_escola_permitida(p_escola_id) THEN
    RAISE EXCEPTION 'Acesso negado: usuário sem permissão para esta escola';
  END IF;

  -- 4. Validar se o professor existe
  IF NOT EXISTS (SELECT 1 FROM public.professores WHERE id = p_professor_id) THEN
    RAISE EXCEPTION 'Professor não encontrado: %', p_professor_id;
  END IF;

  -- 5. Validar se a escola existe
  IF NOT EXISTS (SELECT 1 FROM public.escolas WHERE id = p_escola_id) THEN
    RAISE EXCEPTION 'Escola não encontrada: %', p_escola_id;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('schedule:' || p_professor_id::text || ':' || v_tipo_grade, 0));
  IF jsonb_typeof(p_horarios) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Horários devem ser uma lista';
  END IF;

  -- 6. Excluir horários antigos do professor nesta escola para o tipo_grade alvo
  DELETE FROM public.professor_horarios
  WHERE professor_id = p_professor_id
    AND escola_id = p_escola_id
    AND tipo_grade = v_tipo_grade;

  -- 7. Inserir novos horários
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

      INSERT INTO public.professor_horarios (
        professor_id,
        turma_id,
        escola_id,
        tipo_grade,
        dia_semana,
        tempo_ordem,
        componente
      ) VALUES (
        p_professor_id,
        v_turma_id,
        p_escola_id,
        v_tipo_grade,
        v_dia_semana,
        v_tempo_ordem,
        v_componente
      );
    END LOOP;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_professor_horarios(uuid, uuid, jsonb, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.replace_professor_horarios(uuid, uuid, jsonb, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.replace_professor_horarios(uuid, uuid, jsonb, text) TO authenticated;

DROP FUNCTION IF EXISTS public.get_horario_turma_aluno();

CREATE OR REPLACE FUNCTION public.get_horario_turma_aluno()
RETURNS TABLE (
  dia_semana integer,
  tempo_ordem integer,
  componente text,
  professor_nome text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    ph.dia_semana,
    ph.tempo_ordem,
    ph.componente,
    p.nome AS professor_nome
  FROM public.professor_horarios ph
  JOIN public.professores p ON p.id = ph.professor_id
  WHERE ph.tipo_grade = 'REGULAR'
    AND EXISTS (
      SELECT 1
      FROM public.alunos a
      WHERE a.turma_id = ph.turma_id
        AND public.aluno_e_o_proprio(a.id)
    )
  ORDER BY ph.tempo_ordem, ph.dia_semana, ph.componente;
$$;

REVOKE ALL ON FUNCTION public.get_horario_turma_aluno() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_horario_turma_aluno() TO authenticated;

UPDATE public.periodos_letivos
SET data_inicio = '2026-12-15',
    data_fim = '2026-12-18'
WHERE ano = 2026
  AND periodo = 'RECUPERAÇÃO';
