-- FASE 6: Evolucao e versionamento de regras de avaliacao com escopo por rede.
-- Nao-destrutiva: preserva todos os registros existentes (versao=1, rede_id=NULL = padrao global).

-- 1. Ampliar CHECKs de tipo_periodo e tipo_avaliacao
DO $$
DECLARE
  v_constraint text;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.regras_avaliacao'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%tipo_periodo%'
        OR pg_get_constraintdef(oid) ILIKE '%tipo_avaliacao%'
      )
  LOOP
    EXECUTE format('ALTER TABLE public.regras_avaliacao DROP CONSTRAINT %I', v_constraint);
  END LOOP;
END $$;

ALTER TABLE public.regras_avaliacao
  ADD CONSTRAINT regras_avaliacao_tipo_periodo_check
    CHECK (tipo_periodo IN ('BIMESTRAL', 'TRIMESTRAL', 'SEMESTRAL', 'ANUAL')),
  ADD CONSTRAINT regras_avaliacao_tipo_avaliacao_check
    CHECK (tipo_avaliacao IN ('NOTA', 'CONCEITO', 'PARECER', 'MISTA'));

-- 2. Adicionar colunas de escopo multi-tenant e versionamento
ALTER TABLE public.regras_avaliacao
  ADD COLUMN IF NOT EXISTS rede_id uuid NULL REFERENCES public.redes_ensino(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS versao integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS escala_maxima numeric NULL,
  ADD COLUMN IF NOT EXISTS aprovacao_por_ciclo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS vigencia_inicio date NULL,
  ADD COLUMN IF NOT EXISTS vigencia_fim date NULL,
  ADD COLUMN IF NOT EXISTS ativa boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS regra_origem_id text NULL REFERENCES public.regras_avaliacao(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Remover UNIQUE antigo (etapa_id, modalidade_id) para permitir multiplas redes e versoes
ALTER TABLE public.regras_avaliacao
  DROP CONSTRAINT IF EXISTS regras_avaliacao_etapa_id_modalidade_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_regras_avaliacao_escopo_versao
  ON public.regras_avaliacao (
    COALESCE(rede_id, '00000000-0000-0000-0000-000000000000'::uuid),
    etapa_id,
    modalidade_id,
    versao
  );

CREATE INDEX IF NOT EXISTS idx_regras_avaliacao_rede_ativa
  ON public.regras_avaliacao (rede_id, etapa_id, modalidade_id, ativa);

DROP TRIGGER IF EXISTS trg_regras_avaliacao_updated_at ON public.regras_avaliacao;
CREATE TRIGGER trg_regras_avaliacao_updated_at
  BEFORE UPDATE ON public.regras_avaliacao
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_catalogo_updated_at();

-- 3. RLS multi-tenant: globais (rede_id IS NULL) apenas ADMIN escreve;
--    regras da rede (rede_id NOT NULL) ADMIN ou GESTOR_SEMEC da propria rede escreve.
DROP POLICY IF EXISTS regras_avaliacao_select ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_select ON public.regras_avaliacao
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR rede_id IS NULL
    OR rede_id = public.get_user_rede_id()
  );

DROP POLICY IF EXISTS regras_avaliacao_insert ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_insert ON public.regras_avaliacao
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
  );

DROP POLICY IF EXISTS regras_avaliacao_update ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_update ON public.regras_avaliacao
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

DROP POLICY IF EXISTS regras_avaliacao_delete ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_delete ON public.regras_avaliacao
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND rede_id IS NOT NULL
      AND rede_id = public.get_user_rede_id()
    )
  );
