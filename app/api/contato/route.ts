import nodemailer from "nodemailer";

// Recebe o formulário "Falar com Especialista" (home e páginas de área)
// e envia por e-mail via SMTP do Titan (HostGator).
// Credenciais ficam somente em variáveis de ambiente: veja .env.example.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LIMITS = { name: 120, email: 160, phone: 40, area: 120, message: 5000, page: 300 };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

export async function POST(request: Request) {
  let raw: Record<string, unknown>;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: "Requisição inválida." }, 400);
  }

  // Honeypot: campo invisível que só robôs preenchem. Finge sucesso e descarta.
  if (clean(raw.website, 200)) return json({ ok: true });

  const data = {
    name: clean(raw.name, LIMITS.name),
    email: clean(raw.email, LIMITS.email),
    phone: clean(raw.phone, LIMITS.phone),
    area: clean(raw.area, LIMITS.area),
    message: clean(raw.message, LIMITS.message),
    page: clean(raw.page, LIMITS.page),
  };
  const consent = raw.consent === "on" || raw.consent === true;

  if (!data.name || !EMAIL_RE.test(data.email) || !consent) {
    return json({ ok: false, error: "Preencha nome, e-mail válido e o consentimento." }, 422);
  }

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, CONTACT_TO } = process.env;
  if (!SMTP_USER || !SMTP_PASS) {
    console.error("[contato] SMTP_USER/SMTP_PASS não configurados.");
    return json({ ok: false, error: "Envio indisponível no momento." }, 500);
  }

  const port = Number(SMTP_PORT || 465);
  const transporter = nodemailer.createTransport({
    host: SMTP_HOST || "smtp.titan.email",
    port,
    secure: port === 465, // 465 = SSL; 587 = STARTTLS
    auth: { user: SMTP_USER, pass: SMTP_PASS },
  });

  const rows: [string, string][] = [
    ["Nome", data.name],
    ["E-mail", data.email],
    ["Telefone / WhatsApp", data.phone || "-"],
    ["Área de interesse", data.area || "-"],
    ["Página de origem", data.page || "-"],
  ];

  const text =
    rows.map(([k, v]) => `${k}: ${v}`).join("\n") +
    `\n\nMensagem:\n${data.message || "-"}\n\nConsentimento LGPD: sim`;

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
      <p style="white-space:pre-wrap;margin:0">${escapeHtml(data.message || "-")}</p>
      <p style="margin-top:24px;font-size:13px;color:#5B6B82">Consentimento LGPD: sim</p>
    </div>`;

  try {
    await transporter.sendMail({
      from: `"Site Maimone & Associados" <${SMTP_USER}>`,
      to: CONTACT_TO || "adv@macryptolaw.com",
      replyTo: `"${data.name.replace(/"/g, "")}" <${data.email}>`,
      subject: `Novo contato pelo site: ${data.name}${data.area ? ` (${data.area})` : ""}`,
      text,
      html,
    });
    return json({ ok: true });
  } catch (err) {
    console.error("[contato] Falha no envio SMTP:", err);
    return json({ ok: false, error: "Não foi possível enviar agora." }, 502);
  }
}
