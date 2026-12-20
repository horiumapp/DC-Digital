-- FASE 3: Configuracoes pedagogicas por rede municipal.
-- Associa etapas e modalidades habilitadas para cada rede de ensino,
-- com isolamento estrito multi-tenant via RLS e p_pode_configurar_pedagogia().

CREATE TABLE IF NOT EXISTS public.rede_etapas_ensino (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rede_id uuid NOT NULL REFERENCES public.redes_ensino(id) ON DELETE CASCADE,
  etapa_id text NOT NULL REFERENCES public.etapas_ensino(id) ON UPDATE CASCADE,
  habilitada boolean NOT NULL DEFAULT true,
  ordem integer NOT NULL DEFAULT 0,
  observacoes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rede_id, etapa_id)
);

CREATE TABLE IF NOT EXISTS public.rede_modalidades_ensino (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rede_id uuid NOT NULL REFERENCES public.redes_ensino(id) ON DELETE CASCADE,
  modalidade_id text NOT NULL REFERENCES public.modalidades_ensino(id) ON UPDATE CASCADE,
  habilitada boolean NOT NULL DEFAULT true,
  observacoes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rede_id, modalidade_id)
);

CREATE INDEX IF NOT EXISTS idx_rede_etapas_rede_id
  ON public.rede_etapas_ensino (rede_id, ordem);

CREATE INDEX IF NOT EXISTS idx_rede_modalidades_rede_id
  ON public.rede_modalidades_ensino (rede_id);

DROP TRIGGER IF EXISTS trg_rede_etapas_ensino_updated_at ON public.rede_etapas_ensino;
CREATE TRIGGER trg_rede_etapas_ensino_updated_at
  BEFORE UPDATE ON public.rede_etapas_ensino
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_catalogo_updated_at();

DROP TRIGGER IF EXISTS trg_rede_modalidades_ensino_updated_at ON public.rede_modalidades_ensino;
CREATE TRIGGER trg_rede_modalidades_ensino_updated_at
  BEFORE UPDATE ON public.rede_modalidades_ensino
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_catalogo_updated_at();

ALTER TABLE public.rede_etapas_ensino ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rede_modalidades_ensino ENABLE ROW LEVEL SECURITY;

-- RLS rede_etapas_ensino
DROP POLICY IF EXISTS rede_etapas_ensino_select ON public.rede_etapas_ensino;
CREATE POLICY rede_etapas_ensino_select ON public.rede_etapas_ensino
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR rede_id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS rede_etapas_ensino_insert ON public.rede_etapas_ensino;
CREATE POLICY rede_etapas_ensino_insert ON public.rede_etapas_ensino
  FOR INSERT TO authenticated
  WITH CHECK (public.p_pode_configurar_pedagogia(rede_id));

DROP POLICY IF EXISTS rede_etapas_ensino_update ON public.rede_etapas_ensino;
CREATE POLICY rede_etapas_ensino_update ON public.rede_etapas_ensino
  FOR UPDATE TO authenticated
  USING (public.p_pode_configurar_pedagogia(rede_id))
  WITH CHECK (public.p_pode_configurar_pedagogia(rede_id));

DROP POLICY IF EXISTS rede_etapas_ensino_delete ON public.rede_etapas_ensino;
CREATE POLICY rede_etapas_ensino_delete ON public.rede_etapas_ensino
  FOR DELETE TO authenticated
  USING (public.p_pode_configurar_pedagogia(rede_id));

-- RLS rede_modalidades_ensino
DROP POLICY IF EXISTS rede_modalidades_ensino_select ON public.rede_modalidades_ensino;
CREATE POLICY rede_modalidades_ensino_select ON public.rede_modalidades_ensino
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR rede_id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS rede_modalidades_ensino_insert ON public.rede_modalidades_ensino;
CREATE POLICY rede_modalidades_ensino_insert ON public.rede_modalidades_ensino
  FOR INSERT TO authenticated
  WITH CHECK (public.p_pode_configurar_pedagogia(rede_id));

DROP POLICY IF EXISTS rede_modalidades_ensino_update ON public.rede_modalidades_ensino;
CREATE POLICY rede_modalidades_ensino_update ON public.rede_modalidades_ensino
  FOR UPDATE TO authenticated
  USING (public.p_pode_configurar_pedagogia(rede_id))
  WITH CHECK (public.p_pode_configurar_pedagogia(rede_id));

DROP POLICY IF EXISTS rede_modalidades_ensino_delete ON public.rede_modalidades_ensino;
CREATE POLICY rede_modalidades_ensino_delete ON public.rede_modalidades_ensino
  FOR DELETE TO authenticated
  USING (public.p_pode_configurar_pedagogia(rede_id));

REVOKE ALL ON TABLE public.rede_etapas_ensino FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rede_etapas_ensino TO authenticated;

REVOKE ALL ON TABLE public.rede_modalidades_ensino FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rede_modalidades_ensino TO authenticated;
