-- Permite que auth.admin.createUser() (Edge Function admin-create-user) crie
-- usuários no GoTrue sem abrir cadastro público.
--
-- Causa raiz: GoTrue insere em auth.users sem raw_app_meta_data.role no momento
-- do trigger BEFORE INSERT (mesmo quando app_metadata.role é informado em
-- auth.admin.createUser()). O trigger fail-closed reject_public_signup()
-- bloqueava toda criação administrativa com 42501 ('Cadastro público desativado').
--
-- Solução fail-closed: ticket efêmero (60s) e de uso único, vinculado ao e-mail,
-- emitido exclusivamente por service_role via RPC antes de chamar createUser().

CREATE TABLE IF NOT EXISTS public.admin_signup_permits (
  email text PRIMARY KEY,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '60 seconds'),
  criado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_signup_permits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_signup_permits FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.autorizar_criacao_auth_email(p_email text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF v_email = '' THEN
    RAISE EXCEPTION 'E-mail obrigatório para autorização' USING ERRCODE = '22023';
  END IF;

  -- Limpa tickets expirados para evitar crescimento da tabela
  DELETE FROM public.admin_signup_permits WHERE expires_at <= now();

  INSERT INTO public.admin_signup_permits (email, expires_at, criado_em)
  VALUES (v_email, now() + interval '60 seconds', now())
  ON CONFLICT (email) DO UPDATE
    SET expires_at = now() + interval '60 seconds',
        criado_em = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.revogar_criacao_auth_email(p_email text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF v_email <> '' THEN
    DELETE FROM public.admin_signup_permits WHERE email = v_email;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.autorizar_criacao_auth_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.autorizar_criacao_auth_email(text) TO service_role;

REVOKE ALL ON FUNCTION public.revogar_criacao_auth_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revogar_criacao_auth_email(text) TO service_role;

CREATE OR REPLACE FUNCTION public.reject_public_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  cargo text := upper(btrim(coalesce(NEW.raw_app_meta_data->>'role', '')));
  v_email text := lower(btrim(coalesce(NEW.email, '')));
  v_permit_email text;
BEGIN
  -- Impede auto-atribuição de papel via user_metadata
  IF coalesce(NEW.raw_user_meta_data->>'role', '') <> ''
     OR coalesce(NEW.raw_user_meta_data->>'cargo', '') <> '' THEN
    RAISE EXCEPTION 'Cadastro público desativado' USING ERRCODE = '42501';
  END IF;

  -- Caminho autorizado quando app_metadata.role válido já está presente no INSERT
  IF cargo IN (
    'ADMIN', 'GESTOR', 'GESTOR_SEMEC', 'SECRETARIO', 'PROFESSOR', 'ALUNO', 'PENDENTE', 'REVOGADO'
  ) THEN
    RETURN NEW;
  END IF;

  -- Qualquer valor explícito desconhecido em app_metadata.role é bloqueado
  IF cargo <> '' THEN
    RAISE EXCEPTION 'Cadastro público desativado' USING ERRCODE = '42501';
  END IF;

  -- Fail-closed para GoTrue admin.createUser() sem role no BEFORE INSERT:
  -- exige ticket efêmero de uso único emitido por service_role para este e-mail.
  IF v_email <> '' THEN
    DELETE FROM public.admin_signup_permits
    WHERE email = v_email
      AND expires_at > now()
    RETURNING email INTO v_permit_email;

    IF v_permit_email IS NOT NULL THEN
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Cadastro público desativado' USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.reject_public_signup() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_public_signup() TO supabase_auth_admin;
