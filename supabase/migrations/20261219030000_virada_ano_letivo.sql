-- Assistente de Encerramento e Virada de Ano Letivo.
-- Anos encerrados ficam estritamente em modo somente leitura via triggers nas tabelas operacionais.

CREATE TABLE IF NOT EXISTS public.anos_letivos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ano text NOT NULL UNIQUE CHECK (ano ~ '^\d{4}$'),
  status text NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO', 'EM_ENCERRAMENTO', 'ENCERRADO')),
  encerrado_em timestamptz NULL,
  encerrado_por uuid NULL,
  observacoes text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.virada_mapeamentos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ano_origem text NOT NULL,
  ano_destino text NOT NULL,
  escola_id uuid NOT NULL REFERENCES public.escolas(id) ON DELETE CASCADE,
  turma_origem_id uuid NOT NULL REFERENCES public.turmas(id) ON DELETE CASCADE,
  turma_destino_id uuid NULL REFERENCES public.turmas(id) ON DELETE SET NULL,
  aluno_id uuid NOT NULL REFERENCES public.alunos(id) ON DELETE CASCADE,
  decisao text NOT NULL CHECK (decisao IN ('PROMOVIDO', 'RETIDO', 'CONCLUINTE', 'EGRESSO', 'TRANSFERIDO')),
  executado_por uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ano_origem, ano_destino, aluno_id)
);

-- RLS no padrão do projeto
ALTER TABLE public.anos_letivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.virada_mapeamentos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS anos_letivos_select ON public.anos_letivos;
CREATE POLICY anos_letivos_select ON public.anos_letivos
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS anos_letivos_insert ON public.anos_letivos;
CREATE POLICY anos_letivos_insert ON public.anos_letivos
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));

DROP POLICY IF EXISTS anos_letivos_update ON public.anos_letivos;
CREATE POLICY anos_letivos_update ON public.anos_letivos
  FOR UPDATE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'))
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));

DROP POLICY IF EXISTS anos_letivos_delete ON public.anos_letivos;
CREATE POLICY anos_letivos_delete ON public.anos_letivos
  FOR DELETE TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));

DROP POLICY IF EXISTS virada_mapeamentos_select ON public.virada_mapeamentos;
CREATE POLICY virada_mapeamentos_select ON public.virada_mapeamentos
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC')
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND public.p_escola_permitida(escola_id)
    )
  );

DROP POLICY IF EXISTS virada_mapeamentos_write ON public.virada_mapeamentos;
CREATE POLICY virada_mapeamentos_write ON public.virada_mapeamentos
  FOR ALL TO authenticated
  USING ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'))
  WITH CHECK ((SELECT public.get_user_role()) IN ('ADMIN', 'GESTOR_SEMEC'));

REVOKE ALL ON TABLE public.anos_letivos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.anos_letivos TO authenticated;

REVOKE ALL ON TABLE public.virada_mapeamentos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.virada_mapeamentos TO authenticated;

-- Seed idempotente do ano vigente
INSERT INTO public.anos_letivos (ano, status)
VALUES ('2026', 'ABERTO')
ON CONFLICT (ano) DO NOTHING;

-- Apenas ADMIN pode reabrir formalmente um ano ENCERRADO, registrando em audit_log
CREATE OR REPLACE FUNCTION public.validar_reabertura_ano_letivo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(public.get_user_role(), '');
BEGIN
  IF OLD.status = 'ENCERRADO' AND NEW.status <> 'ENCERRADO' THEN
    IF v_role <> 'ADMIN' THEN
      RAISE EXCEPTION 'Apenas ADMIN pode reabrir formalmente um ano letivo encerrado.' USING ERRCODE = '42501';
    END IF;

    INSERT INTO public.audit_log (user_id, action, table_name, record_id)
    VALUES (auth.uid(), 'REABRIR_ANO_LETIVO', 'anos_letivos', OLD.ano);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_anos_letivos_reabertura ON public.anos_letivos;
CREATE TRIGGER trg_anos_letivos_reabertura
  BEFORE UPDATE ON public.anos_letivos
  FOR EACH ROW
  EXECUTE FUNCTION public.validar_reabertura_ano_letivo();

-- Helper: verifica se o ano letivo da turma está ENCERRADO
CREATE OR REPLACE FUNCTION public.ano_letivo_esta_encerrado(p_turma_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (
      SELECT al.status = 'ENCERRADO'
      FROM public.turmas t
      JOIN public.anos_letivos al ON al.ano = t.ano_letivo::text
      WHERE t.id = p_turma_id
      LIMIT 1
    ),
    false
  );
$$;

REVOKE ALL ON FUNCTION public.ano_letivo_esta_encerrado(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ano_letivo_esta_encerrado(uuid) TO authenticated;

-- Trigger genérica de bloqueio de mutações quando o ano letivo está ENCERRADO
CREATE OR REPLACE FUNCTION public.bloquear_mutacao_ano_encerrado()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_turma_id uuid;
BEGIN
  IF TG_TABLE_NAME = 'notas' THEN
    SELECT av.turma_id INTO v_turma_id
    FROM public.avaliacoes av
    WHERE av.id = COALESCE(NEW.avaliacao_id, OLD.avaliacao_id);
  ELSE
    v_turma_id := COALESCE(NEW.turma_id, OLD.turma_id);
  END IF;

  IF v_turma_id IS NOT NULL AND public.ano_letivo_esta_encerrado(v_turma_id) THEN
    RAISE EXCEPTION 'Ano letivo encerrado: registros em modo somente leitura.' USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bloquear_ano_encerrado_frequencias ON public.frequencias;
CREATE TRIGGER trg_bloquear_ano_encerrado_frequencias
  BEFORE INSERT OR UPDATE OR DELETE ON public.frequencias
  FOR EACH ROW EXECUTE FUNCTION public.bloquear_mutacao_ano_encerrado();

DROP TRIGGER IF EXISTS trg_bloquear_ano_encerrado_notas ON public.notas;
CREATE TRIGGER trg_bloquear_ano_encerrado_notas
  BEFORE INSERT OR UPDATE OR DELETE ON public.notas
  FOR EACH ROW EXECUTE FUNCTION public.bloquear_mutacao_ano_encerrado();

DROP TRIGGER IF EXISTS trg_bloquear_ano_encerrado_avaliacoes ON public.avaliacoes;
CREATE TRIGGER trg_bloquear_ano_encerrado_avaliacoes
  BEFORE INSERT OR UPDATE OR DELETE ON public.avaliacoes
  FOR EACH ROW EXECUTE FUNCTION public.bloquear_mutacao_ano_encerrado();

DROP TRIGGER IF EXISTS trg_bloquear_ano_encerrado_conteudos ON public.conteudos;
CREATE TRIGGER trg_bloquear_ano_encerrado_conteudos
  BEFORE INSERT OR UPDATE OR DELETE ON public.conteudos
  FOR EACH ROW EXECUTE FUNCTION public.bloquear_mutacao_ano_encerrado();

DROP TRIGGER IF EXISTS trg_bloquear_ano_encerrado_fechamentos ON public.fechamentos_bimestres;
CREATE TRIGGER trg_bloquear_ano_encerrado_fechamentos
  BEFORE INSERT OR UPDATE OR DELETE ON public.fechamentos_bimestres
  FOR EACH ROW EXECUTE FUNCTION public.bloquear_mutacao_ano_encerrado();

DROP TRIGGER IF EXISTS trg_bloquear_ano_encerrado_pareceres ON public.pareceres_descritivos;
CREATE TRIGGER trg_bloquear_ano_encerrado_pareceres
  BEFORE INSERT OR UPDATE OR DELETE ON public.pareceres_descritivos
  FOR EACH ROW EXECUTE FUNCTION public.bloquear_mutacao_ano_encerrado();

-- RPC transacional de encerramento e virada de ano letivo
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
SECURITY INVOKER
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

  -- 1. Verificar fechamentos em aberto no ano origem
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
        etapa_id, modalidade_id, regra_avaliacao_id, regime_multisseriado
      )
      VALUES (
        v_turma.escola_id, v_nome_destino, v_turno_destino, p_ano_destino, v_turma.ensino,
        v_turma.etapa_id, v_turma.modalidade_id, v_turma.regra_avaliacao_id, COALESCE(v_turma.regime_multisseriado, false)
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
      WHERE id = (v_decisao->>'aluno_id')::uuid;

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
            usuario_id, serie_ano, aee_ativo
          )
          VALUES (
            v_aluno.escola_id, v_dest_turma_id, v_aluno.nome, v_aluno.data_nascimento,
            v_aluno.cpf, v_aluno.sexo, v_aluno.nome_responsavel, v_aluno.telefone,
            v_aluno.endereco, 'Ativo', v_aluno.matricula,
            v_aluno.usuario_id, v_aluno.serie_ano, COALESCE(v_aluno.aee_ativo, false)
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
