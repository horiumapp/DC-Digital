-- =============================================================================
-- Hardening de Segurança — Fase 5 (2026-12-06)
-- 1. Corrige bypass cross-tenant em aluno_historico_anos_select / disciplinas_select
-- 2. Restringe usuario_tem_escopo_rede() a leitura (escritas via p_escola_escrita_permitida)
-- 3. Protege colunas sensíveis e integridade de public.usuarios e public.alunos
-- 4. Remove exposição de email/sessao_ativa_id/escopo_rede em auth_select_usuarios
-- 5. RPC restrita submit_lgpd_request_internal para Edge Function lgpd-request
-- 6. Padroniza SET search_path = ..., pg_temp, REVOKE anon e FORCE ROW LEVEL SECURITY
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Histórico escolar: alinhar SELECT com WRITE (exigir vínculo do aluno na escola)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "aluno_historico_anos_select" ON public.aluno_historico_anos;
CREATE POLICY "aluno_historico_anos_select" ON public.aluno_historico_anos
  FOR SELECT TO authenticated
  USING (
    public.aluno_e_o_proprio(aluno_id)
    OR public.get_user_role() = 'ADMIN'
    OR (
      public.get_user_role() IN ('GESTOR', 'SECRETARIO')
      AND (aluno_historico_anos.escola_id IS NULL OR aluno_historico_anos.escola_id = public.get_user_escola_id())
      AND EXISTS (
        SELECT 1 FROM public.alunos a
        WHERE a.id = aluno_historico_anos.aluno_id
          AND a.escola_id = public.get_user_escola_id()
      )
    )
  );

DROP POLICY IF EXISTS "aluno_historico_disciplinas_select" ON public.aluno_historico_disciplinas;
CREATE POLICY "aluno_historico_disciplinas_select" ON public.aluno_historico_disciplinas
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.aluno_historico_anos h
      WHERE h.id = historico_ano_id
        AND (
          public.aluno_e_o_proprio(h.aluno_id)
          OR public.get_user_role() = 'ADMIN'
          OR (
            public.get_user_role() IN ('GESTOR', 'SECRETARIO')
            AND (h.escola_id IS NULL OR h.escola_id = public.get_user_escola_id())
            AND EXISTS (
              SELECT 1 FROM public.alunos a
              WHERE a.id = h.aluno_id
                AND a.escola_id = public.get_user_escola_id()
            )
          )
        )
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Separar escrita de leitura cross-school: usuario_tem_escopo_rede() = somente leitura
--    GESTOR_SEMEC mantém gestão de rede em escolas/turmas/professores/alunos/feriados,
--    mas não grava em diário, notas, frequências, atestados ou decisões.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.p_escola_escrita_permitida(p_escola_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND p_escola_id IS NOT NULL
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND p_escola_id IS NOT NULL
      AND p_escola_id = public.get_user_escola_id()
    );
$$;

REVOKE ALL ON FUNCTION public.p_escola_escrita_permitida(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.p_escola_escrita_permitida(uuid) TO authenticated;

-- alunos: escrita usa p_escola_escrita_permitida
DROP POLICY IF EXISTS "admin_insert_alunos" ON public.alunos;
CREATE POLICY "admin_insert_alunos" ON public.alunos
  FOR INSERT TO authenticated
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_update_alunos" ON public.alunos;
CREATE POLICY "admin_update_alunos" ON public.alunos
  FOR UPDATE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id))
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_delete_alunos" ON public.alunos;
CREATE POLICY "admin_delete_alunos" ON public.alunos
  FOR DELETE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id));

-- turmas: escrita usa p_escola_escrita_permitida
DROP POLICY IF EXISTS "admin_insert_turmas" ON public.turmas;
CREATE POLICY "admin_insert_turmas" ON public.turmas
  FOR INSERT TO authenticated
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_update_turmas" ON public.turmas;
CREATE POLICY "admin_update_turmas" ON public.turmas
  FOR UPDATE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id))
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_delete_turmas" ON public.turmas;
CREATE POLICY "admin_delete_turmas" ON public.turmas
  FOR DELETE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id));

-- professor_alocacoes: escrita usa p_escola_escrita_permitida
DROP POLICY IF EXISTS "admin_insert_professor_alocacoes" ON public.professor_alocacoes;
CREATE POLICY "admin_insert_professor_alocacoes" ON public.professor_alocacoes
  FOR INSERT TO authenticated
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_update_professor_alocacoes" ON public.professor_alocacoes;
CREATE POLICY "admin_update_professor_alocacoes" ON public.professor_alocacoes
  FOR UPDATE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id))
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_delete_professor_alocacoes" ON public.professor_alocacoes;
CREATE POLICY "admin_delete_professor_alocacoes" ON public.professor_alocacoes
  FOR DELETE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id));

-- professor_horarios: escrita usa p_escola_escrita_permitida
DROP POLICY IF EXISTS "admin_insert_professor_horarios" ON public.professor_horarios;
CREATE POLICY "admin_insert_professor_horarios" ON public.professor_horarios
  FOR INSERT TO authenticated
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_update_professor_horarios" ON public.professor_horarios;
CREATE POLICY "admin_update_professor_horarios" ON public.professor_horarios
  FOR UPDATE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id))
  WITH CHECK (public.p_escola_escrita_permitida(escola_id));

DROP POLICY IF EXISTS "admin_delete_professor_horarios" ON public.professor_horarios;
CREATE POLICY "admin_delete_professor_horarios" ON public.professor_horarios
  FOR DELETE TO authenticated
  USING (public.p_escola_escrita_permitida(escola_id));

-- atestados_medicos: remover usuario_tem_escopo_rede() das políticas de escrita
DROP POLICY IF EXISTS "staff_insert_atestado_medico" ON public.atestados_medicos;
CREATE POLICY "staff_insert_atestado_medico" ON public.atestados_medicos
  FOR INSERT TO authenticated
  WITH CHECK (
    usuario_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.alunos al
      JOIN public.turmas t ON t.id = al.turma_id
      WHERE al.id = atestados_medicos.aluno_id
        AND t.escola_id = atestados_medicos.escola_id
    )
    AND (
      (SELECT public.get_user_role()) = 'ADMIN'
      OR (
        (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
        AND escola_id = public.get_user_escola_id()
      )
    )
  );

DROP POLICY IF EXISTS "staff_delete_atestado_medico" ON public.atestados_medicos;
CREATE POLICY "staff_delete_atestado_medico" ON public.atestados_medicos
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND escola_id = public.get_user_escola_id()
    )
  );

-- decisoes_fechamento_frequencia: remover usuario_tem_escopo_rede() do INSERT
DROP POLICY IF EXISTS "staff_insert_decisao_frequencia" ON public.decisoes_fechamento_frequencia;
CREATE POLICY "staff_insert_decisao_frequencia" ON public.decisoes_fechamento_frequencia
  FOR INSERT TO authenticated
  WITH CHECK (
    usuario_id = auth.uid()
    AND (
      (SELECT public.get_user_role()) = 'ADMIN'
      OR (
        (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
        AND EXISTS (
          SELECT 1 FROM public.turmas t
          WHERE t.id = decisoes_fechamento_frequencia.turma_id
            AND t.escola_id = public.get_user_escola_id()
        )
      )
    )
  );

-- anotacoes_pedagogicas: remover usuario_tem_escopo_rede() via p_escola_escrita_permitida
DROP POLICY IF EXISTS "anotacoes_insert" ON public.anotacoes_pedagogicas;
CREATE POLICY "anotacoes_insert" ON public.anotacoes_pedagogicas
  FOR INSERT TO authenticated
  WITH CHECK (
    public.professor_tem_acesso_a_turma_disciplina(turma_id, disciplina)
    OR (
      public.is_admin_or_staff()
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = anotacoes_pedagogicas.turma_id
          AND (
            (SELECT public.get_user_role()) = 'ADMIN'
            OR t.escola_id = public.get_user_escola_id()
          )
      )
    )
  );

DROP POLICY IF EXISTS "anotacoes_update" ON public.anotacoes_pedagogicas;
CREATE POLICY "anotacoes_update" ON public.anotacoes_pedagogicas
  FOR UPDATE TO authenticated
  USING (
    public.professor_tem_acesso_a_turma_disciplina(turma_id, disciplina)
    OR (
      public.is_admin_or_staff()
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = anotacoes_pedagogicas.turma_id
          AND (
            (SELECT public.get_user_role()) = 'ADMIN'
            OR t.escola_id = public.get_user_escola_id()
          )
      )
    )
  )
  WITH CHECK (
    public.professor_tem_acesso_a_turma_disciplina(turma_id, disciplina)
    OR (
      public.is_admin_or_staff()
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = anotacoes_pedagogicas.turma_id
          AND (
            (SELECT public.get_user_role()) = 'ADMIN'
            OR t.escola_id = public.get_user_escola_id()
          )
      )
    )
  );

DROP POLICY IF EXISTS "anotacoes_delete" ON public.anotacoes_pedagogicas;
CREATE POLICY "anotacoes_delete" ON public.anotacoes_pedagogicas
  FOR DELETE TO authenticated
  USING (
    public.professor_tem_acesso_a_turma_disciplina(turma_id, disciplina)
    OR (
      public.is_admin_or_staff()
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = anotacoes_pedagogicas.turma_id
          AND (
            (SELECT public.get_user_role()) = 'ADMIN'
            OR t.escola_id = public.get_user_escola_id()
          )
      )
    )
  );

-- definir_cpf_aluno: remover usuario_tem_escopo_rede()
CREATE OR REPLACE FUNCTION public.definir_cpf_aluno(p_id uuid, p_cpf text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_escola uuid;
  v_role text := coalesce(public.get_user_role(), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  SELECT escola_id INTO v_escola
  FROM public.alunos
  WHERE id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    v_role IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      v_role IN ('GESTOR', 'SECRETARIO')
      AND v_escola IS NOT NULL
      AND v_escola = public.get_user_escola_id()
    )
  ) THEN
    RAISE EXCEPTION 'Acesso negado' USING ERRCODE = '42501';
  END IF;

  UPDATE public.alunos
  SET cpf = NULLIF(btrim(p_cpf), '')
  WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.definir_cpf_aluno(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.definir_cpf_aluno(uuid, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- 3. Proteção de colunas sensíveis e integridade em public.alunos e public.usuarios
-- -----------------------------------------------------------------------------

-- 3a. alunos: remover UPDATE direto de usuario_id para authenticated
REVOKE UPDATE ON TABLE public.alunos FROM PUBLIC, anon, authenticated;
GRANT UPDATE (
  escola_id, turma_id, nome, data_nascimento, sexo, nome_responsavel,
  telefone, endereco, status, matricula
) ON TABLE public.alunos TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_alunos_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(public.get_user_role(), '');
BEGIN
  -- SECURITY INVOKER: current_user é 'authenticated'/'anon' apenas em DML direto,
  -- e passa a ser o owner em RPCs SECURITY DEFINER legítimas (liberar/receber_transferencia_aluno).
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.usuario_id IS DISTINCT FROM OLD.usuario_id THEN
      RAISE EXCEPTION 'O vínculo de acesso do aluno só pode ser alterado pelo provisionamento institucional' USING ERRCODE = '42501';
    END IF;
    IF NEW.escola_id IS DISTINCT FROM OLD.escola_id
       AND v_role NOT IN ('ADMIN', 'GESTOR_SEMEC') THEN
      RAISE EXCEPTION 'Apenas administradores ou SEMEC podem alterar a escola do aluno diretamente' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_alunos_integrity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_guard_alunos_integrity ON public.alunos;
CREATE TRIGGER trg_guard_alunos_integrity
  BEFORE UPDATE ON public.alunos
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_alunos_integrity();

-- 3b. usuarios: proteger cargo, escopo_rede, sessao_ativa_id e email de alterações diretas
REVOKE UPDATE ON TABLE public.usuarios FROM PUBLIC, anon, authenticated;
GRANT UPDATE (nome_completo, cargo, escola_id) ON TABLE public.usuarios TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_usuarios_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(public.get_user_role(), '');
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF NEW.email IS DISTINCT FROM OLD.email
       OR NEW.escopo_rede IS DISTINCT FROM OLD.escopo_rede
       OR NEW.sessao_ativa_id IS DISTINCT FROM OLD.sessao_ativa_id THEN
      IF v_role IS DISTINCT FROM 'ADMIN' THEN
        RAISE EXCEPTION 'Campos protegidos de usuário não podem ser alterados diretamente' USING ERRCODE = '42501';
      END IF;
    END IF;

    IF NEW.cargo IS DISTINCT FROM OLD.cargo AND v_role IS DISTINCT FROM 'ADMIN' THEN
      RAISE EXCEPTION 'Apenas administradores podem alterar o cargo de um usuário' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_usuarios_integrity() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_guard_usuarios_integrity ON public.usuarios;
CREATE TRIGGER trg_guard_usuarios_integrity
  BEFORE UPDATE ON public.usuarios
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_usuarios_integrity();

-- -----------------------------------------------------------------------------
-- 4. Remover leitura direta de usuarios de GESTOR/SECRETARIO por ALUNO/PROFESSOR
--    (PortalAluno e escolaUtils utilizam get_diretor_escola / get_secretario_escola)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auth_select_usuarios" ON public.usuarios;
CREATE POLICY "auth_select_usuarios" ON public.usuarios
  FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR (SELECT public.get_user_role()) = 'ADMIN'
    OR public.usuario_tem_escopo_rede()
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND escola_id IS NOT NULL
      AND escola_id = public.get_user_escola_id()
    )
  );

-- -----------------------------------------------------------------------------
-- 5. RPC privilegiada estreita para lgpd-request (evita manipulação livre via tabela)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_lgpd_request_internal(
  p_nome text,
  p_email text,
  p_tipo text,
  p_mensagem text,
  p_ip_hash text DEFAULT NULL
)
RETURNS TABLE (id uuid, created_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
BEGIN
  RETURN QUERY
  INSERT INTO public.lgpd_requests (
    nome, email, tipo, mensagem, ip_hash, status, created_at, updated_at
  ) VALUES (
    trim(p_nome),
    lower(trim(p_email)),
    trim(p_tipo),
    trim(p_mensagem),
    nullif(trim(coalesce(p_ip_hash, '')), ''),
    'recebida',
    v_now,
    v_now
  )
  RETURNING lgpd_requests.id, lgpd_requests.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_lgpd_request_internal(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_lgpd_request_internal(text, text, text, text, text) TO service_role;

-- -----------------------------------------------------------------------------
-- 6. Padronizar search_path seguro (pg_temp explícito) nas funções SECURITY DEFINER
--    e revogar EXECUTE de anon/PUBLIC em funções privilegiadas/internas
-- -----------------------------------------------------------------------------
ALTER FUNCTION public.aluno_e_o_proprio(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.aluno_tem_acesso_a_turma(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.aplicar_atestado_na_frequencia() SET search_path = public, pg_temp;
ALTER FUNCTION public.cleanup_old_logs(integer) SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_audit_log_changes() SET search_path = public, pg_temp;
ALTER FUNCTION public.fn_lgpd_request_hash_email() SET search_path = public, pg_temp;
ALTER FUNCTION public.get_user_escola_id() SET search_path = public, pg_temp;
ALTER FUNCTION public.handle_admin_promotion() SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.hash_text(text) SET search_path = public, extensions, pg_temp;
ALTER FUNCTION public.is_admin_or_staff() SET search_path = public, pg_temp;
ALTER FUNCTION public.propagar_atestado_nas_frequencias() SET search_path = public, pg_temp;
ALTER FUNCTION public.sync_user_cargo_to_auth() SET search_path = public, auth, pg_temp;
ALTER FUNCTION public.trg_check_bimestre_aberto_frequencias() SET search_path = public, pg_temp;
ALTER FUNCTION public.trg_check_bimestre_aberto_notas() SET search_path = public, pg_temp;
ALTER FUNCTION public.trg_frequencia_historico() SET search_path = public, pg_temp;

-- Revogar EXECUTE de anon/PUBLIC nas funções que não pertencem ao acesso anônimo
REVOKE ALL ON FUNCTION public.aluno_e_o_proprio(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aluno_e_o_proprio(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.aluno_tem_acesso_a_turma(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aluno_tem_acesso_a_turma(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_user_escola_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_escola_id() TO authenticated;

REVOKE ALL ON FUNCTION public.get_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role() TO authenticated;

REVOKE ALL ON FUNCTION public.get_user_role_secure() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role_secure() TO authenticated;

REVOKE ALL ON FUNCTION public.is_admin_or_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_or_staff() TO authenticated;

REVOKE ALL ON FUNCTION public.p_acesso_por_turma(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.p_acesso_por_turma(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.p_cargo_compativel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.p_cargo_compativel(text) TO authenticated;

REVOKE ALL ON FUNCTION public.p_escola_permitida(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.p_escola_permitida(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.professor_tem_acesso_a_turma_disciplina(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.professor_tem_acesso_a_turma_disciplina(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.hash_text(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hash_text(text) TO authenticated;

-- Funções de trigger nunca devem ser invocáveis diretamente via API
REVOKE ALL ON FUNCTION public.aplicar_atestado_na_frequencia() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_fechamento_transition() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_audit_log_changes() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_lgpd_request_hash_email() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_academic_period() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_academic_relationships() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_admin_promotion() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.propagar_atestado_nas_frequencias() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_user_cargo_to_auth() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_check_bimestre_aberto_frequencias() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_check_bimestre_aberto_notas() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_frequencia_historico() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bump_academic_revision() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.forcar_autor_fechamento() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gerar_matricula_aluno() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.lock_professor_schedule() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 7. Ativar FORCE ROW LEVEL SECURITY nas tabelas sensíveis de public
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;
