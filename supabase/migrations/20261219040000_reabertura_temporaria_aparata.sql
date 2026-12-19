BEGIN;

-- =============================================================================
-- 1. Coluna reaberto_ate em fechamentos_bimestres
-- =============================================================================
ALTER TABLE public.fechamentos_bimestres
  ADD COLUMN IF NOT EXISTS reaberto_ate timestamptz NULL;

-- =============================================================================
-- 2. Tabela public.solicitacoes_reabertura
-- =============================================================================
CREATE TABLE IF NOT EXISTS public.solicitacoes_reabertura (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL REFERENCES public.turmas(id) ON DELETE CASCADE,
  disciplina text NOT NULL,
  periodo text NOT NULL,
  solicitante_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  motivo text NOT NULL CHECK (char_length(btrim(motivo)) BETWEEN 10 AND 500),
  status text NOT NULL DEFAULT 'PENDENTE'
    CHECK (status IN ('PENDENTE', 'APROVADA', 'RECUSADA', 'EXPIRADA', 'CANCELADA')),
  aprovado_por uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
  decisao_observacao text NULL,
  reaberto_ate timestamptz NULL,
  decidido_em timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_solicitacoes_reabertura_pendente
  ON public.solicitacoes_reabertura (turma_id, disciplina, periodo)
  WHERE status = 'PENDENTE';

CREATE INDEX IF NOT EXISTS idx_solicitacoes_reabertura_turma_status
  ON public.solicitacoes_reabertura (turma_id, status, created_at DESC);

-- =============================================================================
-- 3. RLS rigorosa em public.solicitacoes_reabertura
-- =============================================================================
ALTER TABLE public.solicitacoes_reabertura ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.solicitacoes_reabertura FROM PUBLIC, anon;
GRANT SELECT, INSERT ON public.solicitacoes_reabertura TO authenticated;

DROP POLICY IF EXISTS solicitacoes_reabertura_select_policy ON public.solicitacoes_reabertura;
CREATE POLICY solicitacoes_reabertura_select_policy
  ON public.solicitacoes_reabertura
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1
        FROM public.turmas t
        WHERE t.id = solicitacoes_reabertura.turma_id
          AND public.p_escola_permitida(t.escola_id)
      )
    )
    OR (
      (SELECT public.get_user_role()) = 'PROFESSOR'
      AND (
        solicitante_id = (SELECT auth.uid())
        OR public.professor_tem_acesso_a_turma_disciplina(turma_id, disciplina)
      )
    )
  );

DROP POLICY IF EXISTS solicitacoes_reabertura_insert_policy ON public.solicitacoes_reabertura;
CREATE POLICY solicitacoes_reabertura_insert_policy
  ON public.solicitacoes_reabertura
  FOR INSERT
  TO authenticated
  WITH CHECK (
    solicitante_id = (SELECT auth.uid())
    AND status = 'PENDENTE'
    AND aprovado_por IS NULL
    AND reaberto_ate IS NULL
    AND decidido_em IS NULL
    AND (
      (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
      OR (
        (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
        AND EXISTS (
          SELECT 1
          FROM public.turmas t
          WHERE t.id = solicitacoes_reabertura.turma_id
            AND public.p_escola_permitida(t.escola_id)
        )
      )
      OR (
        (SELECT public.get_user_role()) = 'PROFESSOR'
        AND public.professor_tem_acesso_a_turma_disciplina(turma_id, disciplina)
      )
    )
  );

DROP POLICY IF EXISTS solicitacoes_reabertura_no_direct_update ON public.solicitacoes_reabertura;
CREATE POLICY solicitacoes_reabertura_no_direct_update
  ON public.solicitacoes_reabertura
  FOR UPDATE
  TO authenticated
  USING (false);

-- =============================================================================
-- 4. RPC segura para decidir solicitação de reabertura
-- =============================================================================
CREATE OR REPLACE FUNCTION public.decidir_solicitacao_reabertura(
  p_solicitacao_id uuid,
  p_aprovar boolean,
  p_horas_validade int DEFAULT 48,
  p_observacao text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid;
  v_role text;
  v_sol record;
  v_escola_id uuid;
  v_reaberto_ate timestamptz;
  v_obs text;
  v_status text;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado.' USING ERRCODE = '42501';
  END IF;

  v_role := public.get_user_role();
  IF v_role NOT IN ('ADMIN', 'GESTOR_SEMEC', 'GESTOR', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Acesso negado: apenas gestão escolar ou rede pode decidir reaberturas.'
      USING ERRCODE = '42501';
  END IF;

  SELECT s.*, t.escola_id
    INTO v_sol
    FROM public.solicitacoes_reabertura s
    JOIN public.turmas t ON t.id = s.turma_id
   WHERE s.id = p_solicitacao_id
   FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Solicitação de reabertura não encontrada.' USING ERRCODE = 'P0002';
  END IF;

  v_escola_id := v_sol.escola_id;
  IF v_role IN ('GESTOR', 'SECRETARIO') AND NOT public.p_escola_permitida(v_escola_id) THEN
    RAISE EXCEPTION 'Acesso negado: solicitação pertence a outra escola.'
      USING ERRCODE = '42501';
  END IF;

  IF v_sol.status <> 'PENDENTE' THEN
    RAISE EXCEPTION 'Esta solicitação já foi processada (%).', v_sol.status
      USING ERRCODE = 'P0001';
  END IF;

  v_obs := NULLIF(btrim(COALESCE(p_observacao, '')), '');

  IF p_aprovar THEN
    IF p_horas_validade IS NULL OR p_horas_validade < 1 OR p_horas_validade > 168 THEN
      RAISE EXCEPTION 'Prazo de validade inválido: informe entre 1 e 168 horas.'
        USING ERRCODE = '22023';
    END IF;

    v_reaberto_ate := now() + make_interval(hours => p_horas_validade);
    v_status := 'APROVADA';

    UPDATE public.solicitacoes_reabertura
       SET status = v_status,
           aprovado_por = v_uid,
           decisao_observacao = v_obs,
           reaberto_ate = v_reaberto_ate,
           decidido_em = now()
     WHERE id = p_solicitacao_id;

    UPDATE public.fechamentos_bimestres
       SET reaberto_ate = v_reaberto_ate
     WHERE turma_id = v_sol.turma_id
       AND disciplina = v_sol.disciplina
       AND bimestre = v_sol.periodo;

    IF NOT FOUND THEN
      INSERT INTO public.fechamentos_bimestres (
        turma_id, disciplina, bimestre, status, usuario_fechamento_id, reaberto_ate
      ) VALUES (
        v_sol.turma_id, v_sol.disciplina, v_sol.periodo, 'FECHADO', v_uid, v_reaberto_ate
      );
    END IF;

    INSERT INTO public.audit_log (user_id, action, table_name, record_id)
    VALUES (v_uid, 'REABERTURA_TEMPORARIA_APROVADA', 'solicitacoes_reabertura', p_solicitacao_id::text);
  ELSE
    IF v_obs IS NULL THEN
      RAISE EXCEPTION 'Informe uma observação obrigatória ao recusar a solicitação.'
        USING ERRCODE = '22023';
    END IF;

    v_status := 'RECUSADA';
    v_reaberto_ate := NULL;

    UPDATE public.solicitacoes_reabertura
       SET status = v_status,
           aprovado_por = v_uid,
           decisao_observacao = v_obs,
           reaberto_ate = NULL,
           decidido_em = now()
     WHERE id = p_solicitacao_id;

    INSERT INTO public.audit_log (user_id, action, table_name, record_id)
    VALUES (v_uid, 'REABERTURA_TEMPORARIA_RECUSADA', 'solicitacoes_reabertura', p_solicitacao_id::text);
  END IF;

  RETURN jsonb_build_object(
    'id', p_solicitacao_id,
    'status', v_status,
    'reaberto_ate', v_reaberto_ate,
    'decidido_em', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.decidir_solicitacao_reabertura(uuid, boolean, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decidir_solicitacao_reabertura(uuid, boolean, int, text) TO authenticated;

-- =============================================================================
-- 5. Função opcional para expirar solicitações vencidas
-- =============================================================================
CREATE OR REPLACE FUNCTION public.expirar_reaberturas_vencidas()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count int;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 0;
  END IF;

  UPDATE public.solicitacoes_reabertura
     SET status = 'EXPIRADA'
   WHERE status = 'APROVADA'
     AND reaberto_ate IS NOT NULL
     AND reaberto_ate <= now();

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.expirar_reaberturas_vencidas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.expirar_reaberturas_vencidas() TO authenticated;

-- =============================================================================
-- 6. Triggers de trava automática por prazo em frequencias, notas, avaliacoes e conteudos
-- =============================================================================
CREATE OR REPLACE FUNCTION public.trg_check_bimestre_aberto_frequencias()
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

  IF EXISTS (
    SELECT 1 FROM public.fechamentos_bimestres fb
    WHERE fb.turma_id = NEW.turma_id
      AND fb.disciplina = NEW.disciplina
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: o período letivo desta turma e disciplina já foi fechado pela secretaria (ou o prazo de reabertura temporária expirou).'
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
      AND fb.disciplina = v_disciplina
      AND fb.bimestre = v_bimestre
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: as notas deste bimestre já foram fechadas pela secretaria (ou o prazo de reabertura temporária expirou).'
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
      AND fb.disciplina = NEW.disciplina
      AND fb.bimestre = NEW.bimestre
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: as avaliações deste período já foram fechadas pela secretaria (ou o prazo de reabertura temporária expirou).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_check_bimestre_aberto_conteudos()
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

  IF EXISTS (
    SELECT 1 FROM public.fechamentos_bimestres fb
    WHERE fb.turma_id = NEW.turma_id
      AND fb.disciplina = NEW.disciplina
      AND fb.status = 'FECHADO'
      AND (fb.reaberto_ate IS NULL OR fb.reaberto_ate <= now())
  ) THEN
    RAISE EXCEPTION 'Operação bloqueada: os conteúdos desta turma e disciplina já foram fechados pela secretaria (ou o prazo de reabertura temporária expirou).'
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_bimestre_avaliacoes_trigger ON public.avaliacoes;
CREATE TRIGGER check_bimestre_avaliacoes_trigger
  BEFORE INSERT OR UPDATE ON public.avaliacoes
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_check_bimestre_aberto_avaliacoes();

DROP TRIGGER IF EXISTS check_bimestre_conteudos_trigger ON public.conteudos;
CREATE TRIGGER check_bimestre_conteudos_trigger
  BEFORE INSERT OR UPDATE ON public.conteudos
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_check_bimestre_aberto_conteudos();

COMMIT;
