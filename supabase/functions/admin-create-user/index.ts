import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// FIX: Origens permitidas — suporta variável de ambiente ALLOWED_ORIGINS e domínio oficial de produção.
const ENV_ALLOWED_ORIGINS = Deno.env.get("ALLOWED_ORIGINS");
const STATIC_ALLOWED_ORIGINS = [
  "https://www.diariodigitalbr.online",
  "https://diariodigitalbr.online",
  "https://ddigital-lbr.vercel.app",
  "http://localhost:3000",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
];
const ALLOWED_ORIGINS = Array.from(
  new Set([
    ...STATIC_ALLOWED_ORIGINS,
    ...(ENV_ALLOWED_ORIGINS
      ? ENV_ALLOWED_ORIGINS.split(",").map((o) => o.trim().replace(/\/$/, "")).filter(Boolean)
      : []),
  ]),
);

function getCorsHeaders(req: Request): Record<string, string> | null {
  const origin = req.headers.get("Origin") || "";
  const isAllowed = Boolean(origin) && ALLOWED_ORIGINS.includes(origin);

  if (!isAllowed) {
    return null;
  }
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

// Validação de formato de e-mail
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_CARGOS = ["ADMIN", "GESTOR", "GESTOR_SEMEC", "SECRETARIO", "PROFESSOR", "ALUNO"];

function hasNetworkScope(role: string | undefined): boolean {
  return role === "ADMIN" || role === "GESTOR_SEMEC";
}

async function withMustChangePassword(
  admin: ReturnType<typeof createClient>,
  userId: string,
  patch: { password?: string; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> },
  mustChange: boolean,
) {
  const { data: current } = await admin.auth.admin.getUserById(userId);
  const app_metadata = {
    ...(current.user?.app_metadata || {}),
    ...(patch.app_metadata || {}),
    must_change_password: mustChange,
  };
  return admin.auth.admin.updateUserById(userId, { ...patch, app_metadata });
}

async function checkRateLimit(
  admin: ReturnType<typeof createClient>,
  userId: string,
): Promise<boolean> {
  const { data, error } = await admin.rpc("reservar_criacao_de_conta", { p_user_id: userId });
  if (error) {
    console.error("Falha ao reservar criação de conta:", error.message);
    return false;
  }
  return data === true;
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // FIX: Rejeitar origens não permitidas com 403
  if (!corsHeaders) {
    return new Response(
      JSON.stringify({ error: "Origem não permitida" }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }

  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Retornar status HTTP correto para método não permitido
  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Método não permitido" }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  if (!req.headers.get("Origin")) {
    return new Response(
      JSON.stringify({ error: "Origem ausente" }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  try {
    // 1. Validar que o chamador tem permissão via JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Token de autorização ausente" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data: { user: callerUser }, error: callerError } = await supabaseAdmin.auth.getUser(
      authHeader.replace("Bearer ", "")
    );

    if (callerError || !callerUser) {
      // Não devolver callerError ao cliente — evita vazamento de detalhes internos do Auth.
      console.error("[admin-create-user] Falha ao validar JWT do chamador");
      return new Response(
        JSON.stringify({ error: "Não foi possível verificar sua identidade" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // O cargo institucional vale mais que um claim antigo do JWT.
    const { data: actorProfile } = await supabaseAdmin
      .from("usuarios")
      .select("cargo")
      .eq("id", callerUser.id)
      .maybeSingle();
    const effectiveRole = actorProfile?.cargo?.toUpperCase();
    if (!effectiveRole) {
      return new Response(
        JSON.stringify({ error: "Seu perfil institucional não foi encontrado. Contate o administrador." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Ler e validar tipos do body da requisição
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Body da requisição inválido (JSON malformado)" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const bodyRecord = (body && typeof body === "object") ? (body as Record<string, unknown>) : {};

    // Throttle durable também em reset/delete/change-password (criação já limita mais abaixo).
    const rateLimitedActions = new Set([
      "change-own-password",
      "reset-student-password",
      "reset-professor-password",
      "reset-user-password",
      "delete-user",
    ]);
    if (typeof bodyRecord.action === "string" && rateLimitedActions.has(bodyRecord.action)) {
      if (!(await checkRateLimit(supabaseAdmin, callerUser.id))) {
        return new Response(
          JSON.stringify({ error: "Limite de requisições excedido. Aguarde 60 segundos." }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": "60" } },
        );
      }
    }

    if (bodyRecord.action === "change-own-password") {
      if (effectiveRole === "PENDENTE" || effectiveRole === "REVOGADO") {
        return new Response(
          JSON.stringify({ error: "Sua conta não possui permissão para alterar a senha." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      if (callerUser.app_metadata?.must_change_password !== true) {
        return new Response(
          JSON.stringify({ error: "A troca obrigatória de senha não está pendente. Utilize Minha Privacidade para alterar sua senha." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const novaSenha = typeof bodyRecord.senha === "string" ? bodyRecord.senha : "";
      const hasLetter = /[a-zA-Z]/.test(novaSenha);
      const hasDigit = /\d/.test(novaSenha);
      const minLength = effectiveRole === "ALUNO" ? 10 : 8;
      if (novaSenha.length < minLength || !hasLetter || !hasDigit || novaSenha.length > 128) {
        return new Response(
          JSON.stringify({ error: `A senha deve ter no mínimo ${minLength} caracteres, incluindo letras e números.` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      const { error: passwordError } = await withMustChangePassword(
        supabaseAdmin,
        callerUser.id,
        { password: novaSenha },
        false,
      );
      if (passwordError) throw passwordError;
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2.1 Redefinição segura de senha de aluno
    if (bodyRecord.action === "reset-student-password") {
      if (!["ADMIN", "GESTOR", "GESTOR_SEMEC", "SECRETARIO"].includes(effectiveRole as string)) {
        return new Response(JSON.stringify({ error: "Sem permissão para redefinir senhas." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const targetEmail = typeof bodyRecord.email === "string" ? bodyRecord.email.trim().toLowerCase() : "";
      const novaSenha = typeof bodyRecord.senha === "string" ? bodyRecord.senha : "";
      const hasLetter = /[a-zA-Z]/.test(novaSenha);
      const hasDigit = /\d/.test(novaSenha);
      if (!EMAIL_REGEX.test(targetEmail) || novaSenha.length < 10 || !hasLetter || !hasDigit || novaSenha.length > 128) {
        return new Response(JSON.stringify({ error: "A senha do aluno deve ter no mínimo 10 caracteres, incluindo letras e números." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: target } = await supabaseAdmin.from("usuarios").select("id,cargo,escola_id").eq("email", targetEmail).maybeSingle();
      if (!target || target.cargo !== "ALUNO") {
        return new Response(JSON.stringify({ error: "Conta de aluno não encontrada." }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (!hasNetworkScope(effectiveRole)) {
        const { data: caller } = await supabaseAdmin.from("usuarios").select("escola_id").eq("id", callerUser.id).maybeSingle();
        if (!caller?.escola_id || caller.escola_id !== target.escola_id) {
          return new Response(JSON.stringify({ error: "Você só pode redefinir senhas de alunos da própria escola." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      }
      const { error: passwordError } = await withMustChangePassword(supabaseAdmin, target.id, { password: novaSenha }, true);
      if (passwordError) throw passwordError;
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // 2.2 Redefinição segura de senha de professor
    if (bodyRecord.action === "reset-professor-password") {
      if (!["ADMIN", "GESTOR", "GESTOR_SEMEC", "SECRETARIO"].includes(effectiveRole as string)) {
        return new Response(JSON.stringify({ error: "Sem permissão para redefinir senhas." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const targetEmail = typeof bodyRecord.email === "string" ? bodyRecord.email.trim().toLowerCase() : "";
      const novaSenha = typeof bodyRecord.senha === "string" ? bodyRecord.senha : "";
      const hasLetter = /[a-zA-Z]/.test(novaSenha);
      const hasDigit = /\d/.test(novaSenha);
      if (!EMAIL_REGEX.test(targetEmail) || novaSenha.length < 8 || novaSenha.length > 128 || !hasLetter || !hasDigit) {
        return new Response(JSON.stringify({ error: "A senha deve ter no mínimo 8 e no máximo 128 caracteres, incluindo letras e números." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: target } = await supabaseAdmin.from("usuarios").select("id,cargo,escola_id").eq("email", targetEmail).maybeSingle();
      if (!target || target.cargo !== "PROFESSOR") {
        return new Response(JSON.stringify({ error: "Conta de professor não encontrada." }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (!hasNetworkScope(effectiveRole)) {
        const { data: caller } = await supabaseAdmin.from("usuarios").select("escola_id").eq("id", callerUser.id).maybeSingle();
        if (!caller?.escola_id) {
          return new Response(JSON.stringify({ error: "Você só pode redefinir senhas de professores da própria escola." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        // Autoriza por usuarios.escola_id OU lotação ativa na escola do chamador
        // (professores multi-escola frequentemente têm usuarios.escola_id nulo/desatualizado).
        let sameSchool = caller.escola_id === target.escola_id;
        if (!sameSchool) {
          const { data: profRow } = await supabaseAdmin
            .from("professores")
            .select("id")
            .eq("email", targetEmail)
            .maybeSingle();
          if (profRow?.id) {
            const { data: aloc } = await supabaseAdmin
              .from("professor_alocacoes")
              .select("id")
              .eq("professor_id", profRow.id)
              .eq("escola_id", caller.escola_id)
              .limit(1)
              .maybeSingle();
            sameSchool = Boolean(aloc?.id);
          }
        }
        if (!sameSchool) {
          return new Response(JSON.stringify({ error: "Você só pode redefinir senhas de professores da própria escola." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      }
      const { error: passwordError } = await withMustChangePassword(supabaseAdmin, target.id, { password: novaSenha }, true);
      if (passwordError) throw passwordError;
      // Garante sincronia relacional em professores apenas quando usuario_id ainda está nulo
      await supabaseAdmin.from("professores").update({ usuario_id: target.id }).eq("email", targetEmail).is("usuario_id", null);
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // 2.3 Redefinição segura de senha de usuário pela aba Usuários (ADMIN / GESTOR_SEMEC)
    if (bodyRecord.action === "reset-user-password") {
      if (!["ADMIN", "GESTOR_SEMEC"].includes(effectiveRole as string)) {
        return new Response(JSON.stringify({ error: "Apenas Administrador ou Gestor SEMEC pode redefinir senhas por esta tela." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const targetEmail = typeof bodyRecord.email === "string" ? bodyRecord.email.trim().toLowerCase() : "";
      const novaSenha = typeof bodyRecord.senha === "string" ? bodyRecord.senha : "";
      const hasLetter = /[a-zA-Z]/.test(novaSenha);
      const hasDigit = /\d/.test(novaSenha);
      if (!EMAIL_REGEX.test(targetEmail)) {
        return new Response(JSON.stringify({ error: "E-mail inválido." }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const { data: target } = await supabaseAdmin
        .from("usuarios")
        .select("id,cargo,escola_id,rede_id")
        .eq("email", targetEmail)
        .maybeSingle();
      if (!target) {
        return new Response(JSON.stringify({ error: "Conta de usuário não encontrada." }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (target.id === callerUser.id || target.cargo === "ADMIN") {
        return new Response(JSON.stringify({ error: "Não é permitido redefinir a senha deste perfil por aqui." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const minLen = target.cargo === "ALUNO" ? 10 : 8;
      if (novaSenha.length < minLen || novaSenha.length > 128 || !hasLetter || !hasDigit) {
        return new Response(JSON.stringify({ error: `A senha deve ter no mínimo ${minLen} e no máximo 128 caracteres, incluindo letras e números.` }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      if (effectiveRole === "GESTOR_SEMEC") {
        if (!["GESTOR", "SECRETARIO", "PROFESSOR", "ALUNO"].includes(target.cargo)) {
          return new Response(JSON.stringify({ error: "Gestor SEMEC não pode redefinir senha deste perfil." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        const { data: callerProfile } = await supabaseAdmin
          .from("usuarios")
          .select("rede_id")
          .eq("id", callerUser.id)
          .maybeSingle();
        let targetRedeId = target.rede_id;
        if (!targetRedeId && target.escola_id) {
          const { data: escRow } = await supabaseAdmin
            .from("escolas")
            .select("rede_id")
            .eq("id", target.escola_id)
            .maybeSingle();
          targetRedeId = escRow?.rede_id ?? null;
        }
        if (!callerProfile?.rede_id || !targetRedeId || callerProfile.rede_id !== targetRedeId) {
          return new Response(JSON.stringify({ error: "Você só pode redefinir senhas de usuários da sua própria rede." }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      }
      const { error: passwordError } = await withMustChangePassword(supabaseAdmin, target.id, { password: novaSenha }, true);
      if (passwordError) throw passwordError;
      return new Response(JSON.stringify({ success: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // 2.1 Ação de exclusão / revogação de usuário
    if (bodyRecord.action === "delete-user") {
      // SEC-01 FIX: Apenas papéis administrativos podem excluir usuários.
      // Antes, qualquer ALUNO/PROFESSOR autenticado da mesma escola podia
      // invocar este endpoint e deletar contas de colegas permanentemente.
      if (!["ADMIN", "GESTOR", "GESTOR_SEMEC", "SECRETARIO"].includes(effectiveRole as string)) {
        return new Response(
          JSON.stringify({ error: "Seu perfil não possui permissão para excluir contas de usuários." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const targetEmail = typeof bodyRecord.email === "string" ? bodyRecord.email.trim().toLowerCase() : "";
      const targetUserId = typeof bodyRecord.userId === "string" ? bodyRecord.userId.trim() : "";

      if (!targetEmail && !targetUserId) {
        return new Response(
          JSON.stringify({ error: "Informe email ou userId para exclusão" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Buscar usuário alvo na tabela usuarios
      let targetUserQuery = supabaseAdmin.from("usuarios").select("id, email, cargo, escola_id");
      if (targetUserId) {
        targetUserQuery = targetUserQuery.eq("id", targetUserId);
      } else {
        targetUserQuery = targetUserQuery.eq("email", targetEmail);
      }
      const { data: targetUserData } = await targetUserQuery.maybeSingle();

      if (effectiveRole === "GESTOR_SEMEC") {
        if (!targetUserData || !["PROFESSOR", "ALUNO"].includes(targetUserData.cargo)) {
          return new Response(
            JSON.stringify({ error: "O gestor SEMEC só pode excluir contas de professor ou aluno." }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } else if (effectiveRole !== "ADMIN") {
        const { data: callerData } = await supabaseAdmin
          .from("usuarios")
          .select("escola_id")
          .eq("id", callerUser.id)
          .maybeSingle();

        if (!callerData?.escola_id) {
          return new Response(
            JSON.stringify({ error: "Seu usuário não possui escola vinculada" }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // SEGURANÇA: Não-admin NÃO pode excluir usuário inexistente ou não mapeado na tabela usuarios
        if (!targetUserData) {
          return new Response(
            JSON.stringify({ error: "Usuário não encontrado na base institucional" }),
            { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        // Não-admin só pode deletar PROFESSOR ou ALUNO da própria escola.
        // Conta Auth é removida por completo: para professor multi-escola, exigir
        // desvinculação por unidade (RPC) em vez de exclusão total da conta.
        if (!["PROFESSOR", "ALUNO"].includes(targetUserData.cargo)) {
          return new Response(
            JSON.stringify({ error: "Você não tem permissão para excluir este usuário" }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }

        let sameSchool = targetUserData.escola_id === callerData.escola_id;
        if (targetUserData.cargo === "PROFESSOR") {
          const emailForLookup = targetUserData.email || targetEmail;
          if (emailForLookup) {
            const { data: profRow } = await supabaseAdmin
              .from("professores")
              .select("id")
              .eq("email", emailForLookup.toLowerCase())
              .maybeSingle();
            if (profRow?.id) {
              const { data: alocs } = await supabaseAdmin
                .from("professor_alocacoes")
                .select("escola_id")
                .eq("professor_id", profRow.id);
              const escolaIds = [...new Set((alocs || []).map((a) => a.escola_id).filter(Boolean))];
              const lotadoAqui = escolaIds.includes(callerData.escola_id);
              const outrasEscolas = escolaIds.some((id) => id !== callerData.escola_id);
              if (lotadoAqui && outrasEscolas) {
                return new Response(
                  JSON.stringify({
                    error: "Este professor está lotado em outras escolas. Desvincule-o desta unidade em vez de excluir a conta.",
                  }),
                  { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
                );
              }
              if (!sameSchool && lotadoAqui && !outrasEscolas) {
                sameSchool = true;
              }
            }
          }
        }

        if (!sameSchool) {
          return new Response(
            JSON.stringify({ error: "Você não tem permissão para excluir este usuário" }),
            { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      // Resolver ID do Auth
      let authUserId = targetUserData?.id || targetUserId;
      if (!authUserId && targetEmail) {
        const { data: lookedUp } = await supabaseAdmin.rpc("lookup_auth_user_id", { p_email: targetEmail });
        if (typeof lookedUp === "string" && lookedUp) authUserId = lookedUp;
      }

      if (!authUserId) {
        return new Response(
          JSON.stringify({ error: "Usuário não encontrado para exclusão" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Bloquear imediatamente a conta no Auth antes da remoção de perfil/vínculos
      await supabaseAdmin.auth.admin.updateUserById(authUserId, { ban_duration: "876000h" }).catch(() => {});

      if (targetUserData) {
        await supabaseAdmin.from("professores").update({ usuario_id: null }).eq("usuario_id", authUserId);
        await supabaseAdmin.from("alunos").update({ usuario_id: null }).eq("usuario_id", authUserId);
        const { error: deleteProfileError } = await supabaseAdmin.from("usuarios").delete().eq("id", authUserId);
        if (deleteProfileError) {
          return new Response(JSON.stringify({ error: "O cadastro possui vínculos que impedem a exclusão. A conta de acesso foi mantida." }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      }
      const { error: delAuthErr } = await supabaseAdmin.auth.admin.deleteUser(authUserId);
      if (delAuthErr) throw delAuthErr;

      return new Response(
        JSON.stringify({ success: true, message: "Conta e credenciais removidas com sucesso" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { nome, email, senha, cargo, escola_id } = bodyRecord;

    // FIX: Validação de tipos para evitar injeção de objetos/arrays
    if (
      typeof nome !== "string" || typeof email !== "string" ||
      typeof senha !== "string" || typeof cargo !== "string" ||
      (escola_id !== undefined && typeof escola_id !== "string")
    ) {
      return new Response(
        JSON.stringify({ error: "Todos os campos devem ser strings válidas" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Validar campos obrigatórios e formatos
    const nomeTrimmed = nome.trim();
    const emailTrimmed = email.trim().toLowerCase();
    const cargoTrimmed = cargo.trim().toUpperCase();
    const escolaIdTrimmed = typeof escola_id === "string" ? escola_id.trim() : "";
    const escolaIdForWrite = cargoTrimmed === "GESTOR_SEMEC" ? null : escolaIdTrimmed;

    if (!nomeTrimmed || !emailTrimmed || !senha || !cargoTrimmed || (cargoTrimmed !== "GESTOR_SEMEC" && !escolaIdTrimmed)) {
      return new Response(
        JSON.stringify({ error: "Campos obrigatórios: nome, email, senha, cargo, escola_id" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Limites de tamanho para segurança
    if (nomeTrimmed.length > 200 || emailTrimmed.length > 254 || senha.length > 128) {
      return new Response(
        JSON.stringify({ error: "Um ou mais campos excedem o tamanho máximo permitido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!EMAIL_REGEX.test(emailTrimmed)) {
      return new Response(
        JSON.stringify({ error: "Formato de e-mail inválido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Senha forte: mínimo 8 (10 para ALUNO), com letra e número.
    const hasLetter = /[a-zA-Z]/.test(senha);
    const hasDigit = /\d/.test(senha);
    const minPasswordLength = cargoTrimmed === "ALUNO" ? 10 : 8;
    if (senha.length < minPasswordLength || !hasLetter || !hasDigit) {
      return new Response(
        JSON.stringify({
          error: `A senha deve ter no mínimo ${minPasswordLength} caracteres, incluindo letras e números`,
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!VALID_CARGOS.includes(cargoTrimmed)) {
      return new Response(
        JSON.stringify({ error: `Cargo inválido. Valores permitidos: ${VALID_CARGOS.join(", ")}` }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 4. Validar permissões baseadas na hierarquia
    const allowedCargos: Record<string, string[]> = {
      ADMIN: ["ADMIN", "GESTOR", "GESTOR_SEMEC", "SECRETARIO", "PROFESSOR", "ALUNO"],
      GESTOR_SEMEC: ["GESTOR", "SECRETARIO", "PROFESSOR", "ALUNO"],
      GESTOR: ["PROFESSOR", "ALUNO"],
      SECRETARIO: ["PROFESSOR", "ALUNO"],
    };

    const allowed = allowedCargos[effectiveRole as string];
    if (!allowed || !allowed.includes(cargoTrimmed)) {
      return new Response(
        JSON.stringify({
          error: `Seu perfil (${effectiveRole}) não tem permissão para criar contas do tipo ${cargoTrimmed}`,
        }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 5. FIX: Verificar se escola_id existe no banco de dados
    if (cargoTrimmed !== "GESTOR_SEMEC") {
      const { data: escolaData, error: escolaError } = await supabaseAdmin
        .from("escolas")
        .select("id")
        .eq("id", escolaIdTrimmed)
        .maybeSingle();

      if (escolaError || !escolaData) {
        return new Response(
          JSON.stringify({ error: "Escola não encontrada. Verifique o ID da escola informado." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // 6. FIX: Verificar se o chamador (GESTOR/SECRETARIO) tem vínculo com a escola.
    // FIX C2: Antes, se callerData.escola_id fosse NULL (usuário sem escola
    // vinculada), o check era pulado e o chamador podia criar contas em QUALQUER
    // escola. Agora, não-ADMIN só cria usuários da própria escola vinculada.
    if (!hasNetworkScope(effectiveRole)) {
      const { data: callerData } = await supabaseAdmin
        .from("usuarios")
        .select("escola_id")
        .eq("id", callerUser.id)
        .maybeSingle();

      if (!callerData?.escola_id) {
        return new Response(
          JSON.stringify({ error: "Seu usuário não possui uma escola vinculada. Contate o administrador." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (callerData.escola_id !== escolaIdTrimmed) {
        return new Response(
          JSON.stringify({ error: "Você só pode criar usuários vinculados à sua própria escola." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (!(await checkRateLimit(supabaseAdmin, callerUser.id))) {
      return new Response(
        JSON.stringify({ error: "Limite de requisições excedido. Aguarde 60 segundos antes de criar mais contas." }),
        { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": "60" } }
      );
    }

    // 7. Criar ou recuperar o usuário usando service_role
    let targetUserId = "";
    let isNewlyCreated = false;
    let needsOrphanPasswordUpdate = false;

    // Ticket efêmero de uso único exigido pelo trigger fail-closed reject_public_signup()
    // porque o GoTrue insere em auth.users sem raw_app_meta_data.role no BEFORE INSERT.
    const { error: permitError } = await supabaseAdmin.rpc("autorizar_criacao_auth_email", {
      p_email: emailTrimmed,
    });
    if (permitError) {
      console.error("[admin-create-user] Falha ao autorizar criação de conta:", permitError.message);
      return new Response(
        JSON.stringify({ error: "Não foi possível autorizar a criação da conta no banco de dados." }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: emailTrimmed,
      password: senha,
      email_confirm: true,
      user_metadata: {
        full_name: nomeTrimmed,
      },
      app_metadata: {
        role: "PENDENTE",
        must_change_password: true,
      },
    });

    if (createError) {
      try {
        await supabaseAdmin.rpc("revogar_criacao_auth_email", { p_email: emailTrimmed });
      } catch {
        // Expira automaticamente em 60 segundos
      }
    }

    if (!createError && newUser?.user) {
      targetUserId = newUser.user.id;
      isNewlyCreated = true;
    } else if (
      createError?.message?.includes("already been registered") ||
      createError?.message?.includes("already exists")
    ) {
      // Se a conta já existe no Auth, verificar se foi deixada pendente/incompleta por falha anterior
      const { data: existingAuthId } = await supabaseAdmin.rpc("lookup_auth_user_id", { p_email: emailTrimmed });
      const existingAuth = typeof existingAuthId === "string" && existingAuthId
        ? { id: existingAuthId, app_metadata: {} as { role?: string } }
        : null;

      if (existingAuth) {
        const { data: existingProfile } = await supabaseAdmin
          .from("usuarios")
          .select("id, cargo, escola_id")
          .eq("id", existingAuth.id)
          .maybeSingle();

        // Se o usuário não tem perfil na tabela usuarios e seu app_metadata está pendente/vazio, completar o cadastro
        const { data: existingAuthDetails } = await supabaseAdmin.auth.admin.getUserById(existingAuth.id);
        const existingAppRole = typeof existingAuthDetails?.user?.app_metadata?.role === "string"
          ? existingAuthDetails.user.app_metadata.role.toUpperCase()
          : "";
        const isOrphanOrPending = !existingProfile && (!existingAppRole || existingAppRole === "PENDENTE");

        if (isOrphanOrPending && hasNetworkScope(effectiveRole)) {
          targetUserId = existingAuth.id;
          needsOrphanPasswordUpdate = true;
        } else {
          return new Response(
            JSON.stringify({ error: "Este e-mail já está cadastrado no sistema" }),
            { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      } else {
        return new Response(
          JSON.stringify({ error: "Este e-mail já está cadastrado no sistema" }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    } else {
      console.error("Erro ao criar usuário:", createError);
      const upstream = typeof createError?.message === "string" ? createError.message.slice(0, 300) : "";
      return new Response(
        JSON.stringify({
          error: upstream || "Não foi possível criar a conta. Tente novamente em instantes.",
        }),
        { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 8. Provisionamento institucional. Sem a RPC, não há gravação direta.
    const { error: provisionError } = await supabaseAdmin.rpc("finalize_provisioned_user", {
      p_actor: callerUser.id,
      p_user: targetUserId,
      p_email: emailTrimmed,
      p_nome: nomeTrimmed,
      p_cargo: cargoTrimmed,
      p_escola: escolaIdForWrite,
    });

    if (provisionError) {
      const isMissingRpc =
        provisionError.code === "PGRST202" ||
        provisionError.message?.includes("Could not find the function") ||
        provisionError.message?.includes("não encontrada");

      if (isMissingRpc) {
        if (isNewlyCreated) {
          await supabaseAdmin.auth.admin.deleteUser(targetUserId);
        }
        console.error("[admin-create-user] RPC finalize_provisioned_user ausente no banco.");
        return new Response(
          JSON.stringify({ error: "O provisionamento institucional não está disponível neste banco. Aplique as migrações antes de criar contas." }),
          { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      } else {
        // Erro legítimo de validação da RPC (ex: 42501 falta de autorização, aluno de outra escola, etc.)
        if (isNewlyCreated) {
          const { error: rollbackError } = await supabaseAdmin.auth.admin.deleteUser(targetUserId);
          if (!rollbackError) {
            await supabaseAdmin.from("usuarios").delete().eq("id", targetUserId);
          }
        }
        console.error("Falha de provisionamento via RPC", { code: provisionError.code });
        return new Response(
          JSON.stringify({
            error: "Não foi possível vincular a conta institucional. Verifique permissões, escola e vínculos.",
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (needsOrphanPasswordUpdate) {
      const { error: orphanUpdateError } = await withMustChangePassword(supabaseAdmin, targetUserId, {
        password: senha,
        user_metadata: { full_name: nomeTrimmed },
      }, true);
      if (orphanUpdateError) {
        console.error("[admin-create-user] Falha ao atualizar senha do usuário recuperado:", orphanUpdateError.message);
      }
    }

    // 9. Retornar sucesso
    return new Response(
      JSON.stringify({
        success: true,
        user: {
          id: targetUserId,
          email: emailTrimmed,
          nome: nomeTrimmed,
          cargo: cargoTrimmed,
          escola_id: escolaIdForWrite,
        },
      }),
      {
        status: 201,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("Erro inesperado:", errMsg);
    // FIX #4: Incluir CORS headers mesmo no catch para o navegador não bloquear a resposta
    const errorHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      "Vary": "Origin",
      ...(corsHeaders || {}),
    };
    return new Response(
      JSON.stringify({ error: "Erro interno do servidor" }),
      { status: 500, headers: errorHeaders }
    );
  }
});
