-- ==============================================================================
-- DC Digital — Migration: 20261220100000_consolidado_incluir_tempo_frequencia.sql
-- Inclui f.tempo no retorno de frequências da RPC obter_historico_consolidado_turma
-- para suportar o Relatório de Frequência da turma com alunos transferidos.
-- ==============================================================================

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
      f.tempo,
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

REVOKE ALL ON FUNCTION public.obter_historico_consolidado_turma(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_historico_consolidado_turma(uuid, uuid[]) TO authenticated;
