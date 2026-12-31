-- Escopa os índices únicos de CPF e matrícula em public.alunos por turma_id
-- para permitir que o mesmo estudante seja enturmado no novo ano letivo
-- preservando o registro histórico do ano anterior.

DROP INDEX IF EXISTS public.uq_alunos_cpf_limpo;
CREATE UNIQUE INDEX uq_alunos_cpf_limpo
  ON public.alunos USING btree (
    turma_id,
    regexp_replace(cpf, '\D'::text, ''::text, 'g'::text)
  )
  WHERE (cpf IS NOT NULL AND regexp_replace(cpf, '\D'::text, ''::text, 'g'::text) <> ''::text);

DROP INDEX IF EXISTS public.uq_alunos_escola_matricula;
CREATE UNIQUE INDEX uq_alunos_escola_matricula
  ON public.alunos USING btree (
    escola_id,
    turma_id,
    TRIM(BOTH FROM matricula)
  )
  WHERE (matricula IS NOT NULL AND TRIM(BOTH FROM matricula) <> ''::text);
