import nodemailer from "nodemailer";

/** Envio de WhatsApp (Meta Cloud API) e e-mail (Resend ou SMTP). Sem dependência do banco: recebe tudo por parâmetro. */

export type SendResult = { ok: true; id?: string } | { ok: false; error: string };

const GRAPH = "https://graph.facebook.com/v21.0";
const FETCH_TIMEOUT_MS = 15_000;

const isValidPhoneNumberId = (v: string) => /^\d{5,30}$/.test(v);

/** Envio de texto livre pela Meta Cloud API (janela de atendimento de 24h). */
export async function sendWhatsAppText(opts: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  body: string;
}): Promise<SendResult> {
  if (!isValidPhoneNumberId(opts.phoneNumberId)) return { ok: false, error: "Phone Number ID do WhatsApp inválido (use apenas dígitos)." };
  if (!opts.accessToken) return { ok: false, error: "Nenhum Access Token configurado (nem a variável WHATSAPP_ACCESS_TOKEN)." };
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(opts.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: opts.to,
        type: "text",
        text: { body: opts.body },
      }),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = data?.error;
      return { ok: false, error: `Meta (${res.status}): ${e?.message ?? "erro desconhecido"}${e?.code ? ` [código ${e.code}]` : ""}` };
    }
    return { ok: true, id: data?.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: `Não foi possível falar com a Meta: ${(err as Error).message}` };
  }
}

/** Template sem variáveis (hello_world) ou com UMA variável de corpo ({{1}}) — o formato do resumo semanal. */
export async function sendWhatsAppTemplate(opts: {
  phoneNumberId: string;
  accessToken: string;
  to: string;
  templateName: string;
  /** Texto da variável {{1}}. Omita para templates sem variáveis. */
  bodyParam?: string;
  language?: string;
}): Promise<SendResult> {
  if (!opts.phoneNumberId) return { ok: false, error: "Informe o Phone Number ID do WhatsApp." };
  if (!isValidPhoneNumberId(opts.phoneNumberId)) return { ok: false, error: "Phone Number ID do WhatsApp inválido (use apenas dígitos)." };
  if (!opts.accessToken) return { ok: false, error: "Nenhum Access Token configurado (nem a variável WHATSAPP_ACCESS_TOKEN)." };
  if (!opts.templateName) return { ok: false, error: "Informe o nome do template." };
  const payload = {
    messaging_product: "whatsapp",
    to: opts.to,
    type: "template",
    template: {
      name: opts.templateName,
      language: { code: opts.language ?? "pt_BR" },
      ...(opts.bodyParam !== undefined ? { components: [{ type: "body", parameters: [{ type: "text", text: opts.bodyParam }] }] } : {}),
    },
  };
  try {
    const res = await fetch(`${GRAPH}/${encodeURIComponent(opts.phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${opts.accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = data?.error;
      return { ok: false, error: `Meta (${res.status}): ${e?.message ?? "erro desconhecido"}${e?.code ? ` [código ${e.code}]` : ""}${e?.error_data?.details ? ` — ${e.error_data.details}` : ""}` };
    }
    return { ok: true, id: data?.messages?.[0]?.id };
  } catch (err) {
    return { ok: false, error: `Não foi possível falar com a Meta: ${(err as Error).message}` };
  }
}

export type EmailConfig = {
  provider: "resend" | "smtp";
  from: string;
  apiKey: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
};

export async function sendEmail(cfg: EmailConfig, msg: { to: string[]; subject: string; html: string; text: string }): Promise<SendResult> {
  if (!cfg.from) return { ok: false, error: "Informe o remetente (From)." };
  if (!msg.to.length) return { ok: false, error: "Nenhum destinatário de e-mail." };
  try {
    if (cfg.provider === "resend") {
      if (!cfg.apiKey) return { ok: false, error: "Nenhuma API Key do Resend configurada (nem a variável RESEND_API_KEY)." };
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: cfg.from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: `Resend (${res.status}): ${data?.message ?? data?.error ?? "erro desconhecido"}` };
      return { ok: true, id: data?.id };
    }
    if (!cfg.smtpHost) return { ok: false, error: "Informe o host SMTP." };
    const transport = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort || 587,
      secure: cfg.smtpSecure,
      auth: cfg.smtpUser ? { user: cfg.smtpUser, pass: cfg.smtpPass } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 20_000,
    });
    try {
      const info = await transport.sendMail({ from: cfg.from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text });
      return { ok: true, id: info.messageId };
    } finally {
      transport.close();
    }
  } catch (err) {
    return { ok: false, error: `Falha no envio de e-mail: ${(err as Error).message}` };
  }
}
