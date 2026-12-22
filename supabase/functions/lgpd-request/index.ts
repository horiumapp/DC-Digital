import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LGPD_IP_HASH_SECRET = Deno.env.get("LGPD_IP_HASH_SECRET") || SUPABASE_SERVICE_ROLE_KEY;
const TURNSTILE_SECRET_KEY = Deno.env.get("TURNSTILE_SECRET_KEY");

// ============================================================
// CORS — mesmo padrão do admin-create-user
// ============================================================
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
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

// ============================================================
// Rate Limiting por IP — sliding window (5 req / 15 min)
// ============================================================
const RATE_LIMIT_WINDOW_MS = 15 * 60_000; // 15 minutos
const RATE_LIMIT_MAX_REQUESTS = 5;
const RATE_LIMIT_MAX_ENTRIES = 1000;

interface RateLimitEntry {
  timestamps: number[];
}

const rateLimitMap = new Map<string, RateLimitEntry>();

function pruneRateLimitMap(now: number): void {
  for (const [key, entry] of rateLimitMap.entries()) {
    entry.timestamps = entry.timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (entry.timestamps.length === 0) {
      rateLimitMap.delete(key);
    }
  }
  while (rateLimitMap.size >= RATE_LIMIT_MAX_ENTRIES) {
    const oldestKey = rateLimitMap.keys().next().value;
    if (oldestKey === undefined) break;
    rateLimitMap.delete(oldestKey);
  }
}

function checkRateLimit(ip: string): {
  allowed: boolean;
  remaining: number;
  retryAfterSecs: number;
} {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry) {
    if (rateLimitMap.size >= RATE_LIMIT_MAX_ENTRIES) {
      pruneRateLimitMap(now);
    }
    rateLimitMap.set(ip, { timestamps: [now] });
    return { allowed: true, remaining: RATE_LIMIT_MAX_REQUESTS - 1, retryAfterSecs: 0 };
  }

  // Remover timestamps fora da janela
  entry.timestamps = entry.timestamps.filter(
    (ts) => now - ts < RATE_LIMIT_WINDOW_MS
  );

  if (entry.timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldestInWindow = entry.timestamps[0];
    const retryAfterSecs = Math.ceil(
      (RATE_LIMIT_WINDOW_MS - (now - oldestInWindow)) / 1000
    );
    return { allowed: false, remaining: 0, retryAfterSecs };
  }

  entry.timestamps.push(now);
  return {
    allowed: true,
    remaining: RATE_LIMIT_MAX_REQUESTS - entry.timestamps.length,
    retryAfterSecs: 0,
  };
}

// ============================================================
// Validação de input
// ============================================================
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIPOS_VALIDOS = [
  "acesso",
  "correcao",
  "exclusao",
  "revogacao",
  "compartilhamento",
  "outro",
];

interface LgpdRequestBody {
  nome: string;
  email: string;
  tipo: string;
  mensagem: string;
}

function validateInput(body: unknown): {
  valid: true;
  data: LgpdRequestBody;
} | { valid: false; error: string } {
  if (!body || typeof body !== "object") {
    return { valid: false, error: "Body da requisição inválido." };
  }

  const { nome, email, tipo, mensagem } = body as Record<string, unknown>;

  // Verificar tipos
  if (
    typeof nome !== "string" ||
    typeof email !== "string" ||
    typeof tipo !== "string" ||
    typeof mensagem !== "string"
  ) {
    return {
      valid: false,
      error: "Todos os campos (nome, email, tipo, mensagem) devem ser strings.",
    };
  }

  const nomeTrimmed = nome.trim();
  const emailTrimmed = email.trim().toLowerCase();
  const mensagemTrimmed = mensagem.trim();
  const tipoTrimmed = tipo.trim();

  if (!nomeTrimmed || nomeTrimmed.length < 2 || nomeTrimmed.length > 200) {
    return { valid: false, error: "Nome inválido (2-200 caracteres)." };
  }

  if (
    !emailTrimmed ||
    !EMAIL_REGEX.test(emailTrimmed) ||
    emailTrimmed.length > 254
  ) {
    return { valid: false, error: "E-mail inválido." };
  }

  if (
    !mensagemTrimmed ||
    mensagemTrimmed.length < 10 ||
    mensagemTrimmed.length > 5000
  ) {
    return {
      valid: false,
      error: "Mensagem inválida (10-5000 caracteres).",
    };
  }

  if (!TIPOS_VALIDOS.includes(tipoTrimmed)) {
    return { valid: false, error: "Tipo de solicitação inválido." };
  }

  return {
    valid: true,
    data: {
      nome: nomeTrimmed,
      email: emailTrimmed,
      tipo: tipoTrimmed,
      mensagem: mensagemTrimmed,
    },
  };
}

// ============================================================
// Handler principal
// ============================================================
Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // Rejeitar origens não permitidas
  if (!corsHeaders) {
    return new Response(
      JSON.stringify({ error: "Origem não permitida" }),
      { status: 403, headers: { "Content-Type": "application/json" } }
    );
  }

  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Apenas POST
  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "Método não permitido" }),
      {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }

  try {
    if (!req.headers.get("Origin")) {
      return new Response(
        JSON.stringify({ error: "Origem ausente" }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 1. Extrair IP do client (prioriza header da plataforma / último proxy confiável)
    const cfIp = req.headers.get("cf-connecting-ip")?.trim();
    const realIp = req.headers.get("x-real-ip")?.trim();
    const forwardedParts = (req.headers.get("x-forwarded-for") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const clientIp = cfIp || realIp || forwardedParts[forwardedParts.length - 1] || "unknown";

    // 2. Rate limiting por IP
    const rateResult = checkRateLimit(clientIp);

    const rateLimitHeaders: Record<string, string> = {
      "X-RateLimit-Limit": String(RATE_LIMIT_MAX_REQUESTS),
      "X-RateLimit-Remaining": String(rateResult.remaining),
    };

    if (!rateResult.allowed) {
      return new Response(
        JSON.stringify({
          error:
            "Muitas solicitações em pouco tempo. Aguarde antes de enviar outra.",
        }),
        {
          status: 429,
          headers: {
            ...corsHeaders,
            ...rateLimitHeaders,
            "Content-Type": "application/json",
            "Retry-After": String(rateResult.retryAfterSecs),
          },
        }
      );
    }

    // 3. Parsear e validar body
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ error: "Body da requisição inválido (JSON malformado)" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const rawBody = (body && typeof body === "object") ? body as Record<string, unknown> : {};
    // Campo escondido. Pessoa deixa vazio. Robô que preenche tudo é descartado sem gravar.
    if (typeof rawBody.website === "string" && rawBody.website.trim() !== "") {
      return new Response(
        JSON.stringify({ success: true }),
        {
          status: 201,
          headers: { ...corsHeaders, ...rateLimitHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 3.1 Verificação server-side opcional de Turnstile quando configurado no ambiente
    if (TURNSTILE_SECRET_KEY) {
      const captchaToken = typeof rawBody.captchaToken === "string" ? rawBody.captchaToken.trim() : "";
      if (!captchaToken) {
        return new Response(
          JSON.stringify({ error: "Verificação anti-robô obrigatória." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      const verifyBody = new URLSearchParams({
        secret: TURNSTILE_SECRET_KEY,
        response: captchaToken,
        ...(clientIp !== "unknown" ? { remoteip: clientIp } : {}),
      });
      const verifyRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: verifyBody,
        signal: AbortSignal.timeout(5000),
      });
      const verifyJson = (await verifyRes.json().catch(() => ({}))) as { success?: boolean };
      if (!verifyRes.ok || verifyJson.success !== true) {
        return new Response(
          JSON.stringify({ error: "Falha na verificação anti-robô. Tente novamente." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const validation = validateInput(body);
    if (!validation.valid) {
      return new Response(
        JSON.stringify({ error: validation.error }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const { nome, email, tipo, mensagem } = validation.data;

    // 4. Inserir no banco via service_role (bypassa RLS).
    // O IP fica só como HMAC-SHA256 com segredo de servidor. O limite é imposto pela trigger no banco.
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    let ipHash: string | null = null;
    if (clientIp !== "unknown") {
      const enc = new TextEncoder();
      const hmacKey = await crypto.subtle.importKey(
        "raw",
        enc.encode(LGPD_IP_HASH_SECRET),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      const signature = await crypto.subtle.sign("HMAC", hmacKey, enc.encode(clientIp));
      ipHash = Array.from(new Uint8Array(signature))
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }

    const { data: rpcRows, error } = await supabaseAdmin
      .rpc("submit_lgpd_request_internal", {
        p_nome: nome,
        p_email: email,
        p_tipo: tipo,
        p_mensagem: mensagem,
        p_ip_hash: ipHash,
      });
    const data = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;

    if (error) {
      // A trigger trg_lgpd_rate_limit pode rejeitar (rate limit por email)
      if (error.message?.includes("RATE_LIMIT_EXCEEDED")) {
        return new Response(
          JSON.stringify({
            error:
              "Muitas solicitações do mesmo e-mail. Aguarde 15 minutos antes de enviar outra.",
          }),
          {
            status: 429,
            headers: {
              ...corsHeaders,
              ...rateLimitHeaders,
              "Content-Type": "application/json",
              "Retry-After": "900",
            },
          }
        );
      }

      console.error("[lgpd-request] Erro ao inserir:", error.message);
      return new Response(
        JSON.stringify({
          error: "Não foi possível processar a solicitação. Tente novamente.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 5. Sucesso
    return new Response(
      JSON.stringify({
        success: true,
        id: data?.id ?? null,
        created_at: data?.created_at ?? null,
      }),
      {
        status: 201,
        headers: {
          ...corsHeaders,
          ...rateLimitHeaders,
          "Content-Type": "application/json",
        },
      }
    );
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error("[lgpd-request] Erro inesperado:", errMsg);
    const errorHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      Vary: "Origin",
      ...(corsHeaders || {}),
    };
    return new Response(
      JSON.stringify({ error: "Erro interno do servidor" }),
      { status: 500, headers: errorHeaders }
    );
  }
});
