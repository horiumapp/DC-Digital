-- ==============================================================================
-- DC Digital — Migration: 20261220080000_transferencias_multi_tenant_e_consolidacao.sql
-- Evolução incremental do módulo de transferência entre escolas:
-- 1. Isolamento multi-tenant (rede_id / GESTOR_SEMEC) em aluno_transferencias e RPCs
-- 2. Suporte a turmas multisseriadas na validação de série (turma_series_anos + fallback legado)
-- 3. Cancelamento seguro de transferência pendente (restaura aluno à escola/turma de origem)
-- 4. RPC segura para listar transferências com nomes de escolas/turmas/aluno
-- 5. RPC segura para consolidar notas e frequências da cadeia de transferências no mesmo ano letivo
-- ==============================================================================

-- 1. RLS multi-tenant para leitura de aluno_transferencias
DROP POLICY IF EXISTS "transferencias_historico" ON public.aluno_transferencias;
CREATE POLICY "transferencias_historico" ON public.aluno_transferencias
  FOR SELECT TO authenticated
  USING (
    (SELECT public.get_user_role()) = 'ADMIN'
    OR (
      (SELECT public.get_user_role()) = 'GESTOR_SEMEC'
      AND (
        public.p_escola_rede_permitida(escola_origem_id)
        OR (escola_destino_id IS NOT NULL AND public.p_escola_rede_permitida(escola_destino_id))
      )
    )
    OR (
      (SELECT public.get_user_role()) IN ('GESTOR', 'SECRETARIO')
      AND (
        escola_origem_id = public.get_user_escola_id()
        OR escola_destino_id = public.get_user_escola_id()
      )
    )
  );

-- 2. Helper: compatibilidade de série entre turma origem/destino (suporta multisseriadas)
CREATE OR REPLACE FUNCTION public.turma_destino_compativel_transferencia(
  p_origem_id uuid,
  p_destino_id uuid,
  p_aluno_serie_ano_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_origem public.turmas%ROWTYPE;
  v_destino public.turmas%ROWTYPE;
  v_serie_origem text;
  v_serie_destino text;
BEGIN
  SELECT * INTO v_origem FROM public.turmas WHERE id = p_origem_id;
  SELECT * INTO v_destino FROM public.turmas WHERE id = p_destino_id;

  IF v_origem.id IS NULL OR v_destino.id IS NULL THEN
    RETURN false;
  END IF;

  IF v_origem.ano_letivo IS DISTINCT FROM v_destino.ano_letivo THEN
    RETURN false;
  END IF;

  -- Se o aluno tem série/ano individual cadastrado e a turma de destino possui vínculos N:N
  IF p_aluno_serie_ano_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.turma_series_anos tsa WHERE tsa.turma_id = v_destino.id) THEN
    RETURN EXISTS (
      SELECT 1 FROM public.turma_series_anos tsa
      WHERE tsa.turma_id = v_destino.id
        AND tsa.serie_ano_id = p_aluno_serie_ano_id
    );
  END IF;

  -- Se ambas as turmas possuem séries/anos estruturados em turma_series_anos, verifica interseção
  IF EXISTS (SELECT 1 FROM public.turma_series_anos tsa WHERE tsa.turma_id = v_origem.id)
     AND EXISTS (SELECT 1 FROM public.turma_series_anos tsa WHERE tsa.turma_id = v_destino.id) THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.turma_series_anos o
      JOIN public.turma_series_anos d ON d.serie_ano_id = o.serie_ano_id
      WHERE o.turma_id = v_origem.id
        AND d.turma_id = v_destino.id
    );
  END IF;

  -- Fallback legado: compara o prefixo numérico do nome da turma (ex.: "1º Ano")
  -- Calculado diretamente de v_origem.nome / v_destino.nome porque serie_da_turma()
  -- exige escopo da escola de origem e retornaria NULL para o Secretário de destino.
  v_serie_origem := substring(coalesce(v_origem.nome, '') FROM '^\s*([0-9]+[º°ª]?)');
  v_serie_destino := substring(coalesce(v_destino.nome, '') FROM '^\s*([0-9]+[º°ª]?)');
  RETURN v_serie_origem IS NOT NULL AND v_serie_origem = v_serie_destino;
END;
$$;

-- 3. Liberar transferência entre escolas (ADMIN, GESTOR_SEMEC da rede, SECRETARIO da escola)
CREATE OR REPLACE FUNCTION public.liberar_transferencia_aluno(
  p_aluno_id uuid,
  p_motivo text DEFAULT NULL
)
RETURNS TABLE(protocolo text, data_transferencia date)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_aluno public.alunos%ROWTYPE;
  v_role text := coalesce(public.get_user_role(), '');
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('ADMIN', 'GESTOR_SEMEC', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Apenas Administrador, Gestor SEMEC ou Secretário podem liberar transferências entre escolas'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = p_aluno_id FOR UPDATE;
  IF NOT FOUND OR v_aluno.turma_id IS NULL THEN
    RAISE EXCEPTION 'Aluno sem matrícula ativa não pode ser transferido';
  END IF;

  IF v_role = 'SECRETARIO' AND v_aluno.escola_id IS DISTINCT FROM public.get_user_escola_id() THEN
    RAISE EXCEPTION 'O Secretário só pode liberar alunos da própria escola'
      USING ERRCODE = '42501';
  END IF;

  IF v_role = 'GESTOR_SEMEC' AND NOT public.p_escola_rede_permitida(v_aluno.escola_id) THEN
    RAISE EXCEPTION 'O Gestor SEMEC só pode liberar alunos de escolas da própria rede'
      USING ERRCODE = '42501';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.aluno_transferencias
    WHERE aluno_id = p_aluno_id AND status = 'AGUARDANDO_RECEBIMENTO'
  ) THEN
    RAISE EXCEPTION 'Já existe uma transferência aguardando recebimento para este aluno';
  END IF;

  INSERT INTO public.aluno_transferencias(aluno_id, escola_origem_id, turma_origem_id, motivo)
  VALUES (v_aluno.id, v_aluno.escola_id, v_aluno.turma_id, nullif(trim(p_motivo), ''))
  RETURNING id INTO v_id;

  UPDATE public.alunos
  SET escola_id = NULL, turma_id = NULL, status = 'Aguardando transferência'
  WHERE id = v_aluno.id;

  UPDATE public.usuarios
  SET escola_id = NULL
  WHERE v_aluno.cpf IS NOT NULL
    AND email = regexp_replace(v_aluno.cpf, '\D', '', 'g') || '@aluno.dcdigital.local';

  RETURN QUERY SELECT t.protocolo, t.data_transferencia FROM public.aluno_transferencias t WHERE t.id = v_id;
END;
$$;

-- 4. Receber transferência na escola de destino (multi-tenant + multisseriada)
CREATE OR REPLACE FUNCTION public.receber_transferencia_aluno(
  p_protocolo text,
  p_matricula text,
  p_data_nascimento date,
  p_turma_destino_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t public.aluno_transferencias%ROWTYPE;
  v_aluno public.alunos%ROWTYPE;
  v_origem public.turmas%ROWTYPE;
  v_destino public.turmas%ROWTYPE;
  v_role text := coalesce(public.get_user_role(), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('ADMIN', 'GESTOR_SEMEC', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Apenas Administrador, Gestor SEMEC ou Secretário podem receber transferências'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_t
  FROM public.aluno_transferencias
  WHERE protocolo = upper(trim(p_protocolo)) AND status = 'AGUARDANDO_RECEBIMENTO'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transferência pendente não encontrada para este protocolo';
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = v_t.aluno_id FOR UPDATE;
  IF v_aluno.matricula IS DISTINCT FROM trim(p_matricula)
     OR v_aluno.data_nascimento IS DISTINCT FROM p_data_nascimento THEN
    RAISE EXCEPTION 'Matrícula ou data de nascimento não conferem';
  END IF;

  SELECT * INTO v_origem FROM public.turmas WHERE id = v_t.turma_origem_id;
  SELECT * INTO v_destino FROM public.turmas WHERE id = p_turma_destino_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Turma de destino não encontrada';
  END IF;

  IF v_role = 'SECRETARIO' AND v_destino.escola_id IS DISTINCT FROM public.get_user_escola_id() THEN
    RAISE EXCEPTION 'O Secretário só pode receber alunos em sua própria escola'
      USING ERRCODE = '42501';
  END IF;

  IF v_role = 'GESTOR_SEMEC' AND NOT (
    public.p_escola_rede_permitida(v_t.escola_origem_id)
    AND public.p_escola_rede_permitida(v_destino.escola_id)
  ) THEN
    RAISE EXCEPTION 'O Gestor SEMEC só pode receber transferências entre escolas da própria rede'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.turma_destino_compativel_transferencia(v_origem.id, v_destino.id, v_aluno.serie_ano_id) THEN
    RAISE EXCEPTION 'A turma de destino deve ter a mesma série/ano e mesmo ano letivo da turma de origem';
  END IF;

  UPDATE public.alunos
  SET escola_id = v_destino.escola_id, turma_id = v_destino.id, status = 'Ativo'
  WHERE id = v_aluno.id;

  UPDATE public.usuarios
  SET escola_id = v_destino.escola_id
  WHERE v_aluno.cpf IS NOT NULL
    AND email = regexp_replace(v_aluno.cpf, '\D', '', 'g') || '@aluno.dcdigital.local';

  UPDATE public.aluno_transferencias
  SET escola_destino_id = v_destino.escola_id,
      turma_destino_id = v_destino.id,
      status = 'RECEBIDA',
      recebido_por = auth.uid(),
      recebido_em = now()
  WHERE id = v_t.id;

  RETURN v_t.id;
END;
$$;

-- 5. Cancelar transferência pendente (restaura aluno à escola e turma de origem)
CREATE OR REPLACE FUNCTION public.cancelar_transferencia_aluno(
  p_transferencia_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_t public.aluno_transferencias%ROWTYPE;
  v_aluno public.alunos%ROWTYPE;
  v_role text := coalesce(public.get_user_role(), '');
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('ADMIN', 'GESTOR_SEMEC', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Sem permissão para cancelar transferência'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_t
  FROM public.aluno_transferencias
  WHERE id = p_transferencia_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transferência não encontrada';
  END IF;

  IF v_t.status <> 'AGUARDANDO_RECEBIMENTO' THEN
    RAISE EXCEPTION 'Apenas transferências aguardando recebimento podem ser canceladas';
  END IF;

  IF v_role = 'SECRETARIO' AND v_t.escola_origem_id IS DISTINCT FROM public.get_user_escola_id() THEN
    RAISE EXCEPTION 'Apenas a escola de origem pode cancelar esta transferência'
      USING ERRCODE = '42501';
  END IF;

  IF v_role = 'GESTOR_SEMEC' AND NOT public.p_escola_rede_permitida(v_t.escola_origem_id) THEN
    RAISE EXCEPTION 'Transferência fora da sua rede municipal'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_aluno FROM public.alunos WHERE id = v_t.aluno_id FOR UPDATE;

  UPDATE public.alunos
  SET escola_id = v_t.escola_origem_id,
      turma_id = v_t.turma_origem_id,
      status = 'Ativo'
  WHERE id = v_t.aluno_id;

  IF v_aluno.cpf IS NOT NULL THEN
    UPDATE public.usuarios
    SET escola_id = v_t.escola_origem_id
    WHERE email = regexp_replace(v_aluno.cpf, '\D', '', 'g') || '@aluno.dcdigital.local';
  END IF;

  UPDATE public.aluno_transferencias
  SET status = 'CANCELADA'
  WHERE id = v_t.id;
END;
$$;

-- 6. Listar transferências visíveis ao usuário (com nomes legíveis)
CREATE OR REPLACE FUNCTION public.listar_transferencias_aluno(
  p_escola_id uuid DEFAULT NULL,
  p_status text DEFAULT NULL
)
RETURNS TABLE(
  id uuid,
  protocolo text,
  aluno_id uuid,
  aluno_nome text,
  aluno_matricula text,
  escola_origem_id uuid,
  escola_origem_nome text,
  turma_origem_id uuid,
  turma_origem_nome text,
  escola_destino_id uuid,
  escola_destino_nome text,
  turma_destino_id uuid,
  turma_destino_nome text,
  data_transferencia date,
  motivo text,
  status text,
  recebido_em timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(public.get_user_role(), '');
  v_user_escola uuid := public.get_user_escola_id();
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('ADMIN', 'GESTOR_SEMEC', 'GESTOR', 'SECRETARIO') THEN
    RAISE EXCEPTION 'Sem permissão para listar transferências'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    t.id,
    t.protocolo,
    t.aluno_id,
    a.nome AS aluno_nome,
    a.matricula AS aluno_matricula,
    t.escola_origem_id,
    eo.nome AS escola_origem_nome,
    t.turma_origem_id,
    tur_o.nome AS turma_origem_nome,
    t.escola_destino_id,
    ed.nome AS escola_destino_nome,
    t.turma_destino_id,
    tur_d.nome AS turma_destino_nome,
    t.data_transferencia,
    t.motivo,
    t.status,
    t.recebido_em,
    t.created_at
  FROM public.aluno_transferencias t
  JOIN public.alunos a ON a.id = t.aluno_id
  JOIN public.escolas eo ON eo.id = t.escola_origem_id
  LEFT JOIN public.turmas tur_o ON tur_o.id = t.turma_origem_id
  LEFT JOIN public.escolas ed ON ed.id = t.escola_destino_id
  LEFT JOIN public.turmas tur_d ON tur_d.id = t.turma_destino_id
  WHERE
    (p_status IS NULL OR t.status = p_status)
    AND (
      p_escola_id IS NULL
      OR t.escola_origem_id = p_escola_id
      OR t.escola_destino_id = p_escola_id
    )
    AND (
      v_role = 'ADMIN'
      OR (
        v_role = 'GESTOR_SEMEC'
        AND (
          public.p_escola_rede_permitida(t.escola_origem_id)
          OR (t.escola_destino_id IS NOT NULL AND public.p_escola_rede_permitida(t.escola_destino_id))
        )
      )
      OR (
        v_role IN ('GESTOR', 'SECRETARIO')
        AND (t.escola_origem_id = v_user_escola OR t.escola_destino_id = v_user_escola)
      )
    )
  ORDER BY
    CASE WHEN t.status = 'AGUARDANDO_RECEBIMENTO' THEN 0 ELSE 1 END,
    t.created_at DESC
  LIMIT 200;
END;
$$;

-- 7. RPC segura para consolidar notas e frequências de alunos transferidos no mesmo ano letivo
-- Permite que a escola de destino (boletim/relatórios) visualize o histórico da turma de origem
-- do mesmo ano letivo sem abrir SELECT direto entre escolas nas tabelas acadêmicas.
CREATE OR REPLACE FUNCTION public.obter_historico_consolidado_turma(
  p_turma_id uuid,
  p_aluno_ids uuid[]
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := coalesce(public.get_user_role(), '');
  v_turma public.turmas%ROWTYPE;
  v_permitido boolean := false;
  v_notas jsonb := '[]'::jsonb;
  v_frequencias jsonb := '[]'::jsonb;
  v_transferencias jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_turma FROM public.turmas WHERE id = p_turma_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('notas', '[]'::jsonb, 'frequencias', '[]'::jsonb, 'transferencias', '[]'::jsonb);
  END IF;

  v_permitido :=
    v_role = 'ADMIN'
    OR (v_role = 'GESTOR_SEMEC' AND public.p_escola_rede_permitida(v_turma.escola_id))
    OR (v_role IN ('GESTOR', 'SECRETARIO') AND v_turma.escola_id = public.get_user_escola_id())
    OR public.professor_tem_acesso_a_turma(v_turma.id)
    OR (
      v_role = 'ALUNO'
      AND array_length(p_aluno_ids, 1) = 1
      AND public.aluno_e_o_proprio(p_aluno_ids[1])
    );

  IF NOT v_permitido THEN
    RAISE EXCEPTION 'Sem permissão para consultar o histórico consolidado desta turma'
      USING ERRCODE = '42501';
  END IF;

  IF p_aluno_ids IS NULL OR array_length(p_aluno_ids, 1) IS NULL THEN
    RETURN jsonb_build_object('notas', '[]'::jsonb, 'frequencias', '[]'::jsonb, 'transferencias', '[]'::jsonb);
  END IF;

  -- Alunos realmente vinculados a esta turma + turmas de origem/destino no mesmo ano letivo
  WITH alunos_validos AS (
    SELECT a.id AS aluno_id
    FROM public.alunos a
    WHERE a.id = ANY(p_aluno_ids)
      AND a.turma_id = p_turma_id
  ),
  turmas_cadeia AS (
    SELECT av.aluno_id, p_turma_id AS turma_id, false AS origem_transferida
    FROM alunos_validos av
    UNION
    SELECT t.aluno_id, t.turma_origem_id AS turma_id, true AS origem_transferida
    FROM public.aluno_transferencias t
    JOIN alunos_validos av ON av.aluno_id = t.aluno_id
    JOIN public.turmas tur_o ON tur_o.id = t.turma_origem_id
    WHERE t.status = 'RECEBIDA'
      AND t.turma_origem_id IS NOT NULL
      AND t.turma_origem_id <> p_turma_id
      AND tur_o.ano_letivo = v_turma.ano_letivo
  )
  SELECT coalesce(jsonb_agg(row_to_json(q)), '[]'::jsonb)
  INTO v_notas
  FROM (
    SELECT
      n.valor,
      n.aluno_id,
      n.avaliacao_id,
      jsonb_build_object(
        'id', av.id,
        'tipo', av.tipo,
        'disciplina', av.disciplina,
        'bimestre', av.bimestre,
        'valor_maximo', av.valor_maximo,
        'turma_id', av.turma_id,
        'parent_id', av.parent_id,
        'data', av.data,
        'escola_nome', e.nome,
        'turma_nome', tur.nome,
        'origem_transferida', tc.origem_transferida
      ) AS avaliacoes
    FROM public.notas n
    JOIN public.avaliacoes av ON av.id = n.avaliacao_id
    JOIN turmas_cadeia tc ON tc.aluno_id = n.aluno_id AND tc.turma_id = av.turma_id
    JOIN public.turmas tur ON tur.id = av.turma_id
    JOIN public.escolas e ON e.id = tur.escola_id
  ) q;

  WITH alunos_validos AS (
    SELECT a.id AS aluno_id
    FROM public.alunos a
    WHERE a.id = ANY(p_aluno_ids)
      AND a.turma_id = p_turma_id
  ),
  turmas_cadeia AS (
    SELECT av.aluno_id, p_turma_id AS turma_id, false AS origem_transferida
    FROM alunos_validos av
    UNION
    SELECT t.aluno_id, t.turma_origem_id AS turma_id, true AS origem_transferida
    FROM public.aluno_transferencias t
    JOIN alunos_validos av ON av.aluno_id = t.aluno_id
    JOIN public.turmas tur_o ON tur_o.id = t.turma_origem_id
    WHERE t.status = 'RECEBIDA'
      AND t.turma_origem_id IS NOT NULL
      AND t.turma_origem_id <> p_turma_id
      AND tur_o.ano_letivo = v_turma.ano_letivo
  )
  SELECT coalesce(jsonb_agg(row_to_json(q)), '[]'::jsonb)
  INTO v_frequencias
  FROM (
    SELECT
      f.data,
      f.disciplina,
      f.status,
      f.participacao,
      f.aluno_id,
      f.turma_id,
      e.nome AS escola_nome,
      tur.nome AS turma_nome,
      tc.origem_transferida
    FROM public.frequencias f
    JOIN turmas_cadeia tc ON tc.aluno_id = f.aluno_id AND tc.turma_id = f.turma_id
    JOIN public.turmas tur ON tur.id = f.turma_id
    JOIN public.escolas e ON e.id = tur.escola_id
  ) q;

  WITH alunos_validos AS (
    SELECT a.id AS aluno_id
    FROM public.alunos a
    WHERE a.id = ANY(p_aluno_ids)
      AND a.turma_id = p_turma_id
  )
  SELECT coalesce(jsonb_agg(row_to_json(q)), '[]'::jsonb)
  INTO v_transferencias
  FROM (
    SELECT
      t.aluno_id,
      t.protocolo,
      t.data_transferencia,
      eo.nome AS escola_origem_nome,
      ed.nome AS escola_destino_nome,
      tur_o.nome AS turma_origem_nome,
      tur_d.nome AS turma_destino_nome
    FROM public.aluno_transferencias t
    JOIN alunos_validos av ON av.aluno_id = t.aluno_id
    JOIN public.escolas eo ON eo.id = t.escola_origem_id
    LEFT JOIN public.escolas ed ON ed.id = t.escola_destino_id
    LEFT JOIN public.turmas tur_o ON tur_o.id = t.turma_origem_id
    LEFT JOIN public.turmas tur_d ON tur_d.id = t.turma_destino_id
    WHERE t.status = 'RECEBIDA'
      AND t.escola_origem_id <> coalesce(t.escola_destino_id, t.escola_origem_id)
      AND tur_o.ano_letivo = v_turma.ano_letivo
    ORDER BY t.data_transferencia ASC, t.created_at ASC
  ) q;

  RETURN jsonb_build_object(
    'notas', v_notas,
    'frequencias', v_frequencias,
    'transferencias', v_transferencias
  );
END;
$$;

REVOKE ALL ON FUNCTION public.turma_destino_compativel_transferencia(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.liberar_transferencia_aluno(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.liberar_transferencia_aluno(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.receber_transferencia_aluno(text, text, date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.receber_transferencia_aluno(text, text, date, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cancelar_transferencia_aluno(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.cancelar_transferencia_aluno(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.listar_transferencias_aluno(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.listar_transferencias_aluno(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.obter_historico_consolidado_turma(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_historico_consolidado_turma(uuid, uuid[]) TO authenticated;
