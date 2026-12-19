-- Módulo 1: Calendário letivo configurável por escola / modalidade.
-- Compatível com APP_CONFIG.PERIODOS e turmas existentes.

CREATE TABLE IF NOT EXISTS public.calendarios_letivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  ano_letivo text NOT NULL,
  escola_id uuid NULL REFERENCES public.escolas(id) ON DELETE CASCADE,
  modalidade_id text NULL REFERENCES public.modalidades_ensino(id) ON UPDATE CASCADE,
  ativo boolean NOT NULL DEFAULT true,
  padrao boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.calendario_periodos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  calendario_id uuid NOT NULL REFERENCES public.calendarios_letivos(id) ON DELETE CASCADE,
  codigo text NOT NULL,
  nome text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('bimestre', 'trimestre', 'semestre', 'unico', 'recuperacao')),
  ordem smallint NOT NULL DEFAULT 1,
  data_inicio date NOT NULL,
  data_fim date NOT NULL,
  CHECK (data_fim >= data_inicio),
  UNIQUE (calendario_id, codigo)
);

CREATE INDEX IF NOT EXISTS idx_calendarios_letivos_escola_mod
  ON public.calendarios_letivos (ano_letivo, escola_id, modalidade_id, ativo);

CREATE INDEX IF NOT EXISTS idx_calendario_periodos_calendario
  ON public.calendario_periodos (calendario_id, ordem);

ALTER TABLE public.turmas
  ADD COLUMN IF NOT EXISTS calendario_id uuid NULL REFERENCES public.calendarios_letivos(id) ON DELETE SET NULL;

-- RLS no padrão de 20261010000002_feriados_rede.sql
ALTER TABLE public.calendarios_letivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calendario_periodos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calendarios_letivos_select ON public.calendarios_letivos;
CREATE POLICY calendarios_letivos_select ON public.calendarios_letivos
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS calendarios_letivos_insert ON public.calendarios_letivos;
CREATE POLICY calendarios_letivos_insert ON public.calendarios_letivos
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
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
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) = 'GESTOR'
      AND escola_id IS NOT NULL
      AND public.p_escola_permitida(escola_id)
    )
  )
  WITH CHECK (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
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
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) = 'GESTOR'
      AND escola_id IS NOT NULL
      AND public.p_escola_permitida(escola_id)
    )
  );

DROP POLICY IF EXISTS calendario_periodos_select ON public.calendario_periodos;
CREATE POLICY calendario_periodos_select ON public.calendario_periodos
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS calendario_periodos_insert ON public.calendario_periodos;
CREATE POLICY calendario_periodos_insert ON public.calendario_periodos
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.calendarios_letivos c
      WHERE c.id = calendario_id
        AND (
          (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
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
          (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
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
          (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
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
          (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
          OR (
            (SELECT public.get_user_role()) = 'GESTOR'
            AND c.escola_id IS NOT NULL
            AND public.p_escola_permitida(c.escola_id)
          )
        )
    )
  );

REVOKE ALL ON TABLE public.calendarios_letivos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.calendarios_letivos TO authenticated;

REVOKE ALL ON TABLE public.calendario_periodos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.calendario_periodos TO authenticated;

-- Seed do calendário padrão 2026 espelhando APP_CONFIG.PERIODOS
DO $$
DECLARE
  v_cal_id uuid;
BEGIN
  SELECT id INTO v_cal_id
  FROM public.calendarios_letivos
  WHERE ano_letivo = '2026' AND padrao = true AND escola_id IS NULL
  LIMIT 1;

  IF v_cal_id IS NULL THEN
    INSERT INTO public.calendarios_letivos (nome, ano_letivo, escola_id, modalidade_id, ativo, padrao)
    VALUES ('Calendário Padrão da Rede 2026', '2026', NULL, NULL, true, true)
    RETURNING id INTO v_cal_id;
  END IF;

  INSERT INTO public.calendario_periodos (calendario_id, codigo, nome, tipo, ordem, data_inicio, data_fim)
  VALUES
    (v_cal_id, '1. BIMESTRE', '1º Bimestre', 'bimestre', 1, '2026-02-05', '2026-04-23'),
    (v_cal_id, '2. BIMESTRE', '2º Bimestre', 'bimestre', 2, '2026-04-24', '2026-07-07'),
    (v_cal_id, '3. BIMESTRE', '3º Bimestre', 'bimestre', 3, '2026-07-16', '2026-09-24'),
    (v_cal_id, '4. BIMESTRE', '4º Bimestre', 'bimestre', 4, '2026-09-25', '2026-12-14'),
    (v_cal_id, '1. SEMESTRE', '1º Semestre', 'semestre', 5, '2026-02-05', '2026-07-07'),
    (v_cal_id, '2. SEMESTRE', '2º Semestre', 'semestre', 6, '2026-07-16', '2026-12-14'),
    (v_cal_id, 'ÚNICO', 'Período Único', 'unico', 7, '2026-02-05', '2026-12-14'),
    (v_cal_id, 'RECUPERAÇÃO', 'Recuperação Final', 'recuperacao', 8, '2026-12-15', '2026-12-18')
  ON CONFLICT (calendario_id, codigo) DO UPDATE SET
    nome = EXCLUDED.nome,
    tipo = EXCLUDED.tipo,
    ordem = EXCLUDED.ordem,
    data_inicio = EXCLUDED.data_inicio,
    data_fim = EXCLUDED.data_fim;
END $$;
