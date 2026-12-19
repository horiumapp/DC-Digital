-- Fase 1: Suporte a múltiplas etapas, modalidades de ensino e regras de avaliação.
-- Compatível com turmas existentes (colunas nullable + trigger de preenchimento automático).

CREATE TABLE IF NOT EXISTS public.etapas_ensino (
  id text PRIMARY KEY,
  nome text NOT NULL,
  ordem integer NOT NULL DEFAULT 0,
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.modalidades_ensino (
  id text PRIMARY KEY,
  nome text NOT NULL,
  ativa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.regras_avaliacao (
  id text PRIMARY KEY,
  etapa_id text NOT NULL REFERENCES public.etapas_ensino(id) ON UPDATE CASCADE,
  modalidade_id text NOT NULL REFERENCES public.modalidades_ensino(id) ON UPDATE CASCADE,
  tipo_periodo text NOT NULL CHECK (tipo_periodo IN ('BIMESTRAL', 'SEMESTRAL', 'ANUAL')),
  tipo_avaliacao text NOT NULL CHECK (tipo_avaliacao IN ('NOTA', 'PARECER', 'MISTA')),
  limites_periodo jsonb NOT NULL DEFAULT '{}'::jsonb,
  media_aprovacao numeric NOT NULL DEFAULT 50,
  frequencia_minima numeric NOT NULL DEFAULT 75,
  permite_retencao boolean NOT NULL DEFAULT true,
  permite_recuperacao boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (etapa_id, modalidade_id)
);

-- Seeds iniciais
INSERT INTO public.etapas_ensino (id, nome, ordem, ativa) VALUES
  ('CRECHE', 'Creche', 1, true),
  ('PRE_ESCOLA', 'Pré-escola', 2, true),
  ('FUNDAMENTAL_I', 'Fundamental Anos Iniciais (1° ao 5° ANO)', 3, true),
  ('FUNDAMENTAL_II', 'Fundamental Anos Finais (6° ao 9° ANO)', 4, true),
  ('MEDIO', 'Ensino Médio', 5, true)
ON CONFLICT (id) DO UPDATE SET
  nome = EXCLUDED.nome,
  ordem = EXCLUDED.ordem,
  ativa = EXCLUDED.ativa;

INSERT INTO public.modalidades_ensino (id, nome, ativa) VALUES
  ('REGULAR', 'Ensino Regular', true),
  ('EJA', 'EJA (Educação de Jovens e Adultos)', true),
  ('EDUCACAO_CAMPO', 'Educação do Campo', true),
  ('EDUCACAO_ESPECIAL', 'Educação Especial / AEE', true)
ON CONFLICT (id) DO UPDATE SET
  nome = EXCLUDED.nome,
  ativa = EXCLUDED.ativa;

INSERT INTO public.regras_avaliacao (
  id, etapa_id, modalidade_id, tipo_periodo, tipo_avaliacao,
  limites_periodo, media_aprovacao, frequencia_minima, permite_retencao, permite_recuperacao
) VALUES
  ('REGRA_CRECHE', 'CRECHE', 'REGULAR', 'ANUAL', 'PARECER', '{}'::jsonb, 0, 0, false, false),
  ('REGRA_PRE_ESCOLA', 'PRE_ESCOLA', 'REGULAR', 'BIMESTRAL', 'PARECER', '{}'::jsonb, 0, 60, false, false),
  ('REGRA_FUNDAMENTAL_I', 'FUNDAMENTAL_I', 'REGULAR', 'BIMESTRAL', 'NOTA', '{"1": 20, "2": 20, "3": 30, "4": 30}'::jsonb, 50, 75, true, true),
  ('REGRA_FUNDAMENTAL_II', 'FUNDAMENTAL_II', 'REGULAR', 'BIMESTRAL', 'NOTA', '{"1": 20, "2": 20, "3": 30, "4": 30}'::jsonb, 50, 75, true, true),
  ('REGRA_EJA', 'FUNDAMENTAL_I', 'EJA', 'SEMESTRAL', 'NOTA', '{"1": 20, "2": 20}'::jsonb, 20, 75, true, true),
  ('REGRA_EJA_FUND_II', 'FUNDAMENTAL_II', 'EJA', 'SEMESTRAL', 'NOTA', '{"1": 20, "2": 20}'::jsonb, 20, 75, true, true),
  ('REGRA_EDUCACAO_CAMPO', 'FUNDAMENTAL_I', 'EDUCACAO_CAMPO', 'BIMESTRAL', 'NOTA', '{"1": 20, "2": 20, "3": 30, "4": 30}'::jsonb, 50, 75, true, true),
  ('REGRA_EDUCACAO_CAMPO_II', 'FUNDAMENTAL_II', 'EDUCACAO_CAMPO', 'BIMESTRAL', 'NOTA', '{"1": 20, "2": 20, "3": 30, "4": 30}'::jsonb, 50, 75, true, true)
ON CONFLICT (id) DO UPDATE SET
  etapa_id = EXCLUDED.etapa_id,
  modalidade_id = EXCLUDED.modalidade_id,
  tipo_periodo = EXCLUDED.tipo_periodo,
  tipo_avaliacao = EXCLUDED.tipo_avaliacao,
  limites_periodo = EXCLUDED.limites_periodo,
  media_aprovacao = EXCLUDED.media_aprovacao,
  frequencia_minima = EXCLUDED.frequencia_minima,
  permite_retencao = EXCLUDED.permite_retencao,
  permite_recuperacao = EXCLUDED.permite_recuperacao;

-- Evolução incremental de public.turmas
ALTER TABLE public.turmas
  ADD COLUMN IF NOT EXISTS etapa_id text REFERENCES public.etapas_ensino(id),
  ADD COLUMN IF NOT EXISTS modalidade_id text REFERENCES public.modalidades_ensino(id),
  ADD COLUMN IF NOT EXISTS regra_avaliacao_id text REFERENCES public.regras_avaliacao(id),
  ADD COLUMN IF NOT EXISTS regime_multisseriado boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_turmas_etapa_modalidade
  ON public.turmas (etapa_id, modalidade_id);

-- Trigger para preencher regra_avaliacao_id automaticamente ao salvar etapa_id / modalidade_id
CREATE OR REPLACE FUNCTION public.preencher_regra_avaliacao_turma()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_modalidade text;
  v_regra_id text;
BEGIN
  IF NEW.etapa_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_modalidade := COALESCE(NULLIF(TRIM(NEW.modalidade_id), ''), 'REGULAR');
  IF NEW.modalidade_id IS NULL THEN
    NEW.modalidade_id := v_modalidade;
  END IF;

  SELECT id INTO v_regra_id
  FROM public.regras_avaliacao
  WHERE etapa_id = NEW.etapa_id
    AND modalidade_id = v_modalidade
  LIMIT 1;

  IF v_regra_id IS NULL THEN
    SELECT id INTO v_regra_id
    FROM public.regras_avaliacao
    WHERE etapa_id = NEW.etapa_id
      AND modalidade_id = 'REGULAR'
    LIMIT 1;
  END IF;

  IF v_regra_id IS NOT NULL THEN
    NEW.regra_avaliacao_id := v_regra_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_turmas_preencher_regra_avaliacao ON public.turmas;
CREATE TRIGGER trg_turmas_preencher_regra_avaliacao
  BEFORE INSERT OR UPDATE OF etapa_id, modalidade_id, regra_avaliacao_id
  ON public.turmas
  FOR EACH ROW
  EXECUTE FUNCTION public.preencher_regra_avaliacao_turma();

-- Evolução incremental de public.alunos
ALTER TABLE public.alunos
  ADD COLUMN IF NOT EXISTS serie_ano text,
  ADD COLUMN IF NOT EXISTS aee_ativo boolean NOT NULL DEFAULT false;

-- RLS no padrão de 20261010000002_feriados_rede.sql
ALTER TABLE public.etapas_ensino ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modalidades_ensino ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.regras_avaliacao ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS etapas_ensino_select ON public.etapas_ensino;
CREATE POLICY etapas_ensino_select ON public.etapas_ensino
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS etapas_ensino_insert ON public.etapas_ensino;
CREATE POLICY etapas_ensino_insert ON public.etapas_ensino
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));
DROP POLICY IF EXISTS etapas_ensino_update ON public.etapas_ensino;
CREATE POLICY etapas_ensino_update ON public.etapas_ensino
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'))
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));
DROP POLICY IF EXISTS etapas_ensino_delete ON public.etapas_ensino;
CREATE POLICY etapas_ensino_delete ON public.etapas_ensino
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));

DROP POLICY IF EXISTS modalidades_ensino_select ON public.modalidades_ensino;
CREATE POLICY modalidades_ensino_select ON public.modalidades_ensino
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS modalidades_ensino_insert ON public.modalidades_ensino;
CREATE POLICY modalidades_ensino_insert ON public.modalidades_ensino
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));
DROP POLICY IF EXISTS modalidades_ensino_update ON public.modalidades_ensino;
CREATE POLICY modalidades_ensino_update ON public.modalidades_ensino
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'))
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));
DROP POLICY IF EXISTS modalidades_ensino_delete ON public.modalidades_ensino;
CREATE POLICY modalidades_ensino_delete ON public.modalidades_ensino
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));

DROP POLICY IF EXISTS regras_avaliacao_select ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_select ON public.regras_avaliacao
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS regras_avaliacao_insert ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_insert ON public.regras_avaliacao
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));
DROP POLICY IF EXISTS regras_avaliacao_update ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_update ON public.regras_avaliacao
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'))
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));
DROP POLICY IF EXISTS regras_avaliacao_delete ON public.regras_avaliacao;
CREATE POLICY regras_avaliacao_delete ON public.regras_avaliacao
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));

REVOKE ALL ON TABLE public.etapas_ensino FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.etapas_ensino TO authenticated;

REVOKE ALL ON TABLE public.modalidades_ensino FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modalidades_ensino TO authenticated;

REVOKE ALL ON TABLE public.regras_avaliacao FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.regras_avaliacao TO authenticated;
