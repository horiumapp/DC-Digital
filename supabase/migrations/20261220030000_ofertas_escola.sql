-- FASE 4: Ofertas educacionais por escola e caracterizacao institucional.
-- Nao-destrutiva: adiciona campos opcionais em public.escolas e cria public.ofertas_escola.

ALTER TABLE public.escolas
  ADD COLUMN IF NOT EXISTS localizacao text NULL
    CHECK (localizacao IS NULL OR localizacao IN ('URBANA', 'RURAL')),
  ADD COLUMN IF NOT EXISTS caracterizacao_institucional text NULL,
  ADD COLUMN IF NOT EXISTS calendario_diferenciado boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.ofertas_escola (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE CASCADE,
  escola_id uuid NOT NULL REFERENCES public.escolas(id) ON DELETE CASCADE,
  etapa_id text NOT NULL REFERENCES public.etapas_ensino(id) ON UPDATE CASCADE,
  fase_id text NULL REFERENCES public.fases_ensino(id) ON UPDATE CASCADE,
  modalidade_id text NOT NULL REFERENCES public.modalidades_ensino(id) ON UPDATE CASCADE,
  jornada text NOT NULL DEFAULT 'PARCIAL'
    CHECK (jornada IN ('PARCIAL', 'INTEGRAL', 'MISTA')),
  organizacao_pedagogica text NOT NULL DEFAULT 'SERIADA'
    CHECK (organizacao_pedagogica IN ('SERIADA', 'MULTISSERIADA', 'CICLOS', 'ALTERNANCIA', 'EJA')),
  permite_multisseriada boolean NOT NULL DEFAULT false,
  alternancia boolean NOT NULL DEFAULT false,
  calendario_diferenciado boolean NOT NULL DEFAULT false,
  ativa boolean NOT NULL DEFAULT true,
  observacoes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ofertas_escola_chave
  ON public.ofertas_escola (escola_id, etapa_id, COALESCE(fase_id, ''), modalidade_id);

CREATE INDEX IF NOT EXISTS idx_ofertas_escola_escola_ativa
  ON public.ofertas_escola (escola_id, ativa);

CREATE INDEX IF NOT EXISTS idx_ofertas_escola_rede_escola
  ON public.ofertas_escola (rede_id, escola_id);

CREATE INDEX IF NOT EXISTS idx_ofertas_escola_etapa_modalidade
  ON public.ofertas_escola (etapa_id, modalidade_id);

-- Integridade: garante coerencia de rede_id entre oferta e escola
CREATE OR REPLACE FUNCTION public.validar_oferta_escola_rede()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_escola_rede_id uuid;
BEGIN
  SELECT rede_id INTO v_escola_rede_id
  FROM public.escolas
  WHERE id = NEW.escola_id;

  IF NEW.rede_id IS NULL THEN
    NEW.rede_id := v_escola_rede_id;
  ELSIF v_escola_rede_id IS NOT NULL AND NEW.rede_id <> v_escola_rede_id THEN
    RAISE EXCEPTION 'A oferta escolar não pertence à mesma rede da escola.'
      USING ERRCODE = '23514';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ofertas_escola_validar_rede ON public.ofertas_escola;
CREATE TRIGGER trg_ofertas_escola_validar_rede
  BEFORE INSERT OR UPDATE ON public.ofertas_escola
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_oferta_escola_rede();

-- RLS: escolas consultam somente suas proprias ofertas; apenas ADMIN/GESTOR_SEMEC da rede gerenciam
ALTER TABLE public.ofertas_escola ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ofertas_escola_select ON public.ofertas_escola;
CREATE POLICY ofertas_escola_select ON public.ofertas_escola
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
    OR escola_id = public.get_user_escola_id()
  );

DROP POLICY IF EXISTS ofertas_escola_insert ON public.ofertas_escola;
CREATE POLICY ofertas_escola_insert ON public.ofertas_escola
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
  );

DROP POLICY IF EXISTS ofertas_escola_update ON public.ofertas_escola;
CREATE POLICY ofertas_escola_update ON public.ofertas_escola
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
  );

DROP POLICY IF EXISTS ofertas_escola_delete ON public.ofertas_escola;
CREATE POLICY ofertas_escola_delete ON public.ofertas_escola
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND public.p_escola_rede_permitida(escola_id)
    )
  );

REVOKE ALL ON TABLE public.ofertas_escola FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ofertas_escola TO authenticated;
