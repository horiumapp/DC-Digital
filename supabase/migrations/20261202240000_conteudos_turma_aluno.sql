-- Conteúdos ministrados da turma do próprio aluno (somente leitura).

CREATE OR REPLACE FUNCTION public.get_conteudos_turma_aluno()
RETURNS TABLE (
  data text,
  tempo text,
  disciplina text,
  descricao text,
  objetos jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    c.data,
    c.tempo,
    coalesce(nullif(trim(c.disciplina), ''), 'GERAL') AS disciplina,
    coalesce(c.descricao, '') AS descricao,
    coalesce(c.objetos, '[]'::jsonb) AS objetos
  FROM public.conteudos c
  WHERE EXISTS (
    SELECT 1
    FROM public.alunos a
    WHERE a.turma_id = c.turma_id
      AND public.aluno_e_o_proprio(a.id)
  )
  ORDER BY c.data DESC, c.disciplina, c.tempo;
$$;

REVOKE ALL ON FUNCTION public.get_conteudos_turma_aluno() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_conteudos_turma_aluno() TO authenticated;
