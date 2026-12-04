// Testa as notificações do formulário de contato sem precisar abrir o site.
// Uso: npm run testar-notificacoes   (lê as variáveis de .env.local)
import nodemailer from "nodemailer";

const env = process.env;
let falhou = false;

// 1. E-mail pelo Titan
if (!env.SMTP_USER || !env.SMTP_PASS) {
  console.log("E-MAIL    ✗ SMTP_USER ou SMTP_PASS vazio em .env.local");
  falhou = true;
} else {
  const port = Number(env.SMTP_PORT || 465);
  const host = env.SMTP_HOST || "smtp.titan.email";
  const transporter = nodemailer.createTransport({
    host, port, secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 15000,
  });
  try {
    await transporter.verify();
    await transporter.sendMail({
      from: `"Site Maimone & Associados" <${env.SMTP_USER}>`,
      to: env.CONTACT_TO || "adv@macryptolaw.com",
      subject: "Teste do formulário do site",
      text: "Se você recebeu este e-mail, o envio pelo Titan está funcionando.",
    });
    console.log(`E-MAIL    ✓ enviado para ${env.CONTACT_TO || "adv@macryptolaw.com"} via ${host}:${port}`);
  } catch (err) {
    falhou = true;
    if (err.code === "EAUTH") {
      console.log("E-MAIL    ✗ o Titan recusou usuário/senha. Confira SMTP_USER (e-mail completo) e SMTP_PASS.");
    } else {
      console.log(`E-MAIL    ✗ ${err.code || ""} ${err.message}`);
    }
  }
}

// 2. WhatsApp pelo CallMeBot (opcional)
if (!env.CALLMEBOT_APIKEY || !env.NOTIFY_WHATSAPP) {
  console.log("WHATSAPP  - não configurado (opcional): CALLMEBOT_APIKEY e NOTIFY_WHATSAPP vazios");
} else {
  const url =
    "https://api.callmebot.com/whatsapp.php" +
    `?phone=${encodeURIComponent(env.NOTIFY_WHATSAPP.replace(/\D/g, ""))}` +
    `&text=${encodeURIComponent("Teste do formulário do site: notificações por WhatsApp funcionando.")}` +
    `&apikey=${encodeURIComponent(env.CALLMEBOT_APIKEY)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const body = await res.text();
    if (!res.ok || /error|invalid|not allowed/i.test(body)) throw new Error(`HTTP ${res.status} ${body.slice(0, 200)}`);
    console.log(`WHATSAPP  ✓ enviado para ${env.NOTIFY_WHATSAPP}`);
  } catch (err) {
    falhou = true;
    console.log(`WHATSAPP  ✗ ${err.message}`);
  }
}

process.exit(falhou ? 1 : 0);
