-- Garante preenchimento automático de rede_id ao provisionar usuários e
-- cadastrar professores, e corrige registros existentes com rede_id NULL.
--
-- Causa raiz: finalize_provisioned_user() e criar_professor_com_alocacao()
-- não copiavam escolas.rede_id para usuarios.rede_id e professores.rede_id,
-- fazendo com que novos usuários (PROFESSOR, GESTOR, SECRETARIO, ALUNO)
-- ficassem ocultos no filtro por rede em TabUsuarios.

-- 1. Backfill seguro de usuarios existentes com escola vinculada
UPDATE public.usuarios u
SET rede_id = e.rede_id
FROM public.escolas e
WHERE u.escola_id = e.id
  AND u.rede_id IS NULL
  AND e.rede_id IS NOT NULL;

-- 2. Backfill seguro de professores existentes via lotação ou conta de usuário
UPDATE public.professores p
SET rede_id = src.rede_id
FROM (
  SELECT
    pr.id AS professor_id,
    COALESCE(
      (
        SELECT e.rede_id
        FROM public.professor_alocacoes pa
        JOIN public.escolas e ON e.id = pa.escola_id
        WHERE pa.professor_id = pr.id
          AND e.rede_id IS NOT NULL
        ORDER BY pa.created_at ASC
        LIMIT 1
      ),
      (
        SELECT COALESCE(u.rede_id, e2.rede_id)
        FROM public.usuarios u
        LEFT JOIN public.escolas e2 ON e2.id = u.escola_id
        WHERE u.id = pr.usuario_id
        LIMIT 1
      )
    ) AS rede_id
  FROM public.professores pr
  WHERE pr.rede_id IS NULL
) src
WHERE p.id = src.professor_id
  AND p.rede_id IS NULL
  AND src.rede_id IS NOT NULL;

-- 3. Atualiza finalize_provisioned_user para gravar rede_id da escola
CREATE OR REPLACE FUNCTION public.finalize_provisioned_user(
  p_actor uuid,
  p_user uuid,
  p_email text,
  p_nome text,
  p_cargo text,
  p_escola uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor public.usuarios%ROWTYPE;
  a public.alunos%ROWTYPE;
  p public.professores%ROWTYPE;
  v_count integer;
  v_rede_id uuid;
BEGIN
  SELECT * INTO actor FROM public.usuarios WHERE id = p_actor FOR SHARE;
  IF NOT FOUND OR actor.cargo NOT IN ('ADMIN', 'GESTOR', 'SECRETARIO', 'GESTOR_SEMEC') THEN
    RAISE EXCEPTION 'Perfil sem permissão' USING ERRCODE = '42501';
  END IF;
  IF p_cargo = 'GESTOR_SEMEC' AND actor.cargo <> 'ADMIN' THEN
    RAISE EXCEPTION 'Somente o administrador cria o gestor SEMEC' USING ERRCODE = '42501';
  END IF;
  IF p_cargo = 'GESTOR_SEMEC' AND p_escola IS NOT NULL THEN
    RAISE EXCEPTION 'Gestor SEMEC não vincula uma escola';
  END IF;
  IF actor.cargo = 'GESTOR_SEMEC' AND p_cargo NOT IN ('GESTOR', 'SECRETARIO', 'PROFESSOR', 'ALUNO') THEN
    RAISE EXCEPTION 'Escola ou cargo não autorizado' USING ERRCODE = '42501';
  END IF;
  IF actor.cargo NOT IN ('ADMIN', 'GESTOR_SEMEC')
     AND (actor.escola_id IS DISTINCT FROM p_escola OR p_cargo NOT IN ('PROFESSOR', 'ALUNO')) THEN
    RAISE EXCEPTION 'Escola ou cargo não autorizado' USING ERRCODE = '42501';
  END IF;
  IF p_cargo NOT IN ('ADMIN', 'GESTOR', 'SECRETARIO', 'GESTOR_SEMEC', 'PROFESSOR', 'ALUNO') THEN
    RAISE EXCEPTION 'Cargo inválido';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user AND lower(email) = lower(p_email)) THEN
    RAISE EXCEPTION 'Identidade não confere';
  END IF;

  IF p_escola IS NOT NULL THEN
    SELECT e.rede_id INTO v_rede_id FROM public.escolas e WHERE e.id = p_escola;
  END IF;

  IF p_cargo = 'ALUNO' THEN
    IF p_email !~ '^[0-9]{11}@aluno\.dcdigital\.local$' THEN
      RAISE EXCEPTION 'Conta de aluno exige identidade institucional válida';
    END IF;
    SELECT count(*) INTO v_count FROM public.alunos WHERE regexp_replace(cpf, '\D', '', 'g') = split_part(p_email, '@', 1);
    IF v_count <> 1 THEN RAISE EXCEPTION 'Aluno não encontrado ou CPF ambíguo'; END IF;
    SELECT * INTO a FROM public.alunos WHERE regexp_replace(cpf, '\D', '', 'g') = split_part(p_email, '@', 1) FOR UPDATE;
    IF a.escola_id IS DISTINCT FROM p_escola OR (a.usuario_id IS NOT NULL AND a.usuario_id <> p_user) THEN
      RAISE EXCEPTION 'Aluno de outra escola ou já vinculado' USING ERRCODE = '42501';
    END IF;
    UPDATE public.alunos SET usuario_id = p_user WHERE id = a.id;
  ELSIF p_cargo = 'PROFESSOR' THEN
    SELECT * INTO p FROM public.professores WHERE lower(email) = lower(p_email) FOR UPDATE;
    IF FOUND THEN
      IF (p.usuario_id IS NOT NULL AND p.usuario_id <> p_user)
         OR (actor.cargo NOT IN ('ADMIN', 'GESTOR_SEMEC') AND NOT EXISTS (
           SELECT 1 FROM public.professor_alocacoes WHERE professor_id = p.id AND escola_id = p_escola
         )) THEN
        RAISE EXCEPTION 'Professor já vinculado ou sem lotação na escola' USING ERRCODE = '42501';
      END IF;
      UPDATE public.professores
      SET usuario_id = p_user,
          rede_id = COALESCE(rede_id, v_rede_id)
      WHERE id = p.id;
    ELSE
      INSERT INTO public.professores (nome, email, usuario_id, status, rede_id)
      VALUES (p_nome, lower(p_email), p_user, 'Inativo', v_rede_id);
    END IF;
  END IF;

  INSERT INTO public.usuarios (id, email, nome_completo, cargo, escola_id, rede_id)
  VALUES (p_user, lower(p_email), p_nome, p_cargo, p_escola, v_rede_id)
  ON CONFLICT (id) DO UPDATE
    SET cargo = excluded.cargo,
        escola_id = excluded.escola_id,
        nome_completo = excluded.nome_completo,
        rede_id = COALESCE(excluded.rede_id, public.usuarios.rede_id);

  UPDATE auth.users
  SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}') || jsonb_build_object('role', p_cargo)
  WHERE id = p_user;
END;
$$;

-- 4. Atualiza criar_professor_com_alocacao para gravar rede_id da escola
CREATE OR REPLACE FUNCTION public.criar_professor_com_alocacao(
  p_nome text,
  p_email text,
  p_telefone text,
  p_departamento text,
  p_disciplinas text[],
  p_escola_id uuid,
  p_turno text,
  p_cpf text DEFAULT NULL::text,
  p_vinculo text DEFAULT 'Concursado'::text,
  p_status text DEFAULT 'Ativo'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role text := public.get_user_role();
  v_user_escola_id uuid := public.get_user_escola_id();
  v_rede_id uuid;
  v_prof public.professores%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sessão necessária' USING ERRCODE = '42501';
  END IF;

  IF coalesce(v_role, '') = 'ADMIN' THEN
    NULL;
  ELSIF coalesce(v_role, '') IN ('GESTOR', 'SECRETARIO') THEN
    IF p_escola_id IS DISTINCT FROM v_user_escola_id THEN
      RAISE EXCEPTION 'Permissão negada: você só pode alocar professores na sua própria escola' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Permissão negada para cadastrar professor' USING ERRCODE = '42501';
  END IF;

  IF p_escola_id IS NOT NULL THEN
    SELECT e.rede_id INTO v_rede_id FROM public.escolas e WHERE e.id = p_escola_id;
  END IF;

  INSERT INTO public.professores (
    nome, email, telefone, departamento, disciplinas, cpf, vinculo, status, rede_id
  )
  VALUES (
    trim(p_nome),
    lower(nullif(trim(p_email), '')),
    nullif(trim(p_telefone), ''),
    coalesce(nullif(trim(p_departamento), ''), 'Geral'),
    coalesce(p_disciplinas, ARRAY[]::text[]),
    nullif(trim(p_cpf), ''),
    coalesce(nullif(trim(p_vinculo), ''), 'Concursado'),
    coalesce(nullif(trim(p_status), ''), 'Ativo'),
    v_rede_id
  )
  RETURNING * INTO v_prof;

  IF p_escola_id IS NOT NULL THEN
    INSERT INTO public.professor_alocacoes (professor_id, escola_id, turno)
    VALUES (v_prof.id, p_escola_id, coalesce(nullif(trim(p_turno), ''), 'Manhã'));
  END IF;

  RETURN to_jsonb(v_prof);
END;
$$;
