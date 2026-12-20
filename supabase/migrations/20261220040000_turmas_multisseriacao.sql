-- FASE 5: Cadastro de turmas, fases, organizacao pedagogica e multisseriacao.
-- Nao-destrutiva: preserva turmas.regime_multisseriado e alunos.serie_ano.

ALTER TABLE public.turmas
  ADD COLUMN IF NOT EXISTS fase_id text NULL REFERENCES public.fases_ensino(id) ON UPDATE CASCADE,
  ADD COLUMN IF NOT EXISTS organizacao_turma text NULL
    CHECK (organizacao_turma IS NULL OR organizacao_turma IN ('SERIADA', 'MULTISSERIADA', 'CICLOS', 'ALTERNANCIA', 'EJA')),
  ADD COLUMN IF NOT EXISTS oferta_escola_id uuid NULL REFERENCES public.ofertas_escola(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_turmas_fase_id
  ON public.turmas (fase_id);

CREATE INDEX IF NOT EXISTS idx_turmas_oferta_escola_id
  ON public.turmas (oferta_escola_id);

-- Relacionamento N:N entre turma e series/anos (permite multisseriacao real)
CREATE TABLE IF NOT EXISTS public.turma_series_anos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turma_id uuid NOT NULL REFERENCES public.turmas(id) ON DELETE CASCADE,
  serie_ano_id text NOT NULL REFERENCES public.series_anos(id) ON UPDATE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (turma_id, serie_ano_id)
);

CREATE INDEX IF NOT EXISTS idx_turma_series_anos_turma
  ON public.turma_series_anos (turma_id);

CREATE INDEX IF NOT EXISTS idx_turma_series_anos_serie
  ON public.turma_series_anos (serie_ano_id);

-- Vinculo individual da serie/ano do estudante (mantendo coluna legada alunos.serie_ano)
ALTER TABLE public.alunos
  ADD COLUMN IF NOT EXISTS serie_ano_id text NULL REFERENCES public.series_anos(id) ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS idx_alunos_serie_ano_id
  ON public.alunos (serie_ano_id);

-- RLS para turma_series_anos
ALTER TABLE public.turma_series_anos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS turma_series_anos_select ON public.turma_series_anos;
CREATE POLICY turma_series_anos_select ON public.turma_series_anos
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR EXISTS (
      SELECT 1 FROM public.turmas t
      WHERE t.id = turma_id
        AND (
          (
            (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
            AND public.p_escola_rede_permitida(t.escola_id)
          )
          OR (
            (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
            AND t.escola_id = public.get_user_escola_id()
          )
          OR public.professor_tem_acesso_a_turma(t.id)
          OR public.aluno_tem_acesso_a_turma(t.id)
        )
    )
  );

DROP POLICY IF EXISTS turma_series_anos_insert ON public.turma_series_anos;
CREATE POLICY turma_series_anos_insert ON public.turma_series_anos
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR EXISTS (
      SELECT 1 FROM public.turmas t
      WHERE t.id = turma_id
        AND public.p_escola_permitida(t.escola_id)
    )
  );

DROP POLICY IF EXISTS turma_series_anos_update ON public.turma_series_anos;
CREATE POLICY turma_series_anos_update ON public.turma_series_anos
  FOR UPDATE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR EXISTS (
      SELECT 1 FROM public.turmas t
      WHERE t.id = turma_id
        AND public.p_escola_permitida(t.escola_id)
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR EXISTS (
      SELECT 1 FROM public.turmas t
      WHERE t.id = turma_id
        AND public.p_escola_permitida(t.escola_id)
    )
  );

DROP POLICY IF EXISTS turma_series_anos_delete ON public.turma_series_anos;
CREATE POLICY turma_series_anos_delete ON public.turma_series_anos
  FOR DELETE TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR EXISTS (
      SELECT 1 FROM public.turmas t
      WHERE t.id = turma_id
        AND public.p_escola_permitida(t.escola_id)
    )
  );

REVOKE ALL ON TABLE public.turma_series_anos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.turma_series_anos TO authenticated;
