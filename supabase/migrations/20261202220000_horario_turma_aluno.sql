-- Horário da turma do próprio aluno (somente leitura).
-- Evita IDOR: não recebe turma_id; resolve pela sessão do aluno.

CREATE OR REPLACE FUNCTION public.get_horario_turma_aluno()
RETURNS TABLE (
  dia_semana integer,
  tempo_ordem integer,
  componente text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    ph.dia_semana,
    ph.tempo_ordem,
    ph.componente
  FROM public.professor_horarios ph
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
