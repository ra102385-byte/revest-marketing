import type { Hono } from "hono";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { notificationSettings, type NotificationSections } from "../../db/schema.ts";
import { currentUser, EMAIL_RE, requireAdmin, str, type Env } from "./auth.ts";
import { emailConfigOf, loadSettings, NOTIFY_CATEGORIES, secret, whatsappToken, type Settings } from "./digest.ts";
import { sendEmail, sendWhatsAppTemplate, sendWhatsAppText, type EmailConfig } from "./mailer.ts";

const SECTION_KEYS: (keyof NotificationSections)[] = ["includeEvents", "includeEventMaterials", "includeLowStock", "includePendingReturns", "includeOverdueInspections"];
const CATEGORY_KEYS = NOTIFY_CATEGORIES.map((c) => c.key);

/** Nunca devolve token, API key nem senha: só se existem e de onde vêm (banco ou variável de ambiente). */
function adminView(s: Settings) {
  const token = whatsappToken(s);
  const key = secret(s.emailApiKey, "RESEND_API_KEY");
  const pass = secret(s.smtpPass, "SMTP_PASS");
  return {
    whatsappEnabled: s.whatsappEnabled,
    whatsappPhoneNumberId: s.whatsappPhoneNumberId,
    whatsappTemplateName: s.whatsappTemplateName,
    hasToken: token.source !== "none",
    tokenSource: token.source,
    whatsappRecipients: s.whatsappRecipients,
    emailEnabled: s.emailEnabled,
    emailProvider: s.emailProvider,
    emailFrom: s.emailFrom,
    hasEmailApiKey: key.source !== "none",
    emailApiKeySource: key.source,
    smtpHost: s.smtpHost,
    smtpPort: s.smtpPort,
    smtpSecure: s.smtpSecure,
    smtpUser: s.smtpUser,
    hasSmtpPass: pass.source !== "none",
    smtpPassSource: pass.source,
    emailRecipients: s.emailRecipients,
    enabledSections: s.enabledSections,
    enabledCategories: s.enabledCategories,
    scheduleDay: s.scheduleDay,
    scheduleHour: s.scheduleHour,
    lastSentAt: s.lastSentAt,
    lastEmailSentAt: s.lastEmailSentAt,
    lastWhatsappCount: s.lastWhatsappCount,
    lastEmailCount: s.lastEmailCount,
  };
}

const recipientList = (v: unknown, kind: "phone" | "email"): string[] | null => {
  if (!Array.isArray(v)) return null;
  const out = new Set<string>();
  for (const raw of v.slice(0, 100)) {
    const x = str(raw, 160).toLowerCase();
    if (!x) continue;
    if (/^user:\d+$/.test(x)) out.add(x);
    else if (kind === "phone") {
      const digits = x.replace(/\D/g, "");
      const full = digits.length <= 11 ? `55${digits}` : digits;
      if (full.length >= 12 && full.length <= 15) out.add(full);
    } else if (EMAIL_RE.test(x)) out.add(x);
  }
  return [...out];
};

export function notificationRoutes(app: Hono<Env>) {
  // Editor vê só se os canais estão ligados; nada de credenciais nem configuração.
  app.get("/notifications/settings", async (c) => {
    const s = await loadSettings();
    if (currentUser(c).role !== "admin") return c.json({ whatsappEnabled: s.whatsappEnabled, emailEnabled: s.emailEnabled });
    return c.json(adminView(s));
  });

  app.put("/notifications/settings", requireAdmin, async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const set: Partial<typeof notificationSettings.$inferInsert> = {};
    const bool = (k: string) => (typeof b[k] === "boolean" ? (b[k] as boolean) : undefined);

    const flags = { whatsappEnabled: bool("whatsappEnabled"), emailEnabled: bool("emailEnabled"), smtpSecure: bool("smtpSecure") };
    for (const [k, v] of Object.entries(flags)) if (v !== undefined) (set as any)[k] = v;

    if (b.whatsappPhoneNumberId !== undefined) {
      const pnid = str(b.whatsappPhoneNumberId, 60);
      if (pnid && !/^\d{5,30}$/.test(pnid)) return c.json({ error: "Phone Number ID inválido (informe apenas dígitos)." }, 400);
      set.whatsappPhoneNumberId = pnid;
    }
    if (b.whatsappTemplateName !== undefined) set.whatsappTemplateName = str(b.whatsappTemplateName, 100);
    if (b.emailFrom !== undefined) set.emailFrom = str(b.emailFrom, 200);
    if (b.smtpHost !== undefined) set.smtpHost = str(b.smtpHost, 200);
    if (b.smtpUser !== undefined) set.smtpUser = str(b.smtpUser, 200);
    if (b.emailProvider !== undefined) {
      if (b.emailProvider !== "resend" && b.emailProvider !== "smtp") return c.json({ error: "Provedor de e-mail inválido." }, 400);
      set.emailProvider = b.emailProvider;
    }
    if (b.smtpPort !== undefined) {
      const port = Number(b.smtpPort);
      if (!Number.isInteger(port) || port < 1 || port > 65535) return c.json({ error: "Porta SMTP inválida." }, 400);
      set.smtpPort = port;
    }
    // Segredos: vazio/omitido mantém o valor salvo.
    for (const [field, col, max] of [["whatsappAccessToken", "whatsappAccessToken", 600], ["emailApiKey", "emailApiKey", 300], ["smtpPass", "smtpPass", 300]] as const) {
      if (typeof b[field] === "string" && b[field].trim()) (set as any)[col] = b[field].trim().slice(0, max);
    }

    if (b.whatsappRecipients !== undefined) {
      const l = recipientList(b.whatsappRecipients, "phone");
      if (!l) return c.json({ error: "Lista de destinatários de WhatsApp inválida." }, 400);
      set.whatsappRecipients = l;
    }
    if (b.emailRecipients !== undefined) {
      const l = recipientList(b.emailRecipients, "email");
      if (!l) return c.json({ error: "Lista de destinatários de e-mail inválida." }, 400);
      set.emailRecipients = l;
    }
    if (b.enabledSections !== undefined) {
      const cur = (await loadSettings()).enabledSections;
      const next = { ...cur };
      for (const k of SECTION_KEYS) if (typeof b.enabledSections?.[k] === "boolean") next[k] = b.enabledSections[k];
      if (!next.includeEvents) next.includeEventMaterials = false; // materiais só existem dentro de eventos
      set.enabledSections = next;
    }
    if (b.enabledCategories !== undefined) {
      if (!Array.isArray(b.enabledCategories)) return c.json({ error: "Categorias inválidas." }, 400);
      set.enabledCategories = CATEGORY_KEYS.filter((k) => b.enabledCategories.includes(k));
    }
    if (b.scheduleDay !== undefined) {
      const d = Number(b.scheduleDay);
      if (!Number.isInteger(d) || d < 0 || d > 6) return c.json({ error: "Dia da semana inválido." }, 400);
      set.scheduleDay = d;
    }
    if (b.scheduleHour !== undefined) {
      const h = Number(b.scheduleHour);
      if (!Number.isInteger(h) || h < 0 || h > 23) return c.json({ error: "Horário inválido." }, 400);
      set.scheduleHour = h;
    }

    await loadSettings(); // garante a linha id = 1
    if (Object.keys(set).length) await db.update(notificationSettings).set(set).where(eq(notificationSettings.id, 1));
    return c.json(adminView(await loadSettings()));
  });

  /** Teste do WhatsApp: suporta texto livre (janela 24h) ou template; o que não vier cai no salvo/env. Não grava nada. */
  app.post("/notifications/test", requireAdmin, async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const to = str(b.testPhone, 30).replace(/\D/g, "");
    const full = to.length <= 11 ? `55${to}` : to;
    if (full.length < 12 || full.length > 15) {
      return c.json({ error: "Informe o número de destino com DDD (ex.: 5544991234567)." }, 400);
    }

    const s = await loadSettings();
    const overridePhoneId = str(b.phoneNumberId, 60);
    const phoneNumberId = overridePhoneId || s.whatsappPhoneNumberId;
    if (overridePhoneId && !/^\d{5,30}$/.test(overridePhoneId)) {
      return c.json({ error: "Phone Number ID inválido (informe apenas dígitos)." }, 400);
    }
    const providedToken = str(b.accessToken, 600);
    // Segurança: não reutiliza o token salvo quando o cliente troca o Phone Number ID no teste.
    if (overridePhoneId && overridePhoneId !== s.whatsappPhoneNumberId && !providedToken) {
      return c.json({ error: "Ao testar um Phone Number ID diferente do salvo, informe também o Access Token." }, 400);
    }
    const accessToken = providedToken || whatsappToken(s).value;
    if (!phoneNumberId || !accessToken) {
      return c.json({ error: "Informe Phone Number ID e Access Token (ou salve em Produção)." }, 400);
    }

    const customText = str(b.customText ?? b.message, 1024).trim();
    if (customText) {
      const textRes = await sendWhatsAppText({ phoneNumberId, accessToken, to: full, body: customText });
      if (!textRes.ok) return c.json({ error: textRes.error }, 502);
      return c.json({ ok: true, messageId: textRes.id ?? null, mode: "text" });
    }

    const templateName = str(b.templateName, 100) || s.whatsappTemplateName || "hello_world";
    const result = await sendWhatsAppTemplate({
      phoneNumberId,
      accessToken,
      to: full,
      templateName,
      // hello_world não tem variáveis e só existe em en_US; os demais levam uma variável de corpo.
      ...(templateName === "hello_world"
        ? { language: "en_US" }
        : { bodyParam: "Teste do sistema Grupo Revest: se você recebeu esta mensagem, o WhatsApp está configurado." }),
    });
    if (!result.ok) return c.json({ error: result.error }, 502);
    return c.json({ ok: true, messageId: result.id ?? null, mode: "template" });
  });

  app.post("/notifications/test-email", requireAdmin, async (c) => {
    const b = await c.req.json().catch(() => ({}));
    const to = str(b.testEmail, 160).toLowerCase();
    if (!EMAIL_RE.test(to)) return c.json({ error: "Informe um e-mail de teste válido." }, 400);
    const s = await loadSettings();
    const saved = emailConfigOf(s);
    const overrideHost = str(b.smtpHost, 200);
    const overrideUser = str(b.smtpUser, 200);
    const overrideProvider = b.provider === "smtp" || b.provider === "resend" ? b.provider : saved.provider;
    const providedApiKey = str(b.apiKey, 300);
    const providedSmtpPass = str(b.smtpPass, 300);
    // Segurança: não envia credenciais salvas para outro servidor/provedor/usuário no teste.
    const hostChanged = !!overrideHost && overrideHost !== saved.smtpHost;
    const userChanged = !!overrideUser && overrideUser !== saved.smtpUser;
    if (overrideProvider === "smtp" && (hostChanged || userChanged) && !providedSmtpPass) {
      return c.json({ error: "Ao testar um servidor ou usuário SMTP diferente do salvo, informe também a senha SMTP." }, 400);
    }
    if (overrideProvider === "resend" && saved.provider !== "resend" && !providedApiKey) {
      return c.json({ error: "Informe a API Key do Resend para testar este provedor." }, 400);
    }
    const cfg: EmailConfig = {
      provider: overrideProvider,
      from: str(b.from, 200) || saved.from,
      apiKey: providedApiKey || (overrideProvider === saved.provider ? saved.apiKey : ""),
      smtpHost: overrideHost || saved.smtpHost,
      smtpPort: Number.isInteger(Number(b.smtpPort)) && Number(b.smtpPort) > 0 && Number(b.smtpPort) <= 65535 ? Number(b.smtpPort) : saved.smtpPort,
      smtpSecure: typeof b.smtpSecure === "boolean" ? b.smtpSecure : saved.smtpSecure,
      smtpUser: overrideUser || saved.smtpUser,
      smtpPass: providedSmtpPass || (!hostChanged && !userChanged ? saved.smtpPass : ""),
    };
    const result = await sendEmail(cfg, {
      to: [to],
      subject: "Teste de e-mail — Grupo Revest",
      html: "<p>Se você recebeu este e-mail, a configuração de envio do sistema do <b>Grupo Revest</b> está funcionando.</p>",
      text: "Se você recebeu este e-mail, a configuração de envio do sistema do Grupo Revest está funcionando.",
    });
    if (!result.ok) return c.json({ error: result.error }, 502);
    return c.json({ ok: true, id: result.id ?? null });
  });
}
