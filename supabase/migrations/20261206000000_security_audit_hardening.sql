-- Endurecimento de segurança pós-auditoria (2026-12-06):
-- 1. Corrige bypass por lógica de 3 valores (NULL) em RPCs SECURITY DEFINER
-- 2. Corrige bypass cross-tenant (OR -> AND) nas políticas de escrita de histórico escolar
-- 3. Restringe upsert_curriculo_unidade_com_objetos exclusivamente a ADMIN e reaplica REVOKE
-- 4. Exige cargo = 'PROFESSOR' em professor_tem_acesso_a_turma / professor_e_o_proprio e fechamentos_bimestres
-- 5. Aplica REVOKE/GRANT explícito em aluno_historico_anos e aluno_historico_disciplinas
-- 6. Restaura advisory locks e limite global em check_lgpd_rate_limit() e remove trigger duplicado
-- 7. Corrige avaliação NULL-safe em serie_da_turma() e valida casts numéricos em salvar_historico_ano_manual()

-- -------------------------------------------------------------
-- 1. public.admin_excluir_professor — fail-closed contra cargo NULL
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_excluir_professor(p_professor_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usuario uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;
  IF public.get_user_role() IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Apenas administradores podem excluir professores permanentemente' USING ERRCODE = '42501';
  END IF;

  SELECT usuario_id INTO v_usuario
  FROM public.professores
  WHERE id = p_professor_id;

  DELETE FROM public.professor_horarios WHERE professor_id = p_professor_id;
  DELETE FROM public.professor_alocacoes WHERE professor_id = p_professor_id;
  DELETE FROM public.professores WHERE id = p_professor_id;

  IF v_usuario IS NULL THEN
    RETURN;
  END IF;

  UPDATE auth.users
  SET banned_until = 'infinity'
  WHERE id = v_usuario;

  BEGIN
    DELETE FROM public.usuarios WHERE id = v_usuario;
    DELETE FROM auth.users WHERE id = v_usuario;
  EXCEPTION
    WHEN foreign_key_violation THEN
      UPDATE public.usuarios
      SET cargo = 'REVOGADO', escola_id = NULL
      WHERE id = v_usuario;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_excluir_professor(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_excluir_professor(uuid) TO authenticated;

-- -------------------------------------------------------------
-- 2. RPCs de gestão de histórico escolar — fail-closed contra role NULL e casts validados
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_historico_de_aluno(p_aluno_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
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
  v_role text := coalesce(public.get_user_role(), '');
  v_id uuid;
  v_item jsonb;
  v_carga_txt text;
  v_faltas_txt text;
  v_nota_txt text;
  v_carga numeric;
  v_faltas integer;
  v_nota numeric;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('ADMIN', 'GESTOR', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Sem permissão para cadastrar histórico' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = p_aluno_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF v_role IN ('GESTOR', 'SECRETARIO')
     AND (v_aluno.escola_id IS NULL OR v_aluno.escola_id IS DISTINCT FROM public.get_user_escola_id()) THEN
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

      v_carga_txt := nullif(trim(coalesce(v_item->>'carga_horaria', '')), '');
      IF v_carga_txt IS NULL THEN
        v_carga := 0;
      ELSIF v_carga_txt ~ '^\d+(\.\d+)?$' THEN
        v_carga := v_carga_txt::numeric;
      ELSE
        RAISE EXCEPTION 'Carga horária inválida para a disciplina %', trim(v_item->>'disciplina') USING ERRCODE = '22023';
      END IF;

      v_faltas_txt := nullif(trim(coalesce(v_item->>'faltas', '')), '');
      IF v_faltas_txt IS NULL THEN
        v_faltas := 0;
      ELSIF v_faltas_txt ~ '^\d+$' THEN
        v_faltas := v_faltas_txt::integer;
      ELSE
        RAISE EXCEPTION 'Quantidade de faltas inválida para a disciplina %', trim(v_item->>'disciplina') USING ERRCODE = '22023';
      END IF;

      v_nota_txt := nullif(trim(coalesce(v_item->>'nota', '')), '');
      IF v_nota_txt IS NULL THEN
        v_nota := NULL;
      ELSIF v_nota_txt ~ '^\d+(\.\d+)?$' THEN
        v_nota := v_nota_txt::numeric;
      ELSE
        RAISE EXCEPTION 'Nota inválida para a disciplina %', trim(v_item->>'disciplina') USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.aluno_historico_disciplinas (
        historico_ano_id, disciplina, carga_horaria, faltas, nota, situacao
      ) VALUES (
        v_id,
        trim(v_item->>'disciplina'),
        v_carga,
        v_faltas,
        v_nota,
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
  v_role text := coalesce(public.get_user_role(), '');
  v_anos jsonb;
  v_ano jsonb;
  v_id uuid;
  v_disc jsonb;
  v_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('ADMIN', 'GESTOR', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Sem permissão para arquivar histórico' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = p_aluno_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF v_role IN ('GESTOR', 'SECRETARIO')
     AND (v_aluno.escola_id IS NULL OR v_aluno.escola_id IS DISTINCT FROM public.get_user_escola_id()) THEN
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
REVOKE ALL ON FUNCTION public.salvar_historico_ano_manual(uuid, text, text, text, text, text, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.arquivar_historico_sistema_aluno(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_historico_de_aluno(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.salvar_historico_ano_manual(uuid, text, text, text, text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.arquivar_historico_sistema_aluno(uuid, text) TO authenticated;

-- -------------------------------------------------------------
-- 3. Políticas RLS e grants explícitos em aluno_historico_anos e aluno_historico_disciplinas
-- -------------------------------------------------------------
REVOKE ALL ON TABLE public.aluno_historico_anos, public.aluno_historico_disciplinas FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.aluno_historico_anos, public.aluno_historico_disciplinas TO authenticated, service_role;

DROP POLICY IF EXISTS "aluno_historico_anos_write" ON public.aluno_historico_anos;
CREATE POLICY "aluno_historico_anos_write" ON public.aluno_historico_anos
  FOR ALL TO authenticated
  USING (
    public.get_user_role() = 'ADMIN'
    OR (
      public.get_user_role() IN ('GESTOR', 'SECRETARIO')
      AND (aluno_historico_anos.escola_id IS NULL OR aluno_historico_anos.escola_id = public.get_user_escola_id())
      AND EXISTS (
        SELECT 1 FROM public.alunos a
        WHERE a.id = aluno_historico_anos.aluno_id
          AND a.escola_id = public.get_user_escola_id()
      )
    )
  )
  WITH CHECK (
    public.get_user_role() = 'ADMIN'
    OR (
      public.get_user_role() IN ('GESTOR', 'SECRETARIO')
      AND (aluno_historico_anos.escola_id IS NULL OR aluno_historico_anos.escola_id = public.get_user_escola_id())
      AND EXISTS (
        SELECT 1 FROM public.alunos a
        WHERE a.id = aluno_historico_anos.aluno_id
          AND a.escola_id = public.get_user_escola_id()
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
            AND (h.escola_id IS NULL OR h.escola_id = public.get_user_escola_id())
            AND EXISTS (
              SELECT 1 FROM public.alunos a
              WHERE a.id = h.aluno_id
                AND a.escola_id = public.get_user_escola_id()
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
            AND (h.escola_id IS NULL OR h.escola_id = public.get_user_escola_id())
            AND EXISTS (
              SELECT 1 FROM public.alunos a
              WHERE a.id = h.aluno_id
                AND a.escola_id = public.get_user_escola_id()
            )
          )
        )
    )
  );

-- -------------------------------------------------------------
-- 4. upsert_curriculo_unidade_com_objetos — ADMIN-only e REVOKE explícito
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_curriculo_unidade_com_objetos(
  p_modalidade text,
  p_ano text,
  p_disciplina text,
  p_bimestre text,
  p_nome text,
  p_objetos text[],
  p_substituir boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := public.get_user_role();
  v_unidade_id uuid;
  v_desc text;
  v_old_ids uuid[];
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF coalesce(v_role, '') IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Permissão negada: apenas administradores podem gerenciar o currículo' USING ERRCODE = '42501';
  END IF;

  IF p_substituir THEN
    SELECT array_agg(id) INTO v_old_ids
    FROM public.curriculo_unidades
    WHERE modalidade = p_modalidade
      AND ano = p_ano
      AND disciplina = p_disciplina
      AND bimestre = p_bimestre;

    IF v_old_ids IS NOT NULL AND array_length(v_old_ids, 1) > 0 THEN
      DELETE FROM public.curriculo_habilidades WHERE unidade_id = ANY(v_old_ids);
      DELETE FROM public.curriculo_objetos WHERE unidade_id = ANY(v_old_ids);
      DELETE FROM public.curriculo_unidades WHERE id = ANY(v_old_ids);
    END IF;
  END IF;

  INSERT INTO public.curriculo_unidades (modalidade, ano, disciplina, bimestre, nome)
  VALUES (p_modalidade, p_ano, p_disciplina, p_bimestre, coalesce(nullif(trim(p_nome), ''), 'Conteúdo Ministrado'))
  RETURNING id INTO v_unidade_id;

  IF p_objetos IS NOT NULL THEN
    FOREACH v_desc IN ARRAY p_objetos
    LOOP
      IF trim(v_desc) <> '' THEN
        INSERT INTO public.curriculo_objetos (unidade_id, descricao)
        VALUES (v_unidade_id, trim(v_desc));
      END IF;
    END LOOP;
  END IF;

  RETURN v_unidade_id;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_curriculo_unidade_com_objetos(text, text, text, text, text, text[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_curriculo_unidade_com_objetos(text, text, text, text, text, text[], boolean) TO authenticated;

-- -------------------------------------------------------------
-- 5. Revogação completa de professores em helpers e fechamentos_bimestres
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.professor_tem_acesso_a_turma(p_turma_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.get_user_role() = 'PROFESSOR'
    AND EXISTS (
      SELECT 1
      FROM public.professor_horarios ph
      JOIN public.professores p ON ph.professor_id = p.id
      WHERE ph.turma_id = p_turma_id
        AND (
          (p.usuario_id IS NOT NULL AND p.usuario_id = auth.uid())
          OR (
            p.usuario_id IS NULL
            AND coalesce(auth.jwt() ->> 'email', '') <> ''
            AND lower(p.email) = lower(auth.jwt() ->> 'email')
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.professor_tem_acesso_a_turma(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.professor_tem_acesso_a_turma(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.professor_e_o_proprio(p_professor_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.get_user_role() = 'PROFESSOR'
    AND EXISTS (
      SELECT 1
      FROM public.professores p
      WHERE p.id = p_professor_id
        AND (
          (p.usuario_id IS NOT NULL AND p.usuario_id = auth.uid())
          OR (
            p.usuario_id IS NULL
            AND coalesce(auth.jwt() ->> 'email', '') <> ''
            AND lower(p.email) = lower(auth.jwt() ->> 'email')
          )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.professor_e_o_proprio(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.professor_e_o_proprio(uuid) TO authenticated;

DROP POLICY IF EXISTS "staff_ou_professor_insert_fechamentos" ON public.fechamentos_bimestres;
CREATE POLICY "staff_ou_professor_insert_fechamentos" ON public.fechamentos_bimestres
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (public.is_admin_or_staff() AND EXISTS (
      SELECT 1 FROM public.turmas t WHERE t.id = fechamentos_bimestres.turma_id AND t.escola_id = public.get_user_escola_id()
    ))
    OR public.professor_tem_acesso_a_turma_disciplina(fechamentos_bimestres.turma_id, fechamentos_bimestres.disciplina)
  );

DROP POLICY IF EXISTS "staff_ou_professor_update_fechamentos" ON public.fechamentos_bimestres;
CREATE POLICY "staff_ou_professor_update_fechamentos" ON public.fechamentos_bimestres
  FOR UPDATE
  TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (public.is_admin_or_staff() AND EXISTS (
      SELECT 1 FROM public.turmas t WHERE t.id = fechamentos_bimestres.turma_id AND t.escola_id = public.get_user_escola_id()
    ))
    OR public.professor_tem_acesso_a_turma_disciplina(fechamentos_bimestres.turma_id, fechamentos_bimestres.disciplina)
  )
  WITH CHECK (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (public.is_admin_or_staff() AND EXISTS (
      SELECT 1 FROM public.turmas t WHERE t.id = fechamentos_bimestres.turma_id AND t.escola_id = public.get_user_escola_id()
    ))
    OR public.professor_tem_acesso_a_turma_disciplina(fechamentos_bimestres.turma_id, fechamentos_bimestres.disciplina)
  );

CREATE OR REPLACE FUNCTION public.check_fechamento_transition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(public.get_user_role(), '');
  v_turma uuid;
BEGIN
  IF v_role NOT IN ('ADMIN', 'GESTOR', 'SECRETARIO', 'PROFESSOR') THEN
    RAISE EXCEPTION 'Sem permissão para alterar fechamentos' USING ERRCODE = '42501';
  END IF;

  v_turma := CASE WHEN TG_OP = 'DELETE' THEN OLD.turma_id ELSE NEW.turma_id END;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_turma::text, 0));

  IF TG_OP = 'UPDATE' AND OLD.turma_id <> NEW.turma_id THEN
    RAISE EXCEPTION 'Não é permitido mover um fechamento para outra turma';
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.status NOT IN ('ABERTO', 'FECHADO') THEN
    RAISE EXCEPTION 'Status de fechamento inválido';
  END IF;
  IF (TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND
      (OLD.status = 'FECHADO' AND (NEW.status <> OLD.status OR NEW.bimestre <> OLD.bimestre OR NEW.disciplina <> OLD.disciplina))))
     AND NOT (v_role = 'ADMIN' OR
       (v_role IN ('GESTOR', 'SECRETARIO') AND EXISTS
         (SELECT 1 FROM public.turmas WHERE id = v_turma AND escola_id = public.get_user_escola_id()))) THEN
    RAISE EXCEPTION 'Somente a administração da escola pode reabrir um período' USING ERRCODE = '42501';
  END IF;
  IF TG_OP <> 'DELETE' AND v_role = 'PROFESSOR' AND
     NOT public.professor_tem_acesso_a_turma_disciplina(NEW.turma_id, NEW.disciplina) THEN
    RAISE EXCEPTION 'Sem permissão para fechar esta disciplina' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

-- -------------------------------------------------------------
-- 6. LGPD Rate-Limit — restaurar advisory locks, cap global e eliminar trigger duplicado
-- -------------------------------------------------------------
DROP TRIGGER IF EXISTS lgpd_rate_limit_trigger ON public.lgpd_requests;

CREATE OR REPLACE FUNCTION public.check_lgpd_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  recent_email integer;
  recent_ip integer;
  global_count integer;
  window_start timestamptz := now() - interval '15 minutes';
  v_email text;
  v_ip_hash text;
BEGIN
  v_email := lower(trim(NEW.email));
  v_ip_hash := nullif(trim(coalesce(NEW.ip_hash, '')), '');

  PERFORM pg_advisory_xact_lock(hashtextextended('lgpd_rate_limit:global', 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('lgpd_rate_limit:' || v_email, 0));
  IF v_ip_hash IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('lgpd_rate_limit:ip:' || v_ip_hash, 0));
  END IF;

  SELECT count(*) INTO global_count
  FROM public.lgpd_requests
  WHERE created_at >= now() - interval '1 hour';

  IF global_count >= 30 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Muitas solicitações LGPD nesta hora. Aguarde e tente novamente.'
      USING ERRCODE = 'P0001';
  END IF;

  SELECT count(*) INTO recent_email
  FROM public.lgpd_requests
  WHERE email = v_email
    AND created_at >= window_start;

  IF recent_email >= 5 THEN
    RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Muitas solicitações deste e-mail. Aguarde 15 minutos.'
      USING ERRCODE = 'P0001';
  END IF;

  IF v_ip_hash IS NOT NULL THEN
    SELECT count(*) INTO recent_ip
    FROM public.lgpd_requests
    WHERE ip_hash = v_ip_hash
      AND created_at >= window_start;

    IF recent_ip >= 5 THEN
      RAISE EXCEPTION 'RATE_LIMIT_EXCEEDED: Muitas solicitações desta origem. Aguarde 15 minutos.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  NEW.email := v_email;
  NEW.ip_hash := v_ip_hash;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.check_lgpd_rate_limit() FROM PUBLIC, anon, authenticated;

-- -------------------------------------------------------------
-- 7. serie_da_turma — avaliação NULL-safe
-- -------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.serie_da_turma(p_turma_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN NULL
    WHEN NOT coalesce(
      public.p_escola_permitida(t.escola_id)
      OR public.professor_tem_acesso_a_turma(t.id)
      OR public.aluno_tem_acesso_a_turma(t.id),
      false
    ) THEN NULL
    ELSE substring(t.nome FROM '^\s*([0-9]+[º°ª]?)')
  END
  FROM public.turmas t
  WHERE t.id = p_turma_id;
$$;

REVOKE ALL ON FUNCTION public.serie_da_turma(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.serie_da_turma(uuid) TO authenticated;
