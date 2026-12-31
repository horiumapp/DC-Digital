-- Corrige 403 (42501) em executar_virada_ano_letivo:
-- A RPC precisa rodar como SECURITY DEFINER para ler alunos.cpf (LGPD) e gravar em audit_log,
-- mantendo verificação explícita de role (ADMIN / GESTOR_SEMEC) e isolamento multi-rede via p_escola_permitida().

CREATE OR REPLACE FUNCTION public.executar_virada_ano_letivo(
  p_ano_origem text,
  p_ano_destino text,
  p_escola_id uuid DEFAULT NULL,
  p_mapeamento_turmas jsonb DEFAULT '[]'::jsonb,
  p_decisoes_alunos jsonb DEFAULT '[]'::jsonb,
  p_ignorar_pendencias boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(public.get_user_role(), '');
  v_pendencias jsonb := '[]'::jsonb;
  v_turma record;
  v_map_item jsonb;
  v_nome_destino text;
  v_turno_destino text;
  v_pular boolean;
  v_nova_turma_id uuid;
  v_turmas_criadas int := 0;
  v_turmas_ignoradas int := 0;
  v_turma_id_map jsonb := '{}'::jsonb;
  v_decisao jsonb;
  v_aluno record;
  v_decisao_str text;
  v_dest_turma_id uuid;
  v_promovidos int := 0;
  v_retidos int := 0;
  v_concluintes int := 0;
  v_transferidos int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária.' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('ADMIN', 'GESTOR_SEMEC') THEN
    RAISE EXCEPTION 'Acesso negado: apenas ADMIN ou GESTOR_SEMEC podem executar a virada de ano.' USING ERRCODE = '42501';
  END IF;

  IF p_ano_origem !~ '^\d{4}$' OR p_ano_destino !~ '^\d{4}$' OR p_ano_origem = p_ano_destino THEN
    RAISE EXCEPTION 'Anos de origem e destino inválidos.' USING ERRCODE = '22023';
  END IF;

  IF p_escola_id IS NOT NULL AND NOT public.p_escola_permitida(p_escola_id) THEN
    RAISE EXCEPTION 'Acesso negado: escola fora da sua rede autorizada.' USING ERRCODE = '42501';
  END IF;

  -- 1. Verificar fechamentos em aberto no ano origem (respeitando isolamento de rede)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'turma_id', t.id,
        'turma_nome', t.nome,
        'escola_id', t.escola_id,
        'disciplina', fb.disciplina,
        'bimestre', fb.bimestre,
        'status', fb.status
      )
    ),
    '[]'::jsonb
  )
  INTO v_pendencias
  FROM public.fechamentos_bimestres fb
  JOIN public.turmas t ON t.id = fb.turma_id
  WHERE t.ano_letivo::text = p_ano_origem
    AND public.p_escola_permitida(t.escola_id)
    AND (p_escola_id IS NULL OR t.escola_id = p_escola_id)
    AND upper(coalesce(fb.status, '')) <> 'FECHADO';

  IF NOT p_ignorar_pendencias AND jsonb_array_length(v_pendencias) > 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'bloqueado_por_pendencias', true,
      'pendencias', v_pendencias
    );
  END IF;

  -- 2. Criar turmas no ano destino (idempotente por escola_id + nome + turno + ano_letivo)
  FOR v_turma IN
    SELECT * FROM public.turmas t
    WHERE t.ano_letivo::text = p_ano_origem
      AND public.p_escola_permitida(t.escola_id)
      AND (p_escola_id IS NULL OR t.escola_id = p_escola_id)
    ORDER BY t.nome
  LOOP
    v_nome_destino := v_turma.nome;
    v_turno_destino := v_turma.turno;
    v_pular := false;

    IF jsonb_typeof(p_mapeamento_turmas) = 'array' THEN
      SELECT elem INTO v_map_item
      FROM jsonb_array_elements(p_mapeamento_turmas) elem
      WHERE elem->>'turma_origem_id' = v_turma.id::text
      LIMIT 1;

      IF v_map_item IS NOT NULL THEN
        v_pular := COALESCE((v_map_item->>'pular')::boolean, false);
        IF NULLIF(TRIM(v_map_item->>'nome_destino'), '') IS NOT NULL THEN
          v_nome_destino := TRIM(v_map_item->>'nome_destino');
        END IF;
        IF NULLIF(TRIM(v_map_item->>'turno_destino'), '') IS NOT NULL THEN
          v_turno_destino := TRIM(v_map_item->>'turno_destino');
        END IF;
      END IF;
    END IF;

    IF v_pular THEN
      v_turmas_ignoradas := v_turmas_ignoradas + 1;
      CONTINUE;
    END IF;

    SELECT id INTO v_nova_turma_id
    FROM public.turmas
    WHERE escola_id = v_turma.escola_id
      AND nome = v_nome_destino
      AND turno = v_turno_destino
      AND ano_letivo::text = p_ano_destino
    LIMIT 1;

    IF v_nova_turma_id IS NOT NULL THEN
      v_turmas_ignoradas := v_turmas_ignoradas + 1;
    ELSE
      INSERT INTO public.turmas (
        escola_id, nome, turno, ano_letivo, ensino,
        etapa_id, modalidade_id, regra_avaliacao_id, regime_multisseriado,
        fase_id, organizacao_turma, oferta_escola_id
      )
      VALUES (
        v_turma.escola_id, v_nome_destino, v_turno_destino, p_ano_destino, v_turma.ensino,
        v_turma.etapa_id, v_turma.modalidade_id, v_turma.regra_avaliacao_id,
        COALESCE(v_turma.regime_multisseriado, false),
        v_turma.fase_id, v_turma.organizacao_turma, v_turma.oferta_escola_id
      )
      RETURNING id INTO v_nova_turma_id;

      v_turmas_criadas := v_turmas_criadas + 1;
    END IF;

    v_turma_id_map := v_turma_id_map || jsonb_build_object(v_turma.id::text, v_nova_turma_id::text);
  END LOOP;

  -- 3. Registrar decisões dos alunos e enturmar no ano destino preservando o histórico original
  IF jsonb_typeof(p_decisoes_alunos) = 'array' THEN
    FOR v_decisao IN SELECT * FROM jsonb_array_elements(p_decisoes_alunos)
    LOOP
      SELECT * INTO v_aluno
      FROM public.alunos
      WHERE id = (v_decisao->>'aluno_id')::uuid
        AND public.p_escola_permitida(escola_id);

      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      v_decisao_str := upper(coalesce(v_decisao->>'decisao', 'PROMOVIDO'));
      v_dest_turma_id := NULL;
      IF NULLIF(TRIM(v_decisao->>'turma_destino_id'), '') IS NOT NULL THEN
        v_dest_turma_id := (v_decisao->>'turma_destino_id')::uuid;
      ELSIF v_decisao_str IN ('PROMOVIDO', 'RETIDO') THEN
        v_dest_turma_id := NULLIF(v_turma_id_map->>v_aluno.turma_id::text, '')::uuid;
      END IF;

      INSERT INTO public.virada_mapeamentos (
        ano_origem, ano_destino, escola_id, turma_origem_id, turma_destino_id,
        aluno_id, decisao, executado_por
      )
      VALUES (
        p_ano_origem, p_ano_destino, v_aluno.escola_id, v_aluno.turma_id, v_dest_turma_id,
        v_aluno.id, v_decisao_str, auth.uid()
      )
      ON CONFLICT (ano_origem, ano_destino, aluno_id) DO UPDATE SET
        turma_destino_id = EXCLUDED.turma_destino_id,
        decisao = EXCLUDED.decisao,
        executado_por = EXCLUDED.executado_por;

      IF v_decisao_str IN ('PROMOVIDO', 'RETIDO') AND v_dest_turma_id IS NOT NULL THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.alunos a2
          WHERE a2.turma_id = v_dest_turma_id
            AND a2.nome = v_aluno.nome
            AND coalesce(a2.matricula, '') = coalesce(v_aluno.matricula, '')
        ) THEN
          INSERT INTO public.alunos (
            escola_id, turma_id, nome, data_nascimento, cpf, sexo,
            nome_responsavel, telefone, endereco, status, matricula,
            usuario_id, serie_ano, serie_ano_id, aee_ativo,
            raca_cor, possui_pcd, tipos_pcd, pcd_observacao
          )
          VALUES (
            v_aluno.escola_id, v_dest_turma_id, v_aluno.nome, v_aluno.data_nascimento,
            v_aluno.cpf, v_aluno.sexo, v_aluno.nome_responsavel, v_aluno.telefone,
            v_aluno.endereco, 'Ativo', v_aluno.matricula,
            v_aluno.usuario_id, v_aluno.serie_ano, v_aluno.serie_ano_id,
            COALESCE(v_aluno.aee_ativo, false),
            v_aluno.raca_cor, COALESCE(v_aluno.possui_pcd, false),
            v_aluno.tipos_pcd, v_aluno.pcd_observacao
          );
        END IF;
      END IF;

      IF v_decisao_str = 'PROMOVIDO' THEN v_promovidos := v_promovidos + 1;
      ELSIF v_decisao_str = 'RETIDO' THEN v_retidos := v_retidos + 1;
      ELSIF v_decisao_str IN ('CONCLUINTE', 'EGRESSO') THEN v_concluintes := v_concluintes + 1;
      ELSIF v_decisao_str = 'TRANSFERIDO' THEN v_transferidos := v_transferidos + 1;
      END IF;
    END LOOP;
  END IF;

  -- 4. Encerrar ano origem (somente leitura) e garantir ano destino aberto
  INSERT INTO public.anos_letivos (ano, status, encerrado_em, encerrado_por)
  VALUES (p_ano_origem, 'ENCERRADO', now(), auth.uid())
  ON CONFLICT (ano) DO UPDATE SET
    status = 'ENCERRADO',
    encerrado_em = now(),
    encerrado_por = auth.uid();

  INSERT INTO public.anos_letivos (ano, status)
  VALUES (p_ano_destino, 'ABERTO')
  ON CONFLICT (ano) DO NOTHING;

  INSERT INTO public.audit_log (user_id, action, table_name, record_id)
  VALUES (auth.uid(), 'VIRADA_ANO_LETIVO', 'anos_letivos', p_ano_origem || '->' || p_ano_destino);

  RETURN jsonb_build_object(
    'ok', true,
    'bloqueado_por_pendencias', false,
    'ano_origem', p_ano_origem,
    'ano_destino', p_ano_destino,
    'turmas_criadas', v_turmas_criadas,
    'turmas_ignoradas', v_turmas_ignoradas,
    'alunos_promovidos', v_promovidos,
    'alunos_retidos', v_retidos,
    'alunos_concluintes', v_concluintes,
    'alunos_transferidos', v_transferidos
  );
END;
$$;

REVOKE ALL ON FUNCTION public.executar_virada_ano_letivo(text, text, uuid, jsonb, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.executar_virada_ano_letivo(text, text, uuid, jsonb, jsonb, boolean) TO authenticated;
