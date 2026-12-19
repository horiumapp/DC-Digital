-- Módulo 2: Parecer Descritivo para Educação Infantil (Creche e Pré-escola).

CREATE TABLE IF NOT EXISTS public.pareceres_descritivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL REFERENCES public.turmas(id) ON DELETE CASCADE,
  aluno_id uuid NOT NULL REFERENCES public.alunos(id) ON DELETE CASCADE,
  periodo text NOT NULL,
  disciplina text NOT NULL DEFAULT 'GERAL',
  texto_parecer text NOT NULL,
  campos_experiencia jsonb NOT NULL DEFAULT '[]'::jsonb,
  autor_id uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, aluno_id, periodo, disciplina)
);

CREATE INDEX IF NOT EXISTS idx_pareceres_turma_periodo
  ON public.pareceres_descritivos (turma_id, periodo);

CREATE INDEX IF NOT EXISTS idx_pareceres_aluno
  ON public.pareceres_descritivos (aluno_id);

CREATE OR REPLACE FUNCTION public.touch_parecer_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pareceres_descritivos_updated_at ON public.pareceres_descritivos;
CREATE TRIGGER trg_pareceres_descritivos_updated_at
  BEFORE UPDATE ON public.pareceres_descritivos
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_parecer_updated_at();

ALTER TABLE public.pareceres_descritivos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pareceres_select ON public.pareceres_descritivos;
CREATE POLICY pareceres_select ON public.pareceres_descritivos
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = turma_id AND public.p_escola_permitida(t.escola_id)
      )
    )
    OR (
      (SELECT public.get_user_role()) = 'PROFESSOR'
      AND public.professor_tem_acesso_a_turma(turma_id)
    )
    OR public.aluno_e_o_proprio(aluno_id)
  );

DROP POLICY IF EXISTS pareceres_insert ON public.pareceres_descritivos;
CREATE POLICY pareceres_insert ON public.pareceres_descritivos
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = turma_id AND public.p_escola_permitida(t.escola_id)
      )
    )
    OR (
      (SELECT public.get_user_role()) = 'PROFESSOR'
      AND public.professor_tem_acesso_a_turma(turma_id)
    )
  );

DROP POLICY IF EXISTS pareceres_update ON public.pareceres_descritivos;
CREATE POLICY pareceres_update ON public.pareceres_descritivos
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = turma_id AND public.p_escola_permitida(t.escola_id)
      )
    )
    OR (
      (SELECT public.get_user_role()) = 'PROFESSOR'
      AND public.professor_tem_acesso_a_turma(turma_id)
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = turma_id AND public.p_escola_permitida(t.escola_id)
      )
    )
    OR (
      (SELECT public.get_user_role()) = 'PROFESSOR'
      AND public.professor_tem_acesso_a_turma(turma_id)
    )
  );

DROP POLICY IF EXISTS pareceres_delete ON public.pareceres_descritivos;
CREATE POLICY pareceres_delete ON public.pareceres_descritivos
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = turma_id AND public.p_escola_permitida(t.escola_id)
      )
    )
    OR (
      (SELECT public.get_user_role()) = 'PROFESSOR'
      AND public.professor_tem_acesso_a_turma(turma_id)
    )
  );

REVOKE ALL ON TABLE public.pareceres_descritivos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pareceres_descritivos TO authenticated;
