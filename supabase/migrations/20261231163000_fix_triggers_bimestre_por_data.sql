-- Corrige triggers de bloqueio por bimestre fechado:
-- 1) trg_check_bimestre_aberto_conteudos e trg_check_bimestre_aberto_frequencias
--    antes bloqueavam TODA a disciplina se qualquer bimestre estivesse fechado.
--    Agora resolvem exatamente o bimestre da data (NEW.data) via calendario_periodos.
-- 2) trg_check_bimestre_aberto_avaliacoes e trg_check_bimestre_aberto_notas
--    passam a normalizar o nome do bimestre ('1. BIMESTRE' == '1º Bimestre').

CREATE OR REPLACE FUNCTION public.normalizar_chave_bimestre(p_bimestre text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_txt text := upper(trim(coalesce(p_bimestre, '')));
  v_dig text;
BEGIN
  IF v_txt = '' THEN
    RETURN '';
  END IF;
  IF v_txt LIKE '%RECUP%' THEN
    RETURN 'RECUPERACAO';
  END IF;
  IF v_txt NOT LIKE '%SEMESTRE%' THEN
    v_dig := substring(v_txt FROM '^[1-4]');
    IF v_dig IS NOT NULL THEN
      RETURN v_dig;
    END IF;
  END IF;
  RETURN v_txt;
END;
$$;

CREATE OR REPLACE FUNCTION public.resolver_bimestre_por_data(p_turma_id uuid, p_data date)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cal_id uuid;
  v_ano text;
  v_codigo text;
  v_nome text;
  v_mmdd text;
BEGIN
  IF p_data IS NULL THEN
    RETURN '';
  END IF;

  SELECT t.calendario_id, t.ano_letivo::text
    INTO v_cal_id, v_ano
    FROM public.turmas t
    WHERE t.id = p_turma_id
    LIMIT 1;

  IF v_cal_id IS NOT NULL THEN
    SELECT cp.codigo, cp.nome
      INTO v_codigo, v_nome
      FROM public.calendario_periodos cp
      WHERE cp.calendario_id = v_cal_id
        AND p_data BETWEEN cp.data_inicio AND cp.data_fim
        AND (upper(coalesce(cp.codigo, '')) LIKE '%BIMESTRE%' OR upper(coalesce(cp.codigo, '')) LIKE '%RECUP%' OR upper(coalesce(cp.nome, '')) LIKE '%BIMESTRE%' OR upper(coalesce(cp.nome, '')) LIKE '%RECUP%')
      ORDER BY (cp.data_fim - cp.data_inicio) ASC
      LIMIT 1;
  END IF;

  IF v_codigo IS NULL AND v_nome IS NULL THEN
    SELECT cp.codigo, cp.nome
      INTO v_codigo, v_nome
      FROM public.calendario_periodos cp
      JOIN public.calendarios_letivos cl ON cl.id = cp.calendario_id
      WHERE (v_ano IS NULL OR cl.ano_letivo::text = v_ano)
        AND p_data BETWEEN cp.data_inicio AND cp.data_fim
        AND (upper(coalesce(cp.codigo, '')) LIKE '%BIMESTRE%' OR upper(coalesce(cp.codigo, '')) LIKE '%RECUP%' OR upper(coalesce(cp.nome, '')) LIKE '%BIMESTRE%' OR upper(coalesce(cp.nome, '')) LIKE '%RECUP%')
      ORDER BY (cp.data_fim - cp.data_inicio) ASC
      LIMIT 1;
  END IF;

  IF v_codigo IS NOT NULL OR v_nome IS NOT NULL THEN
    RETURN public.normalizar_chave_bimestre(coalesce(v_codigo, v_nome));
  END IF;

  -- Fallback padrão por mês/dia
  v_mmdd := to_char(p_data, 'MM-DD');
  IF v_mmdd <= '04-23' THEN RETURN '1';
  ELSIF v_mmdd <= '07-07' THEN RETURN '2';
  ELSIF v_mmdd <= '09-24' THEN RETURN '3';
  ELSIF v_mmdd <= '12-14' THEN RETURN '4';
  ELSE RETURN 'RECUPERACAO';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_check_bimestre_aberto_conteudos()
RETURNS trigger
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_bim_chave text;
BEGIN
  IF (SELECT public.get_user_role()) = 'ADMIN' THEN
    RETURN NEW;
  END IF;

  v_bim_chave := public.resolver_bimestre_por_data(NEW.turma_id, NEW.data::date);

  IF EXISTS (
    SELECT 1 FROM public.fechamentos_bimestres fb
    WHERE fb.turma_id = NEW.turma_id
      AND upper(trim(fb.disciplina)) = upper(trim(NEW.disciplina))
      AND public.normalizar_chave_bimestre(fb.bimestre) = v_bim_chave
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: os conteúdos desta turma, disciplina e bimestre já foram fechados pela secretaria (ou o prazo de reabertura temporária expirou).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_check_bimestre_aberto_frequencias()
RETURNS trigger
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_bim_chave text;
BEGIN
  IF (SELECT public.get_user_role()) = 'ADMIN' THEN
    RETURN NEW;
  END IF;

  v_bim_chave := public.resolver_bimestre_por_data(NEW.turma_id, NEW.data::date);

  IF EXISTS (
    SELECT 1 FROM public.fechamentos_bimestres fb
    WHERE fb.turma_id = NEW.turma_id
      AND upper(trim(fb.disciplina)) = upper(trim(NEW.disciplina))
      AND public.normalizar_chave_bimestre(fb.bimestre) = v_bim_chave
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: o período letivo desta turma, disciplina e bimestre já foi fechado pela secretaria (ou o prazo de reabertura temporária expirou).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_check_bimestre_aberto_avaliacoes()
RETURNS trigger
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF (SELECT public.get_user_role()) = 'ADMIN' THEN
    RETURN NEW;
  END IF;

  IF NEW.bimestre IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.fechamentos_bimestres fb
    WHERE fb.turma_id = NEW.turma_id
      AND upper(trim(fb.disciplina)) = upper(trim(NEW.disciplina))
      AND public.normalizar_chave_bimestre(fb.bimestre) = public.normalizar_chave_bimestre(NEW.bimestre)
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: as avaliações deste período já foram fechadas pela secretaria (ou o prazo de reabertura temporária expirou).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_check_bimestre_aberto_notas()
RETURNS trigger
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_turma_id uuid;
  v_disciplina text;
  v_bimestre text;
BEGIN
  IF (SELECT public.get_user_role()) = 'ADMIN' THEN
    RETURN NEW;
  END IF;

  SELECT av.turma_id, av.disciplina, av.bimestre
    INTO v_turma_id, v_disciplina, v_bimestre
    FROM public.avaliacoes av
    WHERE av.id = NEW.avaliacao_id;

  IF v_turma_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF v_bimestre IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.fechamentos_bimestres fb
    WHERE fb.turma_id = v_turma_id
      AND upper(trim(fb.disciplina)) = upper(trim(v_disciplina))
      AND public.normalizar_chave_bimestre(fb.bimestre) = public.normalizar_chave_bimestre(v_bimestre)
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: as notas deste bimestre já foram fechadas pela secretaria (ou o prazo de reabertura temporária expirou).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.normalizar_chave_bimestre(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalizar_chave_bimestre(text) TO authenticated;

REVOKE ALL ON FUNCTION public.resolver_bimestre_por_data(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolver_bimestre_por_data(uuid, date) TO authenticated;
