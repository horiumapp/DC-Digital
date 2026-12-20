-- FASE 7: Atendimento Educacional Especializado (AEE).
-- Estrutura propria que preserva a matricula regular do aluno e mantem
-- compatibilidade automatica com o campo legado public.alunos.aee_ativo.

CREATE TABLE IF NOT EXISTS public.atendimentos_educacionais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE CASCADE,
  aluno_id uuid NOT NULL REFERENCES public.alunos(id) ON DELETE CASCADE,
  escola_id uuid NOT NULL REFERENCES public.escolas(id) ON DELETE CASCADE,
  escola_atendimento_id uuid NOT NULL REFERENCES public.escolas(id) ON DELETE CASCADE,
  tipo_atendimento text NOT NULL DEFAULT 'AEE'
    CHECK (tipo_atendimento IN ('AEE', 'SRM', 'ACOMPANHAMENTO_ESPECIALIZADO', 'OUTRO')),
  sala_recursos text NULL,
  profissional_responsavel_id uuid NULL REFERENCES public.professores(id) ON DELETE SET NULL,
  profissional_responsavel_nome text NULL,
  organizacao_atendimento text NULL,
  plano_atendimento text NULL,
  data_inicio date NOT NULL DEFAULT CURRENT_DATE,
  data_encerramento date NULL,
  ativo boolean NOT NULL DEFAULT true,
  observacoes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (data_encerramento IS NULL OR data_encerramento >= data_inicio)
);

CREATE INDEX IF NOT EXISTS idx_atendimentos_aluno
  ON public.atendimentos_educacionais (aluno_id, ativo);

CREATE INDEX IF NOT EXISTS idx_atendimentos_escola
  ON public.atendimentos_educacionais (escola_id, ativo);

CREATE INDEX IF NOT EXISTS idx_atendimentos_escola_srm
  ON public.atendimentos_educacionais (escola_atendimento_id, ativo);

CREATE INDEX IF NOT EXISTS idx_atendimentos_rede
  ON public.atendimentos_educacionais (rede_id);

-- Validacao de coerencia de rede entre aluno/escola/escola de atendimento
CREATE OR REPLACE FUNCTION public.validar_atendimento_educacional()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_escola_rede_id uuid;
  v_srm_rede_id uuid;
BEGIN
  SELECT rede_id INTO v_escola_rede_id FROM public.escolas WHERE id = NEW.escola_id;
  SELECT rede_id INTO v_srm_rede_id FROM public.escolas WHERE id = NEW.escola_atendimento_id;

  IF NEW.rede_id IS NULL THEN
    NEW.rede_id := v_escola_rede_id;
  END IF;

  IF v_escola_rede_id IS NOT NULL AND v_srm_rede_id IS NOT NULL AND v_escola_rede_id <> v_srm_rede_id THEN
    RAISE EXCEPTION 'A escola de atendimento deve pertencer à mesma rede da escola de matrícula.'
      USING ERRCODE = '23514';
  END IF;

  IF v_escola_rede_id IS NOT NULL AND NEW.rede_id IS NOT NULL AND NEW.rede_id <> v_escola_rede_id THEN
    RAISE EXCEPTION 'O atendimento educacional não pertence à mesma rede da escola.'
      USING ERRCODE = '23514';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_atendimentos_educacionais_validar ON public.atendimentos_educacionais;
CREATE TRIGGER trg_atendimentos_educacionais_validar
  BEFORE INSERT OR UPDATE ON public.atendimentos_educacionais
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_atendimento_educacional();

-- Compatibilidade com o campo legado public.alunos.aee_ativo
CREATE OR REPLACE FUNCTION public.sync_aluno_aee_ativo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_aluno_id uuid;
  v_tem_ativo boolean;
BEGIN
  v_aluno_id := COALESCE(NEW.aluno_id, OLD.aluno_id);

  SELECT EXISTS (
    SELECT 1
    FROM public.atendimentos_educacionais
    WHERE aluno_id = v_aluno_id
      AND ativo = true
      AND (data_encerramento IS NULL OR data_encerramento >= CURRENT_DATE)
  ) INTO v_tem_ativo;

  UPDATE public.alunos
  SET aee_ativo = v_tem_ativo
  WHERE id = v_aluno_id;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_aluno_aee_ativo ON public.atendimentos_educacionais;
CREATE TRIGGER trg_sync_aluno_aee_ativo
  AFTER INSERT OR UPDATE OR DELETE ON public.atendimentos_educacionais
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_aluno_aee_ativo();

-- RLS restrito (dados sensiveis / LGPD)
ALTER TABLE public.atendimentos_educacionais ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS atendimentos_select ON public.atendimentos_educacionais;
CREATE POLICY atendimentos_select ON public.atendimentos_educacionais
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND (public.p_escola_rede_permitida(escola_id) OR public.p_escola_rede_permitida(escola_atendimento_id))
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND (escola_id = public.get_user_escola_id() OR escola_atendimento_id = public.get_user_escola_id())
    )
    OR (
      (SELECT public.get_user_role()) = 'PROFESSOR'
      AND (
        EXISTS (
          SELECT 1 FROM public.professores p
          WHERE p.id = profissional_responsavel_id
            AND p.usuario_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1 FROM public.alunos a
          WHERE a.id = aluno_id
            AND a.turma_id IS NOT NULL
            AND public.professor_tem_acesso_a_turma(a.turma_id)
        )
      )
    )
    OR public.aluno_e_o_proprio(aluno_id)
  );

DROP POLICY IF EXISTS atendimentos_insert ON public.atendimentos_educacionais;
CREATE POLICY atendimentos_insert ON public.atendimentos_educacionais
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND (public.p_escola_permitida(escola_id) OR public.p_escola_permitida(escola_atendimento_id))
    )
  );

DROP POLICY IF EXISTS atendimentos_update ON public.atendimentos_educacionais;
CREATE POLICY atendimentos_update ON public.atendimentos_educacionais
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND (public.p_escola_permitida(escola_id) OR public.p_escola_permitida(escola_atendimento_id))
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND (public.p_escola_permitida(escola_id) OR public.p_escola_permitida(escola_atendimento_id))
    )
  );

DROP POLICY IF EXISTS atendimentos_delete ON public.atendimentos_educacionais;
CREATE POLICY atendimentos_delete ON public.atendimentos_educacionais
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND (public.p_escola_permitida(escola_id) OR public.p_escola_permitida(escola_atendimento_id))
    )
  );

REVOKE ALL ON TABLE public.atendimentos_educacionais FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.atendimentos_educacionais TO authenticated;
