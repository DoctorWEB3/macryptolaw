import nodemailer from "nodemailer";

// Recebe o formulário "Falar com Especialista" (home e páginas de área) e avisa a equipe por:
//  1. E-mail, via SMTP do Titan (HostGator): SMTP_* no ambiente.
//  2. WhatsApp no celular (opcional), via CallMeBot: CALLMEBOT_APIKEY e NOTIFY_WHATSAPP no ambiente.
// O contato é dado como recebido se pelo menos um dos canais entregar.
// Credenciais ficam somente em variáveis de ambiente: veja .env.example.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMITS = { name: 120, email: 160, phone: 40, area: 120, message: 5000, page: 300 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Lead = { name: string; email: string; phone: string; area: string; message: string; page: string };

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function json(body: object, status = 200) {
  return Response.json(body, { status });
}

/* ---------------------------------------------------------------- E-mail (Titan) */

async function sendEmail(lead: Lead): Promise<void> {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, CONTACT_TO } = process.env;
  if (!SMTP_USER || !SMTP_PASS) throw new Error("smtp_not_configured");

  const port = Number(SMTP_PORT || 465);
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST || "smtp.titan.email",
    port,
    secure: port === 465, // 465 = SSL; 587 = STARTTLS
    auth: { user: SMTP_USER, pass: SMTP_PASS },
    connectionTimeout: 15000,
  });

  const rows: [string, string][] = [
    ["Nome", lead.name],
    ["E-mail", lead.email],
    ["Telefone / WhatsApp", lead.phone || "-"],
    ["Área de interesse", lead.area || "-"],
    ["Página de origem", lead.page || "-"],
  ];

  const text =
    rows.map(([k, v]) => `${k}: ${v}`).join("\n") +
    `\n\nMensagem:\n${lead.message || "-"}\n\nConsentimento LGPD: sim`;

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:15px;color:#0B1A33">
      <h2 style="color:#042D85;margin:0 0 16px">Novo contato pelo site</h2>
      <table cellpadding="6" style="border-collapse:collapse">
        ${rows
          .map(
            ([k, v]) =>
              `<tr><td style="color:#5B6B82;vertical-align:top"><strong>${k}</strong></td><td>${escapeHtml(v)}</td></tr>`
          )
          .join("")}
      </table>
      <p style="margin:20px 0 6px;color:#5B6B82"><strong>Mensagem</strong></p>
      <p style="white-space:pre-wrap;margin:0">${escapeHtml(lead.message || "-")}</p>
      <p style="margin-top:24px;font-size:13px;color:#5B6B82">Consentimento LGPD: sim</p>
    </div>`;

  await transporter.sendMail({
    from: `"Site Maimone & Associados" <${SMTP_USER}>`,
    to: CONTACT_TO || "adv@macryptolaw.com",
    replyTo: `"${lead.name.replace(/"/g, "")}" <${lead.email}>`,
    subject: `Novo contato pelo site: ${lead.name}${lead.area ? ` (${lead.area})` : ""}`,
    text,
    html,
  });
}

/* ---------------------------------------------------------------- WhatsApp (CallMeBot) */

async function sendWhatsapp(lead: Lead): Promise<void> {
  const { CALLMEBOT_APIKEY, NOTIFY_WHATSAPP } = process.env;
  if (!CALLMEBOT_APIKEY || !NOTIFY_WHATSAPP) throw new Error("whatsapp_not_configured");

  // Aviso curto: dados para retornar o contato. A mensagem completa vai por e-mail.
  const text = [
    "*Novo contato pelo site*",
    `Nome: ${lead.name}`,
    `Telefone: ${lead.phone || "-"}`,
    `E-mail: ${lead.email}`,
    `Área: ${lead.area || "-"}`,
    lead.message ? `Mensagem: ${lead.message.slice(0, 300)}${lead.message.length > 300 ? "..." : ""}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const url =
    "https://api.callmebot.com/whatsapp.php" +
    `?phone=${encodeURIComponent(NOTIFY_WHATSAPP.replace(/\D/g, ""))}` +
    `&text=${encodeURIComponent(text)}` +
    `&apikey=${encodeURIComponent(CALLMEBOT_APIKEY)}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  const body = await res.text();
  // O CallMeBot pode responder 200 com texto de erro (ex.: APIKey inválida).
  if (!res.ok || /error|invalid|not allowed/i.test(body)) {
    throw new Error(`whatsapp_failed: HTTP ${res.status} ${body.slice(0, 200)}`);
  }
}

/* ---------------------------------------------------------------- Rota */

export async function POST(request: Request) {
  let raw: Record<string, unknown>;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "invalid_request" }, 400);
  }

  // Honeypot: campo invisível que só robôs preenchem. Finge sucesso e descarta.
  if (clean(raw.website, 200)) return json({ ok: true });

  const lead: Lead = {
    name: clean(raw.name, LIMITS.name),
    email: clean(raw.email, LIMITS.email),
    phone: clean(raw.phone, LIMITS.phone),
    area: clean(raw.area, LIMITS.area),
    message: clean(raw.message, LIMITS.message),
    page: clean(raw.page, LIMITS.page),
  };
  const consent = raw.consent === "on" || raw.consent === true;

  if (!lead.name || !EMAIL_RE.test(lead.email) || !consent) {
    return json({ ok: false, error: "invalid_fields" }, 422);
  }

  const [email, whatsapp] = await Promise.allSettled([sendEmail(lead), sendWhatsapp(lead)]);

  // Códigos curtos devolvidos ao navegador (sem detalhes internos), úteis para diagnóstico.
  const reason = (r: PromiseSettledResult<void>): string => {
    if (r.status === "fulfilled") return "ok";
    const err = r.reason as Error & { code?: string };
    if (err.code === "EAUTH") return "smtp_auth_failed"; // usuário ou senha do Titan recusados
    if (["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS"].includes(err.code || "")) return "smtp_connection_failed";
    return (err.message || "failed").split(":")[0];
  };

  if (email.status === "rejected") console.error("[contato] E-mail não enviado:", email.reason);
  if (whatsapp.status === "rejected" && reason(whatsapp) !== "whatsapp_not_configured") {
    console.error("[contato] WhatsApp não enviado:", whatsapp.reason);
  }

  const delivered = email.status === "fulfilled" || whatsapp.status === "fulfilled";
  return json(
    { ok: delivered, channels: { email: reason(email), whatsapp: reason(whatsapp) } },
    delivered ? 200 : 502
  );
}
