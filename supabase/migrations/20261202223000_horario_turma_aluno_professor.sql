-- Inclui o nome do professor no horário consultado pelo aluno.

DROP FUNCTION IF EXISTS public.get_horario_turma_aluno();

CREATE OR REPLACE FUNCTION public.get_horario_turma_aluno()
RETURNS TABLE (
  dia_semana integer,
  tempo_ordem integer,
  componente text,
  professor_nome text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    ph.dia_semana,
    ph.tempo_ordem,
    ph.componente,
    p.nome AS professor_nome
  FROM public.professor_horarios ph
  JOIN public.professores p ON p.id = ph.professor_id
  WHERE EXISTS (
    SELECT 1
    FROM public.alunos a
    WHERE a.turma_id = ph.turma_id
      AND public.aluno_e_o_proprio(a.id)
  )
  ORDER BY ph.tempo_ordem, ph.dia_semana, ph.componente;
$$;

REVOKE ALL ON FUNCTION public.get_horario_turma_aluno() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_horario_turma_aluno() TO authenticated;
