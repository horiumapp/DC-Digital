-- ==============================================================================
-- DC Digital — Migration: 20261220090000_transferencias_dados_protocolo.sql
-- Inclui aluno_data_nascimento no retorno de listar_transferencias_aluno
-- para facilitar a conferência e cópia dos dados do protocolo (Protocolo,
-- Matrícula e Data de nascimento) pela escola de origem / ADMIN / GESTOR_SEMEC.
-- ==============================================================================

DROP FUNCTION IF EXISTS public.listar_transferencias_aluno(uuid, text);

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
  aluno_data_nascimento date,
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
    a.data_nascimento AS aluno_data_nascimento,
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

REVOKE ALL ON FUNCTION public.listar_transferencias_aluno(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.listar_transferencias_aluno(uuid, text) TO authenticated;
