-- FASE 2: Evolucao dos catalogos globais de etapas, fases, series/anos e modalidades.
-- Nao-destrutiva: preserva integralmente todos os IDs legados (CRECHE, PRE_ESCOLA,
-- FUNDAMENTAL_I, FUNDAMENTAL_II, MEDIO, REGULAR, EJA, EDUCACAO_CAMPO, EDUCACAO_ESPECIAL).

-- 1. Helper generico de updated_at para catalogos pedagogicos
CREATE OR REPLACE FUNCTION public.touch_catalogo_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- 2. Evolucao de public.etapas_ensino
ALTER TABLE public.etapas_ensino
  ADD COLUMN IF NOT EXISTS descricao text NULL,
  ADD COLUMN IF NOT EXISTS etapa_pai_id text NULL REFERENCES public.etapas_ensino(id) ON UPDATE CASCADE,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS trg_etapas_ensino_updated_at ON public.etapas_ensino;
CREATE TRIGGER trg_etapas_ensino_updated_at
  BEFORE UPDATE ON public.etapas_ensino
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_catalogo_updated_at();

-- Macro-etapas (mantendo IDs legados intactos)
INSERT INTO public.etapas_ensino (id, nome, ordem, ativa, descricao) VALUES
  ('EDUCACAO_INFANTIL', 'Educação Infantil', 0, true, 'Primeira etapa da educação básica (Creche e Pré-escola)'),
  ('ENSINO_FUNDAMENTAL', 'Ensino Fundamental', 10, true, 'Segunda etapa da educação básica (Anos Iniciais e Anos Finais)'),
  ('EJA_ETAPA', 'Educação de Jovens e Adultos (EJA)', 20, true, 'Organização própria de etapas e segmentos para jovens e adultos')
ON CONFLICT (id) DO UPDATE SET
  nome = EXCLUDED.nome,
  ordem = EXCLUDED.ordem,
  ativa = EXCLUDED.ativa,
  descricao = EXCLUDED.descricao;

-- Vincula sub-etapas legadas as respectivas macro-etapas (sem alterar seus IDs)
UPDATE public.etapas_ensino SET etapa_pai_id = 'EDUCACAO_INFANTIL'
WHERE id IN ('CRECHE', 'PRE_ESCOLA') AND etapa_pai_id IS NULL;

UPDATE public.etapas_ensino SET etapa_pai_id = 'ENSINO_FUNDAMENTAL'
WHERE id IN ('FUNDAMENTAL_I', 'FUNDAMENTAL_II') AND etapa_pai_id IS NULL;

-- 3. Evolucao de public.modalidades_ensino
ALTER TABLE public.modalidades_ensino
  ADD COLUMN IF NOT EXISTS descricao text NULL,
  ADD COLUMN IF NOT EXISTS ordem integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS trg_modalidades_ensino_updated_at ON public.modalidades_ensino;
CREATE TRIGGER trg_modalidades_ensino_updated_at
  BEFORE UPDATE ON public.modalidades_ensino
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_catalogo_updated_at();

-- Separa conceitualmente modalidade EDUCACAO_ESPECIAL do atendimento AEE
INSERT INTO public.modalidades_ensino (id, nome, ordem, ativa, descricao) VALUES
  ('REGULAR', 'Ensino Regular', 1, true, 'Oferta regular presencial da educação básica'),
  ('EJA', 'Educação de Jovens e Adultos', 2, true, 'Modalidade destinada a jovens, adultos e idosos'),
  ('EDUCACAO_CAMPO', 'Educação do Campo', 3, true, 'Modalidade adaptada às realidades rurais, ribeirinhas e do campo'),
  ('EDUCACAO_INDIGENA', 'Educação Escolar Indígena', 4, true, 'Modalidade diferenciada para povos e comunidades indígenas'),
  ('EDUCACAO_QUILOMBOLA', 'Educação Escolar Quilombola', 5, true, 'Modalidade voltada às comunidades quilombolas'),
  ('EDUCACAO_ESPECIAL', 'Educação Especial', 6, true, 'Modalidade transversal a todos os níveis e etapas (não substitui o AEE)'),
  ('EDUCACAO_PROFISSIONAL', 'Educação Profissional e Tecnológica', 7, true, 'Modalidade de formação técnica e profissional'),
  ('EAD', 'Educação a Distância', 8, true, 'Modalidade mediada por tecnologias de informação e comunicação')
ON CONFLICT (id) DO UPDATE SET
  nome = EXCLUDED.nome,
  ordem = EXCLUDED.ordem,
  ativa = EXCLUDED.ativa,
  descricao = EXCLUDED.descricao;

-- 4. Tabela public.fases_ensino
CREATE TABLE IF NOT EXISTS public.fases_ensino (
  id text PRIMARY KEY,
  etapa_id text NOT NULL REFERENCES public.etapas_ensino(id) ON UPDATE CASCADE,
  nome text NOT NULL,
  codigo_legado text NULL,
  ordem integer NOT NULL DEFAULT 0,
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fases_ensino_etapa_id
  ON public.fases_ensino (etapa_id, ordem);

DROP TRIGGER IF EXISTS trg_fases_ensino_updated_at ON public.fases_ensino;
CREATE TRIGGER trg_fases_ensino_updated_at
  BEFORE UPDATE ON public.fases_ensino
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_catalogo_updated_at();

INSERT INTO public.fases_ensino (id, etapa_id, nome, codigo_legado, ordem, ativa) VALUES
  ('FASE_CRECHE', 'EDUCACAO_INFANTIL', 'Creche', 'CRECHE', 1, true),
  ('FASE_PRE_ESCOLA', 'EDUCACAO_INFANTIL', 'Pré-escola', 'PRE_ESCOLA', 2, true),
  ('FASE_FUND_INICIAIS', 'ENSINO_FUNDAMENTAL', 'Anos Iniciais', 'FUNDAMENTAL_I', 3, true),
  ('FASE_FUND_FINAIS', 'ENSINO_FUNDAMENTAL', 'Anos Finais', 'FUNDAMENTAL_II', 4, true),
  ('FASE_MEDIO', 'MEDIO', 'Ensino Médio', 'MEDIO', 5, true),
  ('FASE_EJA_SEGMENTO_I', 'EJA_ETAPA', '1º Segmento (Anos Iniciais)', NULL, 6, true),
  ('FASE_EJA_SEGMENTO_II', 'EJA_ETAPA', '2º Segmento (Anos Finais)', NULL, 7, true)
ON CONFLICT (id) DO UPDATE SET
  etapa_id = EXCLUDED.etapa_id,
  nome = EXCLUDED.nome,
  codigo_legado = EXCLUDED.codigo_legado,
  ordem = EXCLUDED.ordem,
  ativa = EXCLUDED.ativa;

-- 5. Tabela public.series_anos
CREATE TABLE IF NOT EXISTS public.series_anos (
  id text PRIMARY KEY,
  etapa_id text NOT NULL REFERENCES public.etapas_ensino(id) ON UPDATE CASCADE,
  fase_id text NOT NULL REFERENCES public.fases_ensino(id) ON UPDATE CASCADE,
  nome text NOT NULL,
  sigla text NULL,
  ordem integer NOT NULL DEFAULT 0,
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_series_anos_fase_id
  ON public.series_anos (fase_id, ordem);

CREATE INDEX IF NOT EXISTS idx_series_anos_etapa_id
  ON public.series_anos (etapa_id, ordem);

DROP TRIGGER IF EXISTS trg_series_anos_updated_at ON public.series_anos;
CREATE TRIGGER trg_series_anos_updated_at
  BEFORE UPDATE ON public.series_anos
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_catalogo_updated_at();

INSERT INTO public.series_anos (id, etapa_id, fase_id, nome, sigla, ordem, ativa) VALUES
  -- Educação Infantil - Creche
  ('BERCARIO', 'EDUCACAO_INFANTIL', 'FASE_CRECHE', 'Berçário', 'BER', 1, true),
  ('MATERNAL_I', 'EDUCACAO_INFANTIL', 'FASE_CRECHE', 'Maternal I', 'MAT I', 2, true),
  ('MATERNAL_II', 'EDUCACAO_INFANTIL', 'FASE_CRECHE', 'Maternal II', 'MAT II', 3, true),
  -- Educação Infantil - Pré-escola
  ('PRE_I', 'EDUCACAO_INFANTIL', 'FASE_PRE_ESCOLA', 'Pré I', 'PRÉ I', 4, true),
  ('PRE_II', 'EDUCACAO_INFANTIL', 'FASE_PRE_ESCOLA', 'Pré II', 'PRÉ II', 5, true),
  -- Ensino Fundamental - Anos Iniciais
  ('FUND_1', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_INICIAIS', '1º ano', '1º ANO', 10, true),
  ('FUND_2', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_INICIAIS', '2º ano', '2º ANO', 11, true),
  ('FUND_3', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_INICIAIS', '3º ano', '3º ANO', 12, true),
  ('FUND_4', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_INICIAIS', '4º ano', '4º ANO', 13, true),
  ('FUND_5', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_INICIAIS', '5º ano', '5º ANO', 14, true),
  -- Ensino Fundamental - Anos Finais
  ('FUND_6', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_FINAIS', '6º ano', '6º ANO', 15, true),
  ('FUND_7', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_FINAIS', '7º ano', '7º ANO', 16, true),
  ('FUND_8', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_FINAIS', '8º ano', '8º ANO', 17, true),
  ('FUND_9', 'ENSINO_FUNDAMENTAL', 'FASE_FUND_FINAIS', '9º ano', '9º ANO', 18, true),
  -- Ensino Médio
  ('MEDIO_1', 'MEDIO', 'FASE_MEDIO', '1ª série', '1ª SÉR', 20, true),
  ('MEDIO_2', 'MEDIO', 'FASE_MEDIO', '2ª série', '2ª SÉR', 21, true),
  ('MEDIO_3', 'MEDIO', 'FASE_MEDIO', '3ª série', '3ª SÉR', 22, true),
  -- EJA (configuração inicial; cada rede pode ajustar)
  ('EJA_1_ETAPA', 'EJA_ETAPA', 'FASE_EJA_SEGMENTO_I', '1ª Etapa EJA', 'EJA I', 30, true),
  ('EJA_2_ETAPA', 'EJA_ETAPA', 'FASE_EJA_SEGMENTO_I', '2ª Etapa EJA', 'EJA II', 31, true),
  ('EJA_3_ETAPA', 'EJA_ETAPA', 'FASE_EJA_SEGMENTO_II', '3ª Etapa EJA', 'EJA III', 32, true),
  ('EJA_4_ETAPA', 'EJA_ETAPA', 'FASE_EJA_SEGMENTO_II', '4ª Etapa EJA', 'EJA IV', 33, true)
ON CONFLICT (id) DO UPDATE SET
  etapa_id = EXCLUDED.etapa_id,
  fase_id = EXCLUDED.fase_id,
  nome = EXCLUDED.nome,
  sigla = EXCLUDED.sigla,
  ordem = EXCLUDED.ordem,
  ativa = EXCLUDED.ativa;

-- 6. RLS para fases_ensino e series_anos (leitura autenticados, escrita somente ADMIN)
ALTER TABLE public.fases_ensino ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.series_anos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fases_ensino_select ON public.fases_ensino;
CREATE POLICY fases_ensino_select ON public.fases_ensino
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS fases_ensino_insert ON public.fases_ensino;
CREATE POLICY fases_ensino_insert ON public.fases_ensino
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');
DROP POLICY IF EXISTS fases_ensino_update ON public.fases_ensino;
CREATE POLICY fases_ensino_update ON public.fases_ensino
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN')
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');
DROP POLICY IF EXISTS fases_ensino_delete ON public.fases_ensino;
CREATE POLICY fases_ensino_delete ON public.fases_ensino
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN');

DROP POLICY IF EXISTS series_anos_select ON public.series_anos;
CREATE POLICY series_anos_select ON public.series_anos
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS series_anos_insert ON public.series_anos;
CREATE POLICY series_anos_insert ON public.series_anos
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');
DROP POLICY IF EXISTS series_anos_update ON public.series_anos;
CREATE POLICY series_anos_update ON public.series_anos
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN')
  WITH CHECK ((SELECT public.get_user_role()) = 'ADMIN');
DROP POLICY IF EXISTS series_anos_delete ON public.series_anos;
CREATE POLICY series_anos_delete ON public.series_anos
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) = 'ADMIN');

REVOKE ALL ON TABLE public.fases_ensino FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.fases_ensino TO authenticated;

REVOKE ALL ON TABLE public.series_anos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.series_anos TO authenticated;
