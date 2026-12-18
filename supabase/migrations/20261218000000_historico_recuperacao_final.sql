-- Inclui a Recuperação Final no cálculo da nota final e deduplica AV vs RP/2CH no histórico do aluno.
CREATE OR REPLACE FUNCTION public.get_historico_de_aluno(p_aluno_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_aluno public.alunos%ROWTYPE;
  v_role text := coalesce(public.get_user_role(), '');
  v_resultado jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF p_aluno_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = p_aluno_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado' USING ERRCODE = 'P0002';
  END IF;

  IF NOT coalesce(
    public.aluno_e_o_proprio(p_aluno_id)
    OR v_role = 'ADMIN'
    OR (
      v_role IN ('GESTOR', 'SECRETARIO')
      AND v_aluno.escola_id IS NOT NULL
      AND v_aluno.escola_id = public.get_user_escola_id()
    ),
    false
  ) THEN
    RAISE EXCEPTION 'Sem permissão para consultar este histórico' USING ERRCODE = '42501';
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
      SELECT a.turma_id FROM public.alunos a WHERE a.id = p_aluno_id AND a.turma_id IS NOT NULL
      UNION
      SELECT av.turma_id
      FROM public.notas n
      JOIN public.avaliacoes av ON av.id = n.avaliacao_id
      WHERE n.aluno_id = p_aluno_id AND av.turma_id IS NOT NULL
      UNION
      SELECT f.turma_id FROM public.frequencias f WHERE f.aluno_id = p_aluno_id AND f.turma_id IS NOT NULL
    )
  ),
  notas_grupo AS (
    SELECT
      av.turma_id,
      av.disciplina,
      CASE
        WHEN upper(coalesce(av.bimestre, '')) LIKE '%RECUPERA%' THEN 'RECUP'
        ELSE left(coalesce(av.bimestre, ''), 1)
      END AS bim_key,
      coalesce(av.parent_id, av.id) AS grupo_id,
      max(n.valor)::numeric AS maior_nota
    FROM public.notas n
    JOIN public.avaliacoes av ON av.id = n.avaliacao_id
    WHERE n.aluno_id = p_aluno_id
      AND coalesce(nullif(trim(av.disciplina), ''), 'N/D') <> 'N/D'
    GROUP BY
      av.turma_id,
      av.disciplina,
      CASE
        WHEN upper(coalesce(av.bimestre, '')) LIKE '%RECUPERA%' THEN 'RECUP'
        ELSE left(coalesce(av.bimestre, ''), 1)
      END,
      coalesce(av.parent_id, av.id)
  ),
  notas_bim AS (
    SELECT
      turma_id,
      disciplina,
      bim_key,
      CASE
        WHEN bim_key IN ('1', '2') THEN least(sum(maior_nota), 20)
        WHEN bim_key IN ('3', '4') THEN least(sum(maior_nota), 30)
        ELSE sum(maior_nota)
      END::numeric AS soma
    FROM notas_grupo
    WHERE bim_key IN ('1', '2', '3', '4', 'RECUP')
    GROUP BY turma_id, disciplina, bim_key
  ),
  notas_finais AS (
    SELECT
      turma_id,
      disciplina,
      count(*) FILTER (WHERE bim_key IN ('1', '2', '3', '4') AND soma IS NOT NULL) AS bimestres_com_nota,
      sum(soma)::numeric AS nota_final
    FROM notas_bim
    GROUP BY turma_id, disciplina
  ),
  freq_resumo AS (
    SELECT
      f.turma_id,
      f.disciplina,
      count(*)::integer AS carga,
      count(*) FILTER (WHERE f.status IN ('F', 'Ausente', 'FJ'))::integer AS faltas
    FROM public.frequencias f
    WHERE f.aluno_id = p_aluno_id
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
        WHEN nf.bimestres_com_nota >= 4 AND nf.nota_final IS NOT NULL AND nf.nota_final >= 50 THEN 'Aprovado'
        WHEN nf.bimestres_com_nota >= 4 AND nf.nota_final IS NOT NULL AND nf.nota_final < 50 THEN 'Reprovado'
        WHEN nf.nota_final IS NULL AND coalesce(fr.carga, 0) = 0 THEN '—'
        ELSE 'Em andamento'
      END AS situacao
    FROM notas_finais nf
    FULL OUTER JOIN freq_resumo fr
      ON fr.turma_id = nf.turma_id AND fr.disciplina = nf.disciplina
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
      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'disciplina', d.disciplina,
            'carga_horaria', d.carga_horaria,
            'faltas', d.faltas,
            'nota', d.nota_final,
            'situacao', d.situacao
          ) ORDER BY d.disciplina
        )
        FROM disciplinas_sistema d WHERE d.turma_id = ts.turma_id
      ), '[]'::jsonb) AS disciplinas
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
      COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'disciplina', d.disciplina,
            'carga_horaria', d.carga_horaria,
            'faltas', d.faltas,
            'nota', d.nota,
            'situacao', coalesce(d.situacao, '—')
          ) ORDER BY d.disciplina
        )
        FROM public.aluno_historico_disciplinas d WHERE d.historico_ano_id = h.id
      ), '[]'::jsonb) AS disciplinas
    FROM public.aluno_historico_anos h
    WHERE h.aluno_id = p_aluno_id
      AND NOT EXISTS (
        SELECT 1 FROM anos_sistema s
        WHERE s.ano_letivo = h.ano_letivo
          AND lower(trim(s.escola_nome)) = lower(trim(h.escola_nome))
      )
  ),
  uniao AS (
    SELECT * FROM anos_sistema
    UNION ALL
    SELECT * FROM anos_manuais
  )
  SELECT coalesce(jsonb_agg(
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
  ), '[]'::jsonb)
  INTO v_resultado
  FROM uniao u;

  RETURN coalesce(v_resultado, '[]'::jsonb);
END;
$function$;
