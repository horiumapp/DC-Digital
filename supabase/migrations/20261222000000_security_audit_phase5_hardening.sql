-- FASE 5 — Auditoria de Segurança e Hardening (DC Digital)
-- Incrementa a segurança sem alterar migrations antigas nem quebrar funcionalidades.
--
-- Itens cobertos:
--   SEC-01 (CRÍTICA): Isolar escopo_rede por rede_id em todas as funções/policies RLS
--   SEC-02 (ALTA):    Revogar EXECUTE de PUBLIC/anon/authenticated em triggers SECURITY DEFINER
--   SEC-03 (ALTA):    Revogar EXECUTE de PUBLIC/anon em RPCs/helpers SECURITY DEFINER
--   SEC-05 (MÉDIA):   Fixar search_path (public, pg_temp) em funções mutáveis / sem pg_temp
--   SEC-07 (MÉDIA):   Alinhar professor_select_turmas_da_lotacao com professor_horarios
--   SEC-09 (BAIXA):   Remover ramo desnecessário PROFESSOR -> PROFESSOR de p_cargo_compativel

-- ---------------------------------------------------------------------------
-- SEC-01: Helpers de escopo de rede isolados por rede_id (fail-closed)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.usuario_tem_escopo_rede()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.usuarios u
    WHERE u.id = (SELECT auth.uid())
      AND u.cargo = 'GESTOR'
      AND u.escopo_rede = true
      AND u.rede_id IS NOT NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.usuario_tem_escopo_rede_na_escola(p_escola_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p_escola_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.usuarios u
      JOIN public.escolas e ON e.id = p_escola_id
      WHERE u.id = (SELECT auth.uid())
        AND u.cargo = 'GESTOR'
        AND u.escopo_rede = true
        AND u.rede_id IS NOT NULL
        AND e.rede_id IS NOT NULL
        AND u.rede_id = e.rede_id
    );
$$;

CREATE OR REPLACE FUNCTION public.p_escola_permitida(p_escola_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    (SELECT public.get_user_role()) = 'ADMIN'
    OR public.usuario_tem_escopo_rede_na_escola(p_escola_id)
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(p_escola_id)
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND p_escola_id IS NOT NULL
      AND p_escola_id = public.get_user_escola_id()
    );
$$;

-- Atualiza as 7 policies que usavam usuario_tem_escopo_rede() sem filtro de rede_id
DROP POLICY IF EXISTS "auth_select_usuarios" ON public.usuarios;
CREATE POLICY "auth_select_usuarios" ON public.usuarios
  FOR SELECT
  TO authenticated
  USING (
    (id = (SELECT auth.uid()))
    OR ((SELECT public.get_user_role()) = 'ADMIN')
    OR (
      public.usuario_tem_escopo_rede()
      AND (
        (rede_id IS NOT NULL AND rede_id = public.get_user_rede_id())
        OR public.usuario_tem_escopo_rede_na_escola(escola_id)
      )
    )
    OR (
      ((SELECT public.get_user_role()) = ANY (ARRAY['GESTOR', 'SECRETARIO']))
      AND escola_id IS NOT NULL
      AND escola_id = public.get_user_escola_id()
    )
    OR (
      cargo = ANY (ARRAY['GESTOR', 'SECRETARIO'])
      AND public.pode_ver_equipe_escola(escola_id)
    )
  );

DROP POLICY IF EXISTS "auth_select_frequencias" ON public.frequencias;
CREATE POLICY "auth_select_frequencias" ON public.frequencias
  FOR SELECT
  TO authenticated
  USING (
    ((SELECT public.get_user_role()) = 'ADMIN')
    OR (
      EXISTS (
        SELECT 1
        FROM public.turmas t
        WHERE t.id = frequencias.turma_id
          AND (
            public.usuario_tem_escopo_rede_na_escola(t.escola_id)
            OR (
              (SELECT public.get_user_role()) = ANY (ARRAY['GESTOR', 'SECRETARIO'])
              AND t.escola_id = public.get_user_escola_id()
            )
          )
      )
    )
    OR public.professor_tem_acesso_a_turma_disciplina(turma_id, disciplina)
    OR public.aluno_e_o_proprio(aluno_id)
  );

DROP POLICY IF EXISTS "auth_select_notas" ON public.notas;
CREATE POLICY "auth_select_notas" ON public.notas
  FOR SELECT
  TO authenticated
  USING (
    ((SELECT public.get_user_role()) = 'ADMIN')
    OR (
      EXISTS (
        SELECT 1
        FROM public.avaliacoes av
        JOIN public.turmas t ON t.id = av.turma_id
        WHERE av.id = notas.avaliacao_id
          AND (
            public.usuario_tem_escopo_rede_na_escola(t.escola_id)
            OR (
              (SELECT public.get_user_role()) = ANY (ARRAY['GESTOR', 'SECRETARIO'])
              AND t.escola_id = public.get_user_escola_id()
            )
          )
      )
    )
    OR (
      EXISTS (
        SELECT 1
        FROM public.avaliacoes av
        WHERE av.id = notas.avaliacao_id
          AND public.professor_tem_acesso_a_turma_disciplina(av.turma_id, av.disciplina)
      )
    )
    OR public.aluno_e_o_proprio(aluno_id)
  );

DROP POLICY IF EXISTS "auth_select_atestado_medico" ON public.atestados_medicos;
CREATE POLICY "auth_select_atestado_medico" ON public.atestados_medicos
  FOR SELECT
  TO authenticated
  USING (
    ((SELECT public.get_user_role()) = 'ADMIN')
    OR public.usuario_tem_escopo_rede_na_escola(escola_id)
    OR (
      ((SELECT public.get_user_role()) = ANY (ARRAY['GESTOR', 'SECRETARIO']))
      AND escola_id = public.get_user_escola_id()
    )
    OR (
      EXISTS (
        SELECT 1
        FROM public.alunos al
        WHERE al.id = atestados_medicos.aluno_id
          AND public.professor_tem_acesso_a_turma(al.turma_id)
      )
    )
    OR public.aluno_e_o_proprio(aluno_id)
  );

DROP POLICY IF EXISTS "staff_insert_atestado_medico" ON public.atestados_medicos;
CREATE POLICY "staff_insert_atestado_medico" ON public.atestados_medicos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    usuario_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.alunos al
      JOIN public.turmas t ON t.id = al.turma_id
      WHERE al.id = atestados_medicos.aluno_id
        AND t.escola_id = atestados_medicos.escola_id
    )
    AND (
      ((SELECT public.get_user_role()) = 'ADMIN')
      OR public.usuario_tem_escopo_rede_na_escola(escola_id)
      OR (
        ((SELECT public.get_user_role()) = ANY (ARRAY['GESTOR', 'SECRETARIO']))
        AND escola_id = public.get_user_escola_id()
      )
    )
  );

DROP POLICY IF EXISTS "staff_delete_atestado_medico" ON public.atestados_medicos;
CREATE POLICY "staff_delete_atestado_medico" ON public.atestados_medicos
  FOR DELETE
  TO authenticated
  USING (
    ((SELECT public.get_user_role()) = 'ADMIN')
    OR public.usuario_tem_escopo_rede_na_escola(escola_id)
    OR (
      ((SELECT public.get_user_role()) = ANY (ARRAY['GESTOR', 'SECRETARIO']))
      AND escola_id = public.get_user_escola_id()
    )
  );

DROP POLICY IF EXISTS "auth_select_professores" ON public.professores;
CREATE POLICY "auth_select_professores" ON public.professores
  FOR SELECT
  TO authenticated
  USING (
    ((SELECT public.get_user_role()) = 'ADMIN')
    OR (
      EXISTS (
        SELECT 1
        FROM public.professor_alocacoes pa
        WHERE pa.professor_id = professores.id
          AND public.usuario_tem_escopo_rede_na_escola(pa.escola_id)
      )
    )
    OR (
      ((SELECT public.get_user_role()) = ANY (ARRAY['GESTOR', 'SECRETARIO']))
      AND EXISTS (
        SELECT 1
        FROM public.professor_alocacoes pa
        WHERE pa.professor_id = professores.id
          AND public.p_escola_permitida(pa.escola_id)
      )
    )
    OR public.professor_e_o_proprio(id)
  );

-- ---------------------------------------------------------------------------
-- SEC-09: Remover ramo desnecessário PROFESSOR -> PROFESSOR de p_cargo_compativel
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.p_cargo_compativel(p_cargo text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND p_cargo IN ('GESTOR', 'SECRETARIO', 'PROFESSOR', 'ALUNO')
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND p_cargo IN ('PROFESSOR', 'ALUNO')
    );
$$;

-- ---------------------------------------------------------------------------
-- SEC-07: Alinhar policy professor_select_turmas_da_lotacao com professor_horarios
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "professor_select_turmas_da_lotacao" ON public.turmas;
CREATE POLICY "professor_select_turmas_da_lotacao" ON public.turmas
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.professor_horarios ph
      WHERE ph.turma_id = turmas.id
        AND ph.escola_id = turmas.escola_id
        AND public.professor_e_o_proprio(ph.professor_id)
    )
  );

-- ---------------------------------------------------------------------------
-- SEC-02: Revogar EXECUTE de PUBLIC/anon/authenticated em TODAS as funções
--         SECURITY DEFINER de trigger e event_trigger
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND pg_get_function_result(p.oid) IN ('trigger', 'event_trigger')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- SEC-03: Revogar EXECUTE de PUBLIC/anon nas funções SECURITY DEFINER não-trigger
--         e manter GRANT apenas para authenticated nas usadas pela aplicação/RLS
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.aluno_e_o_proprio(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aluno_e_o_proprio(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.aluno_tem_acesso_a_turma(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aluno_tem_acesso_a_turma(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.assert_periodo_aberto(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assert_periodo_aberto(uuid, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.cancelar_transferencia_aluno(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancelar_transferencia_aluno(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_user_escola_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_escola_id() TO authenticated;

REVOKE ALL ON FUNCTION public.get_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.get_user_role_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role_secure() TO authenticated;

REVOKE ALL ON FUNCTION public.hash_text(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hash_text(text) TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin_or_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_or_staff() TO authenticated;

REVOKE ALL ON FUNCTION public.liberar_transferencia_aluno(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.liberar_transferencia_aluno(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.listar_transferencias_aluno(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_transferencias_aluno(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.obter_historico_consolidado_turma(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obter_historico_consolidado_turma(uuid, uuid[]) TO authenticated;

REVOKE ALL ON FUNCTION public.p_acesso_por_turma(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.p_acesso_por_turma(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.p_cargo_compativel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.p_cargo_compativel(text) TO authenticated;

REVOKE ALL ON FUNCTION public.professor_tem_acesso_a_turma_disciplina(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.professor_tem_acesso_a_turma_disciplina(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.receber_transferencia_aluno(text, text, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receber_transferencia_aluno(text, text, date, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.remanejar_aluno(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remanejar_aluno(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.usuario_tem_escopo_rede_na_escola(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.usuario_tem_escopo_rede_na_escola(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- SEC-05: Fixar search_path (public, pg_temp) nas 5 funções mutáveis e
--         endurecer funções SECURITY DEFINER que não incluíam pg_temp
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.academic_key(text, jsonb) SET search_path = public, pg_temp;
ALTER FUNCTION public.bump_academic_revision() SET search_path = public, pg_temp;
ALTER FUNCTION public.count_weekdays_in_range(date, date, integer) SET search_path = public, pg_temp;
ALTER FUNCTION public.lock_professor_schedule() SET search_path = public, pg_temp;
ALTER FUNCTION public.periodo_normalizado(text) SET search_path = public, pg_temp;

ALTER FUNCTION public.get_user_escola_id() SET search_path = public, pg_temp;
ALTER FUNCTION public.is_admin_or_staff() SET search_path = public, pg_temp;
ALTER FUNCTION public.aluno_e_o_proprio(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.aluno_tem_acesso_a_turma(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.aplicar_atestado_na_frequencia() SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_audit_log_changes() SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_lgpd_request_hash_email() SET search_path = public, pg_temp;
ALTER FUNCTION public.propagar_atestado_nas_frequencias() SET search_path = public, pg_temp;
ALTER FUNCTION public.handle_admin_promotion() SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.sync_user_cargo_to_auth() SET search_path = public, auth, pg_temp;
