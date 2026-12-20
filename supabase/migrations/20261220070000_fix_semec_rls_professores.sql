-- Correcao de seguranca multi-tenant (revisao pos-FASE 10):
-- Fecha o vazamento cross-rede nas 5 politicas semec_* criadas em 20261009000000_gestor_semec.sql
-- para professores, professor_alocacoes e professor_horarios.

ALTER TABLE public.professores
  ADD COLUMN IF NOT EXISTS rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_professores_rede_id
  ON public.professores (rede_id);

-- professor_alocacoes: GESTOR_SEMEC ve somente alocacoes de escolas da propria rede
DROP POLICY IF EXISTS "semec_select_professor_alocacoes" ON public.professor_alocacoes;
CREATE POLICY "semec_select_professor_alocacoes" ON public.professor_alocacoes
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND public.p_escola_rede_permitida(escola_id)
  );

-- professor_horarios: GESTOR_SEMEC ve somente horarios de escolas da propria rede
DROP POLICY IF EXISTS "semec_select_professor_horarios" ON public.professor_horarios;
CREATE POLICY "semec_select_professor_horarios" ON public.professor_horarios
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND public.p_escola_rede_permitida(escola_id)
  );

-- professores: GESTOR_SEMEC ve somente docentes da propria rede (por rede_id ou lotacao em escola da rede)
DROP POLICY IF EXISTS "auth_select_professores" ON public.professores;
CREATE POLICY "auth_select_professores" ON public.professores
  FOR SELECT
  TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR public.usuario_tem_escopo_rede()
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1
        FROM public.professor_alocacoes pa
        WHERE pa.professor_id = professores.id
          AND public.p_escola_permitida(pa.escola_id)
      )
    )
    OR public.professor_e_o_proprio(professores.id)
  );

DROP POLICY IF EXISTS "semec_select_professores" ON public.professores;
CREATE POLICY "semec_select_professores" ON public.professores
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND (
      (rede_id IS NOT NULL AND rede_id = public.get_user_rede_id())
      OR EXISTS (
        SELECT 1
        FROM public.professor_alocacoes pa
        JOIN public.escolas e ON e.id = pa.escola_id
        WHERE pa.professor_id = professores.id
          AND e.rede_id IS NOT NULL
          AND e.rede_id = public.get_user_rede_id()
      )
    )
  );

DROP POLICY IF EXISTS "semec_insert_professores" ON public.professores;
CREATE POLICY "semec_insert_professores" ON public.professores
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND rede_id IS NOT NULL
    AND rede_id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS "semec_update_professores" ON public.professores;
CREATE POLICY "semec_update_professores" ON public.professores
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND (
      (rede_id IS NOT NULL AND rede_id = public.get_user_rede_id())
      OR EXISTS (
        SELECT 1
        FROM public.professor_alocacoes pa
        JOIN public.escolas e ON e.id = pa.escola_id
        WHERE pa.professor_id = professores.id
          AND e.rede_id IS NOT NULL
          AND e.rede_id = public.get_user_rede_id()
      )
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND rede_id IS NOT NULL
    AND rede_id = public.get_user_rede_id()
  );
