-- Permite que ADMIN sempre edite anos letivos encerrados e possa habilitar ou revogar
-- a edição de anos encerrados para outros perfis (GESTOR_SEMEC, GESTOR, SECRETARIO, PROFESSOR).

ALTER TABLE public.anos_letivos
  ADD COLUMN IF NOT EXISTS perfis_edicao_liberada text[] NOT NULL DEFAULT '{}'::text[];

-- Atualiza validação de alteração em anos_letivos para proteger também perfis_edicao_liberada
CREATE OR REPLACE FUNCTION public.validar_reabertura_ano_letivo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := upper(coalesce(public.get_user_role(), ''));
BEGIN
  IF OLD.status = 'ENCERRADO' AND NEW.status <> 'ENCERRADO' THEN
    IF v_role <> 'ADMIN' THEN
      RAISE EXCEPTION 'Apenas ADMIN pode reabrir formalmente um ano letivo encerrado.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.audit_log (user_id, action, table_name, record_id)
    VALUES (auth.uid(), 'REABRIR_ANO_LETIVO', 'anos_letivos', OLD.ano);
  END IF;

  IF OLD.perfis_edicao_liberada IS DISTINCT FROM NEW.perfis_edicao_liberada THEN
    IF v_role <> 'ADMIN' THEN
      RAISE EXCEPTION 'Apenas ADMIN pode alterar permissões de edição de ano encerrado.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.audit_log (user_id, action, table_name, record_id)
    VALUES (auth.uid(), 'ALTERAR_PERFIS_EDICAO_ANO_ENCERRADO', 'anos_letivos', OLD.ano);
  END IF;

  RETURN NEW;
END;
$$;

-- Atualiza trigger de bloqueio para liberar ADMIN e perfis explicitamente habilitados no ano
CREATE OR REPLACE FUNCTION public.bloquear_mutacao_ano_encerrado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_turma_id uuid;
  v_status text;
  v_perfis_liberados text[];
  v_role text := upper(coalesce(public.get_user_role(), ''));
BEGIN
  IF TG_TABLE_NAME = 'notas' THEN
    SELECT av.turma_id INTO v_turma_id
    FROM public.avaliacoes av
    WHERE av.id = COALESCE(NEW.avaliacao_id, OLD.avaliacao_id);
  ELSE
    v_turma_id := COALESCE(NEW.turma_id, OLD.turma_id);
  END IF;

  IF v_turma_id IS NOT NULL THEN
    SELECT al.status, COALESCE(al.perfis_edicao_liberada, '{}'::text[])
    INTO v_status, v_perfis_liberados
    FROM public.turmas t
    JOIN public.anos_letivos al ON al.ano = t.ano_letivo::text
    WHERE t.id = v_turma_id
    LIMIT 1;

    IF v_status = 'ENCERRADO' THEN
      IF v_role = 'ADMIN' OR (v_role <> '' AND v_role = ANY(v_perfis_liberados)) THEN
        IF TG_OP = 'DELETE' THEN
          RETURN OLD;
        END IF;
        RETURN NEW;
      END IF;

      RAISE EXCEPTION 'Ano letivo encerrado: registros em modo somente leitura.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

-- RPC exclusiva para ADMIN habilitar/revogar perfis que podem editar um ano letivo encerrado
CREATE OR REPLACE FUNCTION public.atualizar_permissao_edicao_ano_encerrado(
  p_ano text,
  p_perfis text[] DEFAULT '{}'::text[]
)
RETURNS public.anos_letivos
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := upper(coalesce(public.get_user_role(), ''));
  v_perfis_validos text[];
  v_row public.anos_letivos;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária.' USING ERRCODE = '42501';
  END IF;

  IF v_role <> 'ADMIN' THEN
    RAISE EXCEPTION 'Acesso negado: apenas ADMIN pode gerenciar permissões de edição em anos encerrados.' USING ERRCODE = '42501';
  END IF;

  IF p_ano IS NULL OR p_ano !~ '^\d{4}$' THEN
    RAISE EXCEPTION 'Ano letivo inválido.' USING ERRCODE = '22023';
  END IF;

  SELECT COALESCE(array_agg(DISTINCT upper(p)), '{}'::text[])
  INTO v_perfis_validos
  FROM unnest(COALESCE(p_perfis, '{}'::text[])) AS p
  WHERE upper(p) IN ('GESTOR_SEMEC', 'GESTOR', 'SECRETARIO', 'PROFESSOR');

  UPDATE public.anos_letivos
  SET perfis_edicao_liberada = v_perfis_validos
  WHERE ano = p_ano
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ano letivo % não encontrado.', p_ano USING ERRCODE = 'P0002';
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.atualizar_permissao_edicao_ano_encerrado(text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.atualizar_permissao_edicao_ano_encerrado(text, text[]) TO authenticated;
