-- FASE 1: Arquitetura multi-tenant e isolamento entre redes municipais.
-- Migration incremental e nao-destrutiva:
-- - Cria public.redes_ensino
-- - Adiciona rede_id NULLABLE em escolas, usuarios, calendarios_letivos e feriados_rede
--   (NAO atribui registros existentes automaticamente sem identificacao confiavel)
-- - Cria funcoes de seguranca: get_user_rede_id(), p_usuario_rede_permitida(),
--   p_escola_rede_permitida(), p_pode_configurar_pedagogia()
-- - Atualiza p_escola_permitida() e politicas RLS para isolar GESTOR_SEMEC por rede
-- - Restringe escrita nos catalogos globais (etapas, modalidades, regras) apenas a ADMIN

-- 1. Tabela de redes municipais de ensino
CREATE TABLE IF NOT EXISTS public.redes_ensino (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 2 AND 160),
  municipio text NOT NULL CHECK (char_length(btrim(municipio)) BETWEEN 2 AND 120),
  uf char(2) NOT NULL CHECK (uf ~ '^[A-Z]{2}$'),
  codigo_ibge text NULL CHECK (codigo_ibge IS NULL OR codigo_ibge ~ '^[0-9]{7}$'),
  cnpj text NULL,
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_redes_ensino_uf_municipio
  ON public.redes_ensino (uf, municipio);

CREATE INDEX IF NOT EXISTS idx_redes_ensino_ativa
  ON public.redes_ensino (ativa);

CREATE OR REPLACE FUNCTION public.touch_redes_ensino_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_redes_ensino_updated_at ON public.redes_ensino;
CREATE TRIGGER trg_redes_ensino_updated_at
  BEFORE UPDATE ON public.redes_ensino
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_redes_ensino_updated_at();

-- 2. Adicao incremental de rede_id (nullable para preservacao dos registros legados)
ALTER TABLE public.escolas
  ADD COLUMN IF NOT EXISTS rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE RESTRICT;

ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE RESTRICT;

ALTER TABLE public.calendarios_letivos
  ADD COLUMN IF NOT EXISTS rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE RESTRICT;

ALTER TABLE public.feriados_rede
  ADD COLUMN IF NOT EXISTS rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_escolas_rede_id
  ON public.escolas (rede_id);

CREATE INDEX IF NOT EXISTS idx_usuarios_rede_id
  ON public.usuarios (rede_id);

CREATE INDEX IF NOT EXISTS idx_calendarios_letivos_rede_id
  ON public.calendarios_letivos (rede_id);

CREATE INDEX IF NOT EXISTS idx_feriados_rede_rede_id
  ON public.feriados_rede (rede_id);

-- 3. Funcoes de seguranca multi-tenant (SECURITY DEFINER, search_path fixo, sem recursao RLS)
CREATE OR REPLACE FUNCTION public.get_user_rede_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    u.rede_id,
    e.rede_id
  )
  FROM public.usuarios u
  LEFT JOIN public.escolas e ON e.id = u.escola_id
  WHERE u.id = auth.uid()
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.p_usuario_rede_permitida(p_rede_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      (SELECT public.get_user_role()) = 'ADMIN'
      OR (
        p_rede_id IS NOT NULL
        AND p_rede_id = public.get_user_rede_id()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.p_escola_rede_permitida(p_escola_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      (SELECT public.get_user_role()) = 'ADMIN'
      OR (
        (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
        AND p_escola_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.escolas e
          WHERE e.id = p_escola_id
            AND e.rede_id IS NOT NULL
            AND e.rede_id = public.get_user_rede_id()
        )
      )
      OR (
        (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
        AND p_escola_id IS NOT NULL
        AND p_escola_id = public.get_user_escola_id()
      )
    );
$$;

CREATE OR REPLACE FUNCTION public.p_pode_configurar_pedagogia(p_rede_id uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND (
      (SELECT public.get_user_role()) = 'ADMIN'
      OR (
        (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
        AND p_rede_id IS NOT NULL
        AND p_rede_id = public.get_user_rede_id()
      )
    );
$$;

-- Atualiza p_escola_permitida para isolar GESTOR_SEMEC estritamente na propria rede
CREATE OR REPLACE FUNCTION public.p_escola_permitida(p_escola_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    (SELECT public.get_user_role()) = 'ADMIN'
    OR public.usuario_tem_escopo_rede()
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

REVOKE ALL ON FUNCTION public.get_user_rede_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.p_usuario_rede_permitida(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.p_escola_rede_permitida(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.p_pode_configurar_pedagogia(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.p_escola_permitida(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_user_rede_id() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.p_usuario_rede_permitida(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.p_escola_rede_permitida(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.p_pode_configurar_pedagogia(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.p_escola_permitida(uuid) TO authenticated, service_role;

-- 4. RLS para public.redes_ensino
ALTER TABLE public.redes_ensino ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS redes_ensino_select ON public.redes_ensino;
CREATE POLICY redes_ensino_select ON public.redes_ensino
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS redes_ensino_insert ON public.redes_ensino;
CREATE POLICY redes_ensino_insert ON public.redes_ensino
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS redes_ensino_update ON public.redes_ensino;
CREATE POLICY redes_ensino_update ON public.redes_ensino
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN')
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS redes_ensino_delete ON public.redes_ensino;
CREATE POLICY redes_ensino_delete ON public.redes_ensino
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN');

REVOKE ALL ON TABLE public.redes_ensino FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.redes_ensino TO authenticated;

-- 5. Isolamento de GESTOR_SEMEC em public.escolas
DROP POLICY IF EXISTS "semec_insert_escolas" ON public.escolas;
CREATE POLICY "semec_insert_escolas" ON public.escolas
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND rede_id IS NOT NULL
    AND rede_id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS "semec_update_escolas" ON public.escolas;
CREATE POLICY "semec_update_escolas" ON public.escolas
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND rede_id IS NOT NULL
    AND rede_id = public.get_user_rede_id()
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND rede_id IS NOT NULL
    AND rede_id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS "semec_delete_escolas" ON public.escolas;
CREATE POLICY "semec_delete_escolas" ON public.escolas
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
    AND rede_id IS NOT NULL
    AND rede_id = public.get_user_rede_id()
  );

-- 6. Catalogos globais (etapas, modalidades, regras) editaveis apenas por ADMIN
DROP POLICY IF EXISTS etapas_ensino_insert ON public.etapas_ensino;
CREATE POLICY etapas_ensino_insert ON public.etapas_ensino
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS etapas_ensino_update ON public.etapas_ensino;
CREATE POLICY etapas_ensino_update ON public.etapas_ensino
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN')
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS etapas_ensino_delete ON public.etapas_ensino;
CREATE POLICY etapas_ensino_delete ON public.etapas_ensino
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS modalidades_ensino_insert ON public.modalidades_ensino;
CREATE POLICY modalidades_ensino_insert ON public.modalidades_ensino
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS modalidades_ensino_update ON public.modalidades_ensino;
CREATE POLICY modalidades_ensino_update ON public.modalidades_ensino
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN')
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS modalidades_ensino_delete ON public.modalidades_ensino;
CREATE POLICY modalidades_ensino_delete ON public.modalidades_ensino
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS regras_avaliacao_insert ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_insert ON public.regras_avaliacao
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS regras_avaliacao_update ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_update ON public.regras_avaliacao
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN')
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS regras_avaliacao_delete ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_delete ON public.regras_avaliacao
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN');

-- 7. Isolamento multi-tenant em feriados_rede
DROP POLICY IF EXISTS feriados_rede_select ON public.feriados_rede;
CREATE POLICY feriados_rede_select ON public.feriados_rede
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR rede_id IS NULL
    OR rede_id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS feriados_rede_insert ON public.feriados_rede;
CREATE POLICY feriados_rede_insert ON public.feriados_rede
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
  );

DROP POLICY IF EXISTS feriados_rede_update ON public.feriados_rede;
CREATE POLICY feriados_rede_update ON public.feriados_rede
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
  );

DROP POLICY IF EXISTS feriados_rede_delete ON public.feriados_rede;
CREATE POLICY feriados_rede_delete ON public.feriados_rede
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
  );

-- 8. Isolamento multi-tenant em calendarios_letivos e calendario_periodos
DROP POLICY IF EXISTS calendarios_letivos_select ON public.calendarios_letivos;
CREATE POLICY calendarios_letivos_select ON public.calendarios_letivos
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (rede_id IS NULL AND escola_id IS NULL)
    OR (rede_id IS NOT NULL AND rede_id = public.get_user_rede_id())
    OR (escola_id IS NOT NULL AND escola_id = public.get_user_escola_id())
  );

DROP POLICY IF EXISTS calendarios_letivos_insert ON public.calendarios_letivos;
CREATE POLICY calendarios_letivos_insert ON public.calendarios_letivos
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
      AND (escola_id IS NULL OR public.p_escola_rede_permitida(escola_id))
    )
    OR (
      (SELECT public.get_user_role()) = 'GESTOR'
      AND escola_id IS NOT NULL
      AND public.p_escola_permitida(escola_id)
    )
  );

DROP POLICY IF EXISTS calendarios_letivos_update ON public.calendarios_letivos;
CREATE POLICY calendarios_letivos_update ON public.calendarios_letivos
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
    OR (
      (SELECT public.get_user_role()) = 'GESTOR'
      AND escola_id IS NOT NULL
      AND public.p_escola_permitida(escola_id)
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
      AND (escola_id IS NULL OR public.p_escola_rede_permitida(escola_id))
    )
    OR (
      (SELECT public.get_user_role()) = 'GESTOR'
      AND escola_id IS NOT NULL
      AND public.p_escola_permitida(escola_id)
    )
  );

DROP POLICY IF EXISTS calendarios_letivos_delete ON public.calendarios_letivos;
CREATE POLICY calendarios_letivos_delete ON public.calendarios_letivos
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
    OR (
      (SELECT public.get_user_role()) = 'GESTOR'
      AND escola_id IS NOT NULL
      AND public.p_escola_permitida(escola_id)
    )
  );

DROP POLICY IF EXISTS calendario_periodos_select ON public.calendario_periodos;
CREATE POLICY calendario_periodos_select ON public.calendario_periodos
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.calendarios_letivos c
      WHERE c.id = calendario_id
        AND (
          (SELECT public.get_user_role()) = 'ADMIN'
          OR (c.rede_id IS NULL AND c.escola_id IS NULL)
          OR (c.rede_id IS NOT NULL AND c.rede_id = public.get_user_rede_id())
          OR (c.escola_id IS NOT NULL AND c.escola_id = public.get_user_escola_id())
        )
    )
  );

DROP POLICY IF EXISTS calendario_periodos_insert ON public.calendario_periodos;
CREATE POLICY calendario_periodos_insert ON public.calendario_periodos
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.calendarios_letivos c
      WHERE c.id = calendario_id
        AND (
          (SELECT public.get_user_role()) = 'ADMIN'
          OR (
            (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
            AND c.rede_id IS NOT NULL
            AND c.rede_id = public.get_user_rede_id()
          )
          OR (
            (SELECT public.get_user_role()) = 'GESTOR'
            AND c.escola_id IS NOT NULL
            AND public.p_escola_permitida(c.escola_id)
          )
        )
    )
  );

DROP POLICY IF EXISTS calendario_periodos_update ON public.calendario_periodos;
CREATE POLICY calendario_periodos_update ON public.calendario_periodos
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.calendarios_letivos c
      WHERE c.id = calendario_id
        AND (
          (SELECT public.get_user_role()) = 'ADMIN'
          OR (
            (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
            AND c.rede_id IS NOT NULL
            AND c.rede_id = public.get_user_rede_id()
          )
          OR (
            (SELECT public.get_user_role()) = 'GESTOR'
            AND c.escola_id IS NOT NULL
            AND public.p_escola_permitida(c.escola_id)
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.calendarios_letivos c
      WHERE c.id = calendario_id
        AND (
          (SELECT public.get_user_role()) = 'ADMIN'
          OR (
            (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
            AND c.rede_id IS NOT NULL
            AND c.rede_id = public.get_user_rede_id()
          )
          OR (
            (SELECT public.get_user_role()) = 'GESTOR'
            AND c.escola_id IS NOT NULL
            AND public.p_escola_permitida(c.escola_id)
          )
        )
    )
  );

DROP POLICY IF EXISTS calendario_periodos_delete ON public.calendario_periodos;
CREATE POLICY calendario_periodos_delete ON public.calendario_periodos
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.calendarios_letivos c
      WHERE c.id = calendario_id
        AND (
          (SELECT public.get_user_role()) = 'ADMIN'
          OR (
            (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
            AND c.rede_id IS NOT NULL
            AND c.rede_id = public.get_user_rede_id()
          )
          OR (
            (SELECT public.get_user_role()) = 'GESTOR'
            AND c.escola_id IS NOT NULL
            AND public.p_escola_permitida(c.escola_id)
          )
        )
    )
  );

-- 9. Isolamento e menor privilegio para GESTOR_SEMEC em pareceres_descritivos
DROP POLICY IF EXISTS pareceres_select ON public.pareceres_descritivos;
CREATE POLICY pareceres_select ON public.pareceres_descritivos
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR_SEMEC', 'GESTOR', 'SECRETARIO')
      AND EXISTS (
        SELECT 1 FROM public.turmas t
        WHERE t.id = turma_id AND public.p_escola_rede_permitida(t.escola_id)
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
    (SELECT public.get_user_role()) = 'ADMIN'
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
    (SELECT public.get_user_role()) = 'ADMIN'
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
    (SELECT public.get_user_role()) = 'ADMIN'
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
    (SELECT public.get_user_role()) = 'ADMIN'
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
