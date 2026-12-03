-- Histórico escolar do aluno:
-- 1) anos/disciplinas manuais ou arquivados
-- 2) RPC que une dados do sistema (turmas via notas/frequências) + registros manuais

CREATE TABLE IF NOT EXISTS public.aluno_historico_anos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aluno_id uuid NOT NULL REFERENCES public.alunos(id) ON DELETE CASCADE,
  ano_letivo text NOT NULL,
  escola_id uuid REFERENCES public.escolas(id) ON DELETE SET NULL,
  escola_nome text NOT NULL,
  ensino text,
  fase text,
  turma_nome text,
  turma_id uuid REFERENCES public.turmas(id) ON DELETE SET NULL,
  situacao text,
  origem text NOT NULL DEFAULT 'MANUAL'
    CHECK (origem IN ('SISTEMA', 'MANUAL', 'IMPORTACAO')),
  criado_em timestamptz NOT NULL DEFAULT timezone('utc', now()),
  atualizado_em timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_aluno_historico_anos_unico
  ON public.aluno_historico_anos (
    aluno_id,
    ano_letivo,
    lower(trim(escola_nome)),
    lower(trim(coalesce(fase, '')))
  );

CREATE INDEX IF NOT EXISTS idx_aluno_historico_anos_aluno
  ON public.aluno_historico_anos (aluno_id, ano_letivo DESC);

CREATE TABLE IF NOT EXISTS public.aluno_historico_disciplinas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  historico_ano_id uuid NOT NULL REFERENCES public.aluno_historico_anos(id) ON DELETE CASCADE,
  disciplina text NOT NULL,
  carga_horaria numeric NOT NULL DEFAULT 0,
  faltas integer NOT NULL DEFAULT 0,
  nota numeric,
  situacao text,
  criado_em timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT aluno_historico_disciplinas_unica UNIQUE (historico_ano_id, disciplina)
);

CREATE INDEX IF NOT EXISTS idx_aluno_historico_disciplinas_ano
  ON public.aluno_historico_disciplinas (historico_ano_id);

ALTER TABLE public.aluno_historico_anos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aluno_historico_disciplinas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "aluno_historico_anos_select" ON public.aluno_historico_anos;
CREATE POLICY "aluno_historico_anos_select" ON public.aluno_historico_anos
  FOR SELECT TO authenticated
  USING (
    public.aluno_e_o_proprio(aluno_id)
    OR public.get_user_role() = 'ADMIN'
    OR (
      public.get_user_role() IN ('GESTOR', 'SECRETARIO')
      AND (
        escola_id = public.get_user_escola_id()
        OR EXISTS (
          SELECT 1 FROM public.alunos a
          WHERE a.id = aluno_historico_anos.aluno_id
            AND a.escola_id = public.get_user_escola_id()
        )
      )
    )
  );

DROP POLICY IF EXISTS "aluno_historico_anos_write" ON public.aluno_historico_anos;
CREATE POLICY "aluno_historico_anos_write" ON public.aluno_historico_anos
  FOR ALL TO authenticated
  USING (
    public.get_user_role() = 'ADMIN'
    OR (
      public.get_user_role() IN ('GESTOR', 'SECRETARIO')
      AND (
        escola_id = public.get_user_escola_id()
        OR EXISTS (
          SELECT 1 FROM public.alunos a
          WHERE a.id = aluno_historico_anos.aluno_id
            AND a.escola_id = public.get_user_escola_id()
        )
      )
    )
  )
  WITH CHECK (
    public.get_user_role() = 'ADMIN'
    OR (
      public.get_user_role() IN ('GESTOR', 'SECRETARIO')
      AND (
        escola_id = public.get_user_escola_id()
        OR EXISTS (
          SELECT 1 FROM public.alunos a
          WHERE a.id = aluno_historico_anos.aluno_id
            AND a.escola_id = public.get_user_escola_id()
        )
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
            AND (
              h.escola_id = public.get_user_escola_id()
              OR EXISTS (
                SELECT 1 FROM public.alunos a
                WHERE a.id = h.aluno_id
                  AND a.escola_id = public.get_user_escola_id()
              )
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS "aluno_historico_disciplinas_write" ON public.aluno_historico_disciplinas;
CREATE POLICY "aluno_historico_disciplinas_write" ON public.aluno_historico_disciplinas
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.aluno_historico_anos h
      WHERE h.id = historico_ano_id
        AND (
          public.get_user_role() = 'ADMIN'
          OR (
            public.get_user_role() IN ('GESTOR', 'SECRETARIO')
            AND (
              h.escola_id = public.get_user_escola_id()
              OR EXISTS (
                SELECT 1 FROM public.alunos a
                WHERE a.id = h.aluno_id
                  AND a.escola_id = public.get_user_escola_id()
              )
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.aluno_historico_anos h
      WHERE h.id = historico_ano_id
        AND (
          public.get_user_role() = 'ADMIN'
          OR (
            public.get_user_role() IN ('GESTOR', 'SECRETARIO')
            AND (
              h.escola_id = public.get_user_escola_id()
              OR EXISTS (
                SELECT 1 FROM public.alunos a
                WHERE a.id = h.aluno_id
                  AND a.escola_id = public.get_user_escola_id()
              )
            )
          )
        )
    )
  );

CREATE OR REPLACE FUNCTION public.get_historico_aluno()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_aluno_id uuid;
  v_resultado jsonb := '[]'::jsonb;
BEGIN
  SELECT a.id INTO v_aluno_id
  FROM public.alunos a
  WHERE public.aluno_e_o_proprio(a.id)
  LIMIT 1;

  IF v_aluno_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  WITH turmas_sistema AS (
    SELECT DISTINCT
      t.id AS turma_id,
      coalesce(nullif(trim(t.ano_letivo::text), ''), '—') AS ano_letivo,
      t.escola_id,
      coalesce(nullif(trim(e.nome), ''), 'Escola') AS escola_nome,
      coalesce(nullif(trim(t.ensino), ''), '—') AS ensino,
      coalesce(nullif(trim(t.nome), ''), '—') AS turma_nome,
      coalesce(
        nullif(trim(substring(t.nome from '^\s*([0-9]+[º°ª]?\s*(?:Ano|S[eé]rie)?)')), ''),
        nullif(trim(t.nome), ''),
        '—'
      ) AS fase
    FROM public.turmas t
    JOIN public.escolas e ON e.id = t.escola_id
    WHERE t.id IN (
      SELECT a.turma_id
      FROM public.alunos a
      WHERE a.id = v_aluno_id AND a.turma_id IS NOT NULL
      UNION
      SELECT av.turma_id
      FROM public.notas n
      JOIN public.avaliacoes av ON av.id = n.avaliacao_id
      WHERE n.aluno_id = v_aluno_id AND av.turma_id IS NOT NULL
      UNION
      SELECT f.turma_id
      FROM public.frequencias f
      WHERE f.aluno_id = v_aluno_id AND f.turma_id IS NOT NULL
    )
  ),
  notas_bim AS (
    SELECT
      av.turma_id,
      av.disciplina,
      left(coalesce(av.bimestre, ''), 1) AS bim_num,
      CASE
        WHEN left(coalesce(av.bimestre, ''), 1) IN ('1', '2') THEN 20
        ELSE 30
      END AS limite,
      sum(n.valor)::numeric AS soma
    FROM public.notas n
    JOIN public.avaliacoes av ON av.id = n.avaliacao_id
    WHERE n.aluno_id = v_aluno_id
      AND coalesce(nullif(trim(av.disciplina), ''), 'N/D') <> 'N/D'
    GROUP BY av.turma_id, av.disciplina, left(coalesce(av.bimestre, ''), 1)
  ),
  notas_finais AS (
    SELECT
      turma_id,
      disciplina,
      count(*) FILTER (WHERE soma IS NOT NULL) AS bimestres_com_nota,
      sum(least(soma, limite))::numeric AS nota_final
    FROM notas_bim
    WHERE bim_num IN ('1', '2', '3', '4')
    GROUP BY turma_id, disciplina
  ),
  freq_resumo AS (
    SELECT
      f.turma_id,
      f.disciplina,
      count(*)::integer AS carga,
      count(*) FILTER (
        WHERE f.status IN ('F', 'Ausente', 'FJ')
      )::integer AS faltas
    FROM public.frequencias f
    WHERE f.aluno_id = v_aluno_id
      AND coalesce(nullif(trim(f.disciplina), ''), 'N/D') <> 'N/D'
    GROUP BY f.turma_id, f.disciplina
  ),
  disciplinas_sistema AS (
    SELECT
      coalesce(nf.turma_id, fr.turma_id) AS turma_id,
      coalesce(nf.disciplina, fr.disciplina) AS disciplina,
      coalesce(fr.carga, 0) AS carga_horaria,
      coalesce(fr.faltas, 0) AS faltas,
      nf.nota_final,
      nf.bimestres_com_nota,
      CASE
        WHEN nf.bimestres_com_nota >= 4 AND nf.nota_final IS NOT NULL AND nf.nota_final >= 60 THEN 'Aprovado'
        WHEN nf.bimestres_com_nota >= 4 AND nf.nota_final IS NOT NULL AND nf.nota_final < 60 THEN 'Reprovado'
        WHEN nf.nota_final IS NULL AND coalesce(fr.carga, 0) = 0 THEN '—'
        ELSE 'Em andamento'
      END AS situacao
    FROM notas_finais nf
    FULL OUTER JOIN freq_resumo fr
      ON fr.turma_id = nf.turma_id
     AND fr.disciplina = nf.disciplina
  ),
  anos_sistema AS (
    SELECT
      ts.ano_letivo,
      ts.escola_id,
      ts.escola_nome,
      ts.ensino,
      ts.fase,
      ts.turma_nome,
      ts.turma_id,
      'SISTEMA'::text AS origem,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'disciplina', d.disciplina,
              'carga_horaria', d.carga_horaria,
              'faltas', d.faltas,
              'nota', d.nota_final,
              'situacao', d.situacao
            )
            ORDER BY d.disciplina
          )
          FROM disciplinas_sistema d
          WHERE d.turma_id = ts.turma_id
        ),
        '[]'::jsonb
      ) AS disciplinas
    FROM turmas_sistema ts
  ),
  anos_manuais AS (
    SELECT
      h.ano_letivo,
      h.escola_id,
      h.escola_nome,
      coalesce(h.ensino, '—') AS ensino,
      coalesce(h.fase, '—') AS fase,
      coalesce(h.turma_nome, '—') AS turma_nome,
      h.turma_id,
      h.origem,
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'disciplina', d.disciplina,
              'carga_horaria', d.carga_horaria,
              'faltas', d.faltas,
              'nota', d.nota,
              'situacao', coalesce(d.situacao, '—')
            )
            ORDER BY d.disciplina
          )
          FROM public.aluno_historico_disciplinas d
          WHERE d.historico_ano_id = h.id
        ),
        '[]'::jsonb
      ) AS disciplinas
    FROM public.aluno_historico_anos h
    WHERE h.aluno_id = v_aluno_id
      -- Manuais só entram se não houver o mesmo ano+escola já no sistema
      AND NOT EXISTS (
        SELECT 1
        FROM anos_sistema s
        WHERE s.ano_letivo = h.ano_letivo
          AND lower(trim(s.escola_nome)) = lower(trim(h.escola_nome))
      )
  ),
  uniao AS (
    SELECT * FROM anos_sistema
    UNION ALL
    SELECT * FROM anos_manuais
  )
  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'ano_letivo', u.ano_letivo,
        'escola_id', u.escola_id,
        'escola_nome', u.escola_nome,
        'ensino', u.ensino,
        'fase', u.fase,
        'turma_nome', u.turma_nome,
        'turma_id', u.turma_id,
        'origem', u.origem,
        'disciplinas', u.disciplinas
      )
      ORDER BY u.ano_letivo DESC, u.escola_nome, u.fase
    ),
    '[]'::jsonb
  )
  INTO v_resultado
  FROM uniao u;

  RETURN coalesce(v_resultado, '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.get_historico_aluno() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_historico_aluno() TO authenticated;
