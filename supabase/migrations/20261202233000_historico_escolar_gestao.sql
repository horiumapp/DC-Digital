-- Gestão do histórico: consulta por aluno (staff), cadastro manual e arquivamento do ano do sistema.

CREATE OR REPLACE FUNCTION public.get_historico_de_aluno(p_aluno_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_aluno public.alunos%ROWTYPE;
  v_role text := public.get_user_role();
  v_resultado jsonb := '[]'::jsonb;
BEGIN
  IF p_aluno_id IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = p_aluno_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado' USING ERRCODE = 'P0002';
  END IF;

  IF NOT (
    public.aluno_e_o_proprio(p_aluno_id)
    OR v_role = 'ADMIN'
    OR (
      v_role IN ('GESTOR', 'SECRETARIO')
      AND v_aluno.escola_id IS NOT NULL
      AND v_aluno.escola_id = public.get_user_escola_id()
    )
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
  notas_bim AS (
    SELECT
      av.turma_id,
      av.disciplina,
      left(coalesce(av.bimestre, ''), 1) AS bim_num,
      CASE WHEN left(coalesce(av.bimestre, ''), 1) IN ('1', '2') THEN 20 ELSE 30 END AS limite,
      sum(n.valor)::numeric AS soma
    FROM public.notas n
    JOIN public.avaliacoes av ON av.id = n.avaliacao_id
    WHERE n.aluno_id = p_aluno_id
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
        WHEN nf.bimestres_com_nota >= 4 AND nf.nota_final IS NOT NULL AND nf.nota_final >= 60 THEN 'Aprovado'
        WHEN nf.bimestres_com_nota >= 4 AND nf.nota_final IS NOT NULL AND nf.nota_final < 60 THEN 'Reprovado'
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
$$;

CREATE OR REPLACE FUNCTION public.get_historico_aluno()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.get_historico_de_aluno(
    (SELECT a.id FROM public.alunos a WHERE public.aluno_e_o_proprio(a.id) LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION public.salvar_historico_ano_manual(
  p_aluno_id uuid,
  p_ano_letivo text,
  p_escola_nome text,
  p_ensino text DEFAULT NULL,
  p_fase text DEFAULT NULL,
  p_turma_nome text DEFAULT NULL,
  p_situacao text DEFAULT NULL,
  p_disciplinas jsonb DEFAULT '[]'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_aluno public.alunos%ROWTYPE;
  v_role text := public.get_user_role();
  v_id uuid;
  v_item jsonb;
BEGIN
  IF v_role NOT IN ('ADMIN', 'GESTOR', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Sem permissão para cadastrar histórico' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = p_aluno_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF v_role IN ('GESTOR', 'SECRETARIO')
     AND (v_aluno.escola_id IS NULL OR v_aluno.escola_id <> public.get_user_escola_id()) THEN
    RAISE EXCEPTION 'Só é permitido cadastrar histórico de alunos da própria escola' USING ERRCODE = '42501';
  END IF;

  IF nullif(trim(p_ano_letivo), '') IS NULL OR nullif(trim(p_escola_nome), '') IS NULL THEN
    RAISE EXCEPTION 'Ano letivo e escola são obrigatórios';
  END IF;

  SELECT h.id INTO v_id
  FROM public.aluno_historico_anos h
  WHERE h.aluno_id = p_aluno_id
    AND h.ano_letivo = trim(p_ano_letivo)
    AND lower(trim(h.escola_nome)) = lower(trim(p_escola_nome))
    AND lower(trim(coalesce(h.fase, ''))) = lower(trim(coalesce(p_fase, '')))
  LIMIT 1;

  IF v_id IS NULL THEN
    INSERT INTO public.aluno_historico_anos (
      aluno_id, ano_letivo, escola_id, escola_nome, ensino, fase, turma_nome, situacao, origem, atualizado_em
    ) VALUES (
      p_aluno_id,
      trim(p_ano_letivo),
      v_aluno.escola_id,
      trim(p_escola_nome),
      nullif(trim(coalesce(p_ensino, '')), ''),
      nullif(trim(coalesce(p_fase, '')), ''),
      nullif(trim(coalesce(p_turma_nome, '')), ''),
      nullif(trim(coalesce(p_situacao, '')), ''),
      'MANUAL',
      timezone('utc', now())
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.aluno_historico_anos
    SET
      ensino = nullif(trim(coalesce(p_ensino, '')), ''),
      turma_nome = nullif(trim(coalesce(p_turma_nome, '')), ''),
      situacao = nullif(trim(coalesce(p_situacao, '')), ''),
      origem = 'MANUAL',
      atualizado_em = timezone('utc', now())
    WHERE id = v_id;
  END IF;

  DELETE FROM public.aluno_historico_disciplinas WHERE historico_ano_id = v_id;

  IF p_disciplinas IS NOT NULL AND jsonb_typeof(p_disciplinas) = 'array' THEN
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_disciplinas)
    LOOP
      IF nullif(trim(coalesce(v_item->>'disciplina', '')), '') IS NULL THEN
        CONTINUE;
      END IF;
      INSERT INTO public.aluno_historico_disciplinas (
        historico_ano_id, disciplina, carga_horaria, faltas, nota, situacao
      ) VALUES (
        v_id,
        trim(v_item->>'disciplina'),
        coalesce((v_item->>'carga_horaria')::numeric, 0),
        coalesce((v_item->>'faltas')::integer, 0),
        NULLIF(v_item->>'nota', '')::numeric,
        nullif(trim(coalesce(v_item->>'situacao', '')), '')
      );
    END LOOP;
  END IF;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.arquivar_historico_sistema_aluno(p_aluno_id uuid, p_ano_letivo text DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_aluno public.alunos%ROWTYPE;
  v_role text := public.get_user_role();
  v_anos jsonb;
  v_ano jsonb;
  v_id uuid;
  v_disc jsonb;
  v_count integer := 0;
BEGIN
  IF v_role NOT IN ('ADMIN', 'GESTOR', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Sem permissão para arquivar histórico' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = p_aluno_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF v_role IN ('GESTOR', 'SECRETARIO')
     AND (v_aluno.escola_id IS NULL OR v_aluno.escola_id <> public.get_user_escola_id()) THEN
    RAISE EXCEPTION 'Só é permitido arquivar histórico de alunos da própria escola' USING ERRCODE = '42501';
  END IF;

  v_anos := public.get_historico_de_aluno(p_aluno_id);

  FOR v_ano IN SELECT value FROM jsonb_array_elements(v_anos)
  LOOP
    IF (v_ano->>'origem') <> 'SISTEMA' THEN
      CONTINUE;
    END IF;
    IF p_ano_letivo IS NOT NULL AND nullif(trim(p_ano_letivo), '') IS NOT NULL
       AND (v_ano->>'ano_letivo') IS DISTINCT FROM trim(p_ano_letivo) THEN
      CONTINUE;
    END IF;

    SELECT h.id INTO v_id
    FROM public.aluno_historico_anos h
    WHERE h.aluno_id = p_aluno_id
      AND h.ano_letivo = v_ano->>'ano_letivo'
      AND lower(trim(h.escola_nome)) = lower(trim(v_ano->>'escola_nome'))
      AND lower(trim(coalesce(h.fase, ''))) = lower(trim(coalesce(v_ano->>'fase', '')))
    LIMIT 1;

    IF v_id IS NULL THEN
      INSERT INTO public.aluno_historico_anos (
        aluno_id, ano_letivo, escola_id, escola_nome, ensino, fase, turma_nome, turma_id, situacao, origem, atualizado_em
      ) VALUES (
        p_aluno_id,
        v_ano->>'ano_letivo',
        NULLIF(v_ano->>'escola_id', '')::uuid,
        v_ano->>'escola_nome',
        v_ano->>'ensino',
        v_ano->>'fase',
        v_ano->>'turma_nome',
        NULLIF(v_ano->>'turma_id', '')::uuid,
        'Arquivado',
        'SISTEMA',
        timezone('utc', now())
      )
      RETURNING id INTO v_id;
    END IF;

    IF v_id IS NULL THEN
      CONTINUE;
    END IF;

    DELETE FROM public.aluno_historico_disciplinas WHERE historico_ano_id = v_id;

    FOR v_disc IN SELECT value FROM jsonb_array_elements(coalesce(v_ano->'disciplinas', '[]'::jsonb))
    LOOP
      INSERT INTO public.aluno_historico_disciplinas (
        historico_ano_id, disciplina, carga_horaria, faltas, nota, situacao
      ) VALUES (
        v_id,
        v_disc->>'disciplina',
        coalesce((v_disc->>'carga_horaria')::numeric, 0),
        coalesce((v_disc->>'faltas')::integer, 0),
        NULLIF(v_disc->>'nota', '')::numeric,
        v_disc->>'situacao'
      );
    END LOOP;

    UPDATE public.aluno_historico_anos
    SET origem = 'SISTEMA', situacao = 'Arquivado', atualizado_em = timezone('utc', now())
    WHERE id = v_id;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.get_historico_de_aluno(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_historico_aluno() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.salvar_historico_ano_manual(uuid, text, text, text, text, text, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.arquivar_historico_sistema_aluno(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_historico_de_aluno(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_historico_aluno() TO authenticated;
GRANT EXECUTE ON FUNCTION public.salvar_historico_ano_manual(uuid, text, text, text, text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.arquivar_historico_sistema_aluno(uuid, text) TO authenticated;
