-- Adiciona campos de PCD / Deficiência (padrão Censo Escolar / INEP) ao cadastro de alunos.
-- Mantém compatibilidade total com registros existentes (possui_pcd = false, tipos_pcd = '{}').
-- Nota LGPD: dado pessoal sensível (Art. 5º, II e Art. 14). Acesso restrito pelas
-- políticas RLS existentes da tabela public.alunos e minimizado em listagens/relatórios.

ALTER TABLE public.alunos
  ADD COLUMN IF NOT EXISTS possui_pcd boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tipos_pcd text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS pcd_observacao text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'alunos_pcd_consistencia_check'
      AND conrelid = 'public.alunos'::regclass
  ) THEN
    ALTER TABLE public.alunos
      ADD CONSTRAINT alunos_pcd_consistencia_check
      CHECK (
        possui_pcd = true
        OR (cardinality(tipos_pcd) = 0 AND pcd_observacao IS NULL)
      );
  END IF;
END $$;

-- Permissões por coluna (a tabela public.alunos usa column-level grants)
GRANT SELECT (possui_pcd, tipos_pcd, pcd_observacao),
      INSERT (possui_pcd, tipos_pcd, pcd_observacao),
      UPDATE (possui_pcd, tipos_pcd, pcd_observacao)
  ON public.alunos TO authenticated;

-- Atualiza RPC de edição de aluno para persistir os campos PCD
CREATE OR REPLACE FUNCTION public.atualizar_aluno_com_cpf(
  p_id uuid,
  p_dados jsonb,
  p_cpf text
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_possui_pcd boolean;
  v_tipos_pcd text[];
  v_pcd_observacao text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  SELECT
    CASE WHEN p_dados ? 'possui_pcd' THEN COALESCE((p_dados ->> 'possui_pcd')::boolean, false) ELSE a.possui_pcd END,
    CASE
      WHEN p_dados ? 'tipos_pcd' AND jsonb_typeof(p_dados -> 'tipos_pcd') = 'array'
        THEN ARRAY(SELECT jsonb_array_elements_text(p_dados -> 'tipos_pcd'))
      ELSE a.tipos_pcd
    END,
    CASE WHEN p_dados ? 'pcd_observacao' THEN NULLIF(btrim(p_dados ->> 'pcd_observacao'), '') ELSE a.pcd_observacao END
  INTO v_possui_pcd, v_tipos_pcd, v_pcd_observacao
  FROM public.alunos a
  WHERE a.id = p_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Aluno não encontrado ou sem permissão' USING ERRCODE = '42501';
  END IF;

  IF NOT v_possui_pcd THEN
    v_tipos_pcd := '{}'::text[];
    v_pcd_observacao := NULL;
  END IF;

  UPDATE public.alunos a
  SET escola_id        = CASE WHEN p_dados ? 'escola_id' THEN (p_dados ->> 'escola_id')::uuid ELSE a.escola_id END,
      turma_id         = CASE WHEN p_dados ? 'turma_id' THEN NULLIF(p_dados ->> 'turma_id', '')::uuid ELSE a.turma_id END,
      nome             = CASE WHEN p_dados ? 'nome' THEN p_dados ->> 'nome' ELSE a.nome END,
      data_nascimento  = CASE WHEN p_dados ? 'data_nascimento' THEN (p_dados ->> 'data_nascimento')::date ELSE a.data_nascimento END,
      sexo             = CASE WHEN p_dados ? 'sexo' THEN p_dados ->> 'sexo' ELSE a.sexo END,
      raca_cor         = CASE WHEN p_dados ? 'raca_cor' THEN NULLIF(p_dados ->> 'raca_cor', '') ELSE a.raca_cor END,
      possui_pcd       = v_possui_pcd,
      tipos_pcd        = COALESCE(v_tipos_pcd, '{}'::text[]),
      pcd_observacao   = v_pcd_observacao,
      nome_responsavel = CASE WHEN p_dados ? 'nome_responsavel' THEN p_dados ->> 'nome_responsavel' ELSE a.nome_responsavel END,
      telefone         = CASE WHEN p_dados ? 'telefone' THEN p_dados ->> 'telefone' ELSE a.telefone END,
      endereco         = CASE WHEN p_dados ? 'endereco' THEN p_dados ->> 'endereco' ELSE a.endereco END,
      status           = CASE WHEN p_dados ? 'status' THEN p_dados ->> 'status' ELSE a.status END
  WHERE a.id = p_id;

  PERFORM public.definir_cpf_aluno(p_id, p_cpf);
END;
$$;
