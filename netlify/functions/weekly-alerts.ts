import type { Config } from "@netlify/functions";
import { eq } from "drizzle-orm";
import { db } from "../../db/index.ts";
import { notificationSettings } from "../../db/schema.ts";
import { buildDigest, emailConfigOf, emailContent, loadSettings, resolveRecipients, whatsappSummary, whatsappToken } from "../server/digest.ts";
import { sendEmail, sendWhatsAppTemplate } from "../server/mailer.ts";

/**
 * Resumo semanal de pendências (WhatsApp e/ou e-mail). A Netlify só aceita o cron fixo no código, então a função dispara
 * a cada hora e só age quando o dia/horário (fuso de Brasília) é o configurado na aba Notificações. Fora do horário ela
 * faz uma única leitura da linha de configuração e encerra. Para gastar ainda menos, troque o cron por um fixo
 * (ex.: "0 11 * * 1" = segunda, 08:00 em Brasília) — nesse caso dia/horário da tela deixam de valer.
 */
export const config: Config = { schedule: "0 * * * *" };

const sentRecently = (d: Date | null) => !!d && Date.now() - d.getTime() < 20 * 3_600_000; // evita duplicar se o cron repetir

function nowBr() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", hour12: false }).formatToParts(new Date());
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  return { day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd), hour };
}

export default async function handler() {
  const s = await loadSettings();
  if (!s.whatsappEnabled && !s.emailEnabled) return new Response("Canais desativados.");

  const now = nowBr();
  if (now.day !== s.scheduleDay || now.hour !== s.scheduleHour) return new Response("Fora do dia/horário configurado.");

  const wantWpp = s.whatsappEnabled && !sentRecently(s.lastSentAt);
  const wantMail = s.emailEnabled && !sentRecently(s.lastEmailSentAt);
  if (!wantWpp && !wantMail) return new Response("Já enviado nesta janela.");

  const sections = Object.values(s.enabledSections);
  if (!sections.some(Boolean)) return new Response("Nenhum bloco habilitado.");

  // Dados dos blocos habilitados, montados uma única vez para os dois canais.
  const digest = await buildDigest(s);
  if (!digest.hasContent) return new Response("Nada a avisar nesta semana.");
  const { phones, emails } = await resolveRecipients(s);
  const log: string[] = [];

  if (wantWpp && phones.length) {
    const token = whatsappToken(s).value;
    if (!s.whatsappPhoneNumberId || !s.whatsappTemplateName || !token) {
      console.error("WhatsApp habilitado, mas faltam Phone Number ID, template ou Access Token.");
      log.push("WhatsApp ignorado (configuração incompleta)");
    } else {
      const body = whatsappSummary(digest); // respeita o limite de 1.024 caracteres do corpo do template
      let sent = 0;
      const failed: string[] = [];
      for (const to of phones) {
        const r = await sendWhatsAppTemplate({ phoneNumberId: s.whatsappPhoneNumberId, accessToken: token, to, templateName: s.whatsappTemplateName, bodyParam: body });
        if (r.ok) sent++;
        else {
          failed.push(to.slice(0, 4) + "…");
          console.error(`WhatsApp para ${to.slice(0, 4)}…: ${r.error}`);
        }
      }
      if (sent > 0 && failed.length === 0) {
        await db.update(notificationSettings).set({ lastSentAt: new Date(), lastWhatsappCount: sent }).where(eq(notificationSettings.id, 1));
      } else if (sent > 0) {
        await db.update(notificationSettings).set({ lastWhatsappCount: sent }).where(eq(notificationSettings.id, 1));
        console.error(`WhatsApp com falha parcial (${sent}/${phones.length}); falharam: ${failed.join(", ")}`);
      }
      log.push(`WhatsApp ${sent}/${phones.length}`);
    }
  }

  if (wantMail && emails.length) {
    const cfg = emailConfigOf(s);
    const missingCfg = !cfg.from || (cfg.provider === "resend" ? !cfg.apiKey : !cfg.smtpHost);
    if (missingCfg) {
      console.error("E-mail habilitado, mas a configuração de remetente/provedor está incompleta.");
      log.push("E-mail ignorado (configuração incompleta)");
    } else {
      const content = emailContent(digest, s); // HTML completo, sem corte
      let sent = 0;
      const failed: string[] = [];
      for (const to of emails) {
        const r = await sendEmail(cfg, { to: [to], ...content }); // um e-mail por pessoa: ninguém vê o endereço dos outros
        if (r.ok) sent++;
        else {
          failed.push(to);
          console.error(`E-mail para ${to}: ${r.error}`);
        }
      }
      if (sent > 0 && failed.length === 0) {
        await db.update(notificationSettings).set({ lastEmailSentAt: new Date(), lastEmailCount: sent }).where(eq(notificationSettings.id, 1));
      } else if (sent > 0) {
        await db.update(notificationSettings).set({ lastEmailCount: sent }).where(eq(notificationSettings.id, 1));
        console.error(`E-mail com falha parcial (${sent}/${emails.length}); falharam: ${failed.join(", ")}`);
      }
      log.push(`E-mail ${sent}/${emails.length}`);
    }
  }
  return new Response(log.join(" · ") || "Sem destinatários.");
}
