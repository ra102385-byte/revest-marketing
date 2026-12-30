import { useEffect, useImperativeHandle, useState } from "react";
import { Check, ChevronDown, Plus, Send, X } from "lucide-react";
import { api, type AppUser, type NotificationSections, type NotificationSettings, type NotificationSettingsInput, type SecretSource } from "../../api";
import { formatDateTime, formatPhone } from "../../lib";
import { useToast } from "../toast";
import { ErrorState } from "../ui";
import type { TabProps } from "./types";

const DAYS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const BUSINESS_DAYS = [1, 2, 3, 4, 5]; // segunda a sexta (08h–18h BRT no cron)
const BUSINESS_HOURS = Array.from({ length: 11 }, (_, i) => i + 8); // 08h às 18h BRT
const CATEGORIES = [
  { key: "brindes", label: "Brindes" },
  { key: "comunicacao_visual", label: "Comunicação visual" },
  { key: "consumiveis", label: "Consumíveis" },
  { key: "estruturas", label: "Estruturas" },
  { key: "ferramentas", label: "Ferramentas" },
  { key: "materiais", label: "Materiais de MKT" },
  { key: "plotagens", label: "Plotagens" },
];
const SECTION_ROWS: { key: keyof NotificationSections; label: string; sub?: boolean }[] = [
  { key: "includeEvents", label: "Eventos e atividades cadastrados na semana" },
  { key: "includeEventMaterials", label: "Listar os materiais reservados dentro de cada evento", sub: true },
  { key: "includeLowStock", label: "Itens sem estoque ou com baixo estoque" },
  { key: "includePendingReturns", label: "Itens que precisam retornar do evento / desmontar (destacando atrasados)" },
  { key: "includeOverdueInspections", label: "Vistorias vencidas (conforme prazo de cada seção)" },
];

/** Marcas simples em SVG inline (o lucide não traz logotipos de marca). Ficam sobre um "azulejo" branco para ter contraste em qualquer tema. */
function WhatsAppLogo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#25D366" d="M12 2.2a9.8 9.8 0 0 0-8.4 14.8L2.3 21.8l4.9-1.3A9.8 9.8 0 1 0 12 2.2z" />
      <path fill="#fff" d="M8.7 7.3c.2-.4.5-.4.7-.4h.5c.2 0 .4 0 .5.4l.7 1.7c.1.2 0 .4-.1.6l-.5.6c-.1.2-.2.3-.1.5.4.8 1.5 2 2.7 2.6.2.1.4.1.5-.1l.7-.8c.2-.2.3-.2.5-.1l1.7.8c.2.1.3.2.3.4 0 .5-.3 1.2-.9 1.6-.6.4-1.4.5-2.3.2-2.7-.9-4.7-3-5.6-5.1-.4-.9-.1-1.8.2-2.4z" />
    </svg>
  );
}
function GmailLogo({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="#4285F4" d="M2 6.2 7 9.9V20H3.5A1.5 1.5 0 0 1 2 18.5z" />
      <path fill="#34A853" d="M22 6.2 17 9.9V20h3.5a1.5 1.5 0 0 0 1.5-1.5z" />
      <path fill="#EA4335" d="M2 6.2v-.7A1.5 1.5 0 0 1 3.5 4h.7L12 9.9 19.8 4h.7A1.5 1.5 0 0 1 22 5.5v.7L12 13.7z" />
    </svg>
  );
}

type Full = NotificationSettings;
type ProviderTab = "whatsapp" | "email";
const userToken = (id: number) => `user:${id}`;
const sourceLabel = (s: SecretSource) => (s === "db" ? "salvo no sistema" : s === "env" ? "configurado no servidor" : "não configurado");

/** Notificações (global, só administrador): canais, destinatários, conteúdo do resumo e provedores. */
export function NotificationsTab({ ref, onBusy }: TabProps) {
  const toast = useToast();
  const [saved, setSaved] = useState<Full | null>(null);
  const [draft, setDraft] = useState<Full | null>(null);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [error, setError] = useState("");
  // Segredos digitados: ficam só aqui; vazio mantém o salvo no banco.
  const [token, setToken] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [open, setOpen] = useState(false);
  const [providerTab, setProviderTab] = useState<ProviderTab>("whatsapp");
  const [extra, setExtra] = useState<{ open: boolean; value: string }>({ open: false, value: "" });

  const load = () => {
    setError("");
    Promise.all([api.notificationSettings(), api.listUsers()])
      .then(([s, u]) => {
        const full = s as Full;
        setSaved(full);
        setDraft(full);
        setUsers(u);
      })
      .catch((e) => setError(e.message));
  };
  useEffect(load, []);

  useImperativeHandle(ref, () => ({
    isDirty: () =>
      !!draft &&
      !!saved &&
      (JSON.stringify(draft) !== JSON.stringify(saved) || !!token.trim() || !!apiKey.trim() || !!smtpPass.trim()),
    async save() {
      if (!draft) return false;
      onBusy(true);
      try {
        const input: NotificationSettingsInput = {
          whatsappEnabled: draft.whatsappEnabled,
          whatsappPhoneNumberId: draft.whatsappPhoneNumberId,
          whatsappTemplateName: draft.whatsappTemplateName,
          whatsappRecipients: draft.whatsappRecipients,
          emailEnabled: draft.emailEnabled,
          emailProvider: draft.emailProvider,
          emailFrom: draft.emailFrom,
          smtpHost: draft.smtpHost,
          smtpPort: draft.smtpPort,
          smtpSecure: draft.smtpSecure,
          smtpUser: draft.smtpUser,
          emailRecipients: draft.emailRecipients,
          enabledSections: draft.enabledSections,
          enabledCategories: draft.enabledCategories,
          scheduleDay: draft.scheduleDay,
          scheduleHour: draft.scheduleHour,
          ...(token.trim() ? { whatsappAccessToken: token.trim() } : {}),
          ...(apiKey.trim() ? { emailApiKey: apiKey.trim() } : {}),
          ...(smtpPass.trim() ? { smtpPass: smtpPass.trim() } : {}),
        };
        const next = await api.saveNotificationSettings(input);
        setSaved(next);
        setDraft(next);
        setToken("");
        setApiKey("");
        setSmtpPass("");
        toast("Configurações de notificações salvas.");
        return true;
      } catch (err) {
        toast((err as Error).message, "error");
        return false;
      } finally {
        onBusy(false);
      }
    },
  }));

  if (error) return <ErrorState message={error} onRetry={load} title="Não foi possível carregar as notificações" />;
  if (!draft || !saved) return <div className="st-pane"><p className="st-muted">Carregando…</p></div>;

  const set = <K extends keyof Full>(k: K, v: Full[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const toggleRecipient = (key: "whatsappRecipients" | "emailRecipients", recipientToken: string, on: boolean) =>
    set(key, on ? [...new Set([...draft[key], recipientToken])] : draft[key].filter((x) => x !== recipientToken));
  const sections = draft.enabledSections;
  const setSection = (k: keyof NotificationSections, v: boolean) => {
    const next = { ...sections, [k]: v };
    if (k === "includeEvents" && !v) next.includeEventMaterials = false;
    set("enabledSections", next);
  };
  const toggleCategory = (k: string) => set("enabledCategories", draft.enabledCategories.includes(k) ? draft.enabledCategories.filter((x) => x !== k) : [...draft.enabledCategories, k]);

  const extrasW = draft.whatsappRecipients.filter((r) => !r.startsWith("user:"));
  const extrasE = draft.emailRecipients.filter((r) => !r.startsWith("user:"));

  function addExtra() {
    const v = extra.value.trim();
    if (!v) return;
    if (v.includes("@")) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return toast("E-mail inválido.", "error");
      toggleRecipient("emailRecipients", v.toLowerCase(), true);
    } else {
      const digits = v.replace(/\D/g, "");
      const full = digits.length <= 11 ? `55${digits}` : digits;
      if (full.length < 12 || full.length > 15) return toast("Número inválido. Use DDI+DDD+número, ex.: 5544991234567.", "error");
      toggleRecipient("whatsappRecipients", full, true);
    }
    setExtra({ open: false, value: "" });
  }

  const whatsappConfigured = saved.hasToken && !!saved.whatsappPhoneNumberId && !!saved.whatsappTemplateName;
  const emailConfigured =
    draft.emailProvider === "smtp"
      ? !!draft.smtpHost && !!draft.emailFrom && (saved.hasSmtpPass || !!smtpPass.trim())
      : !!draft.emailFrom && (saved.hasEmailApiKey || !!apiKey.trim());
  const configured = whatsappConfigured || emailConfigured;

  const lastLine = [
    saved.lastSentAt && `Wpp: ${saved.lastWhatsappCount} enviado${saved.lastWhatsappCount === 1 ? "" : "s"} em ${formatDateTime(saved.lastSentAt)}`,
    saved.lastEmailSentAt && `E-mail: ${saved.lastEmailCount} enviado${saved.lastEmailCount === 1 ? "" : "s"} em ${formatDateTime(saved.lastEmailSentAt)}`,
  ].filter(Boolean) as string[];

  return (
    <div className="st-pane">
      <p className="st-lead">Configuração global de alertas e resumo semanal de pendências — exclusivo para administradores</p>

      {/* ---------- Canais ativos & agendamento ---------- */}
      <section className="st-card">
        <h3 className="st-h">Canais Ativos & Agendamento</h3>
        <div className="st-channels">
          <div className="st-switches">
            <label className="st-switch-row st-switch-compact">
              <input type="checkbox" className="st-switch" checked={draft.whatsappEnabled} onChange={(e) => set("whatsappEnabled", e.target.checked)} />
              <b>WhatsApp (oficial)</b>
            </label>
            <label className="st-switch-row st-switch-compact">
              <input type="checkbox" className="st-switch" checked={draft.emailEnabled} onChange={(e) => set("emailEnabled", e.target.checked)} />
              <b>E-mail</b>
            </label>
          </div>
          <label className="st-field">
            <span>Dia de envio:</span>
            <select className="input" value={draft.scheduleDay} onChange={(e) => set("scheduleDay", Number(e.target.value))}>
              {!BUSINESS_DAYS.includes(draft.scheduleDay) && (
                <option value={draft.scheduleDay} disabled>
                  {DAYS[draft.scheduleDay] ?? `Dia ${draft.scheduleDay}`} (fora do expediente)
                </option>
              )}
              {BUSINESS_DAYS.map((i) => (
                <option key={DAYS[i]} value={i}>
                  {DAYS[i]}
                </option>
              ))}
            </select>
          </label>
          <label className="st-field">
            <span>Horário:</span>
            <select className="input" value={draft.scheduleHour} onChange={(e) => set("scheduleHour", Number(e.target.value))}>
              {!BUSINESS_HOURS.includes(draft.scheduleHour) && (
                <option value={draft.scheduleHour} disabled>
                  {String(draft.scheduleHour).padStart(2, "0")}:00 (fora do expediente)
                </option>
              )}
              {BUSINESS_HOURS.map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="st-hint">Horário de Brasília (segunda a sexta, 08h–18h). O envio roda de hora em hora nesse expediente e só dispara no dia e hora escolhidos.</p>
        {lastLine.length > 0 && (
          <p className="st-last">
            <Check size={13} aria-hidden /> Último envio: {lastLine.join(" • ")}
          </p>
        )}
      </section>

      {/* ---------- Destinatários ---------- */}
      <section className="st-card">
        <h3 className="st-h">Quem receberá o resumo semanal?</h3>
        <p className="st-hint">Selecione os destinatários e os canais de envio. Telefone e e-mail vêm do cadastro em Usuários.</p>
        <ul className="st-recipients">
          {users.map((u) => {
            const t = userToken(u.id);
            const hasPhone = !!u.phone;
            const hasMail = !!u.email;
            return (
              <li key={u.id}>
                <span className="st-rec-name">
                  <b>{u.name}</b>
                  <small className="st-muted">
                    {[u.email, u.phone ? formatPhone(u.phone) : ""].filter(Boolean).join(" / ") || "sem telefone nem e-mail"}
                  </small>
                </span>
                <label className={`st-check-inline ${hasPhone ? "" : "is-off"}`}>
                  <input type="checkbox" disabled={!hasPhone} checked={hasPhone && draft.whatsappRecipients.includes(t)} onChange={(e) => toggleRecipient("whatsappRecipients", t, e.target.checked)} />
                  {hasPhone ? "WhatsApp" : "WhatsApp (desabilitado)"}
                  {!hasPhone && <small>sem telefone</small>}
                </label>
                <label className={`st-check-inline ${hasMail ? "" : "is-off"}`}>
                  <input type="checkbox" disabled={!hasMail} checked={hasMail && draft.emailRecipients.includes(t)} onChange={(e) => toggleRecipient("emailRecipients", t, e.target.checked)} />
                  {hasMail ? "E-mail" : "E-mail (desabilitado)"}
                  {!hasMail && <small>sem e-mail</small>}
                </label>
              </li>
            );
          })}
        </ul>

        {(extrasW.length > 0 || extrasE.length > 0) && (
          <div className="st-chips">
            {extrasW.map((n) => (
              <span key={`w${n}`} className="st-chip">
                Wpp {formatPhone(n)}
                <button type="button" onClick={() => toggleRecipient("whatsappRecipients", n, false)} aria-label={`Remover ${n}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
            {extrasE.map((n) => (
              <span key={`e${n}`} className="st-chip">
                {n}
                <button type="button" onClick={() => toggleRecipient("emailRecipients", n, false)} aria-label={`Remover ${n}`}>
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        {extra.open ? (
          <div className="st-extra">
            <input className="input" autoFocus value={extra.value} onChange={(e) => setExtra({ open: true, value: e.target.value })} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addExtra())} placeholder="55449… ou nome@empresa.com" aria-label="Número ou e-mail avulso" />
            <button type="button" className="btn btn-primary btn-sm" onClick={addExtra}>
              Adicionar
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setExtra({ open: false, value: "" })}>
              Cancelar
            </button>
          </div>
        ) : (
          <button type="button" className="st-dashed" onClick={() => setExtra({ open: true, value: "" })}>
            <Plus size={14} /> Adicionar número/e-mail avulso
          </button>
        )}
      </section>

      {/* ---------- Conteúdo ---------- */}
      <section className="st-card">
        <h3 className="st-h">Conteúdo do Resumo</h3>
        <p className="st-hint">O que incluir no resumo?</p>
        <div className="st-checks">
          {SECTION_ROWS.map((r) => (
            <label key={r.key} className={`st-check ${r.sub ? "is-sub" : ""} ${r.sub && !sections.includeEvents ? "is-off" : ""}`}>
              <input type="checkbox" checked={sections[r.key]} disabled={r.sub && !sections.includeEvents} onChange={(e) => setSection(r.key, e.target.checked)} />
              {r.label}
            </label>
          ))}
        </div>
        <h4 className="st-h4">Categorias do inventário</h4>
        <div className="st-chips st-cats">
          {CATEGORIES.map((c) => {
            const on = draft.enabledCategories.includes(c.key);
            return (
              <button key={c.key} type="button" className={`st-cat ${on ? "is-on" : ""}`} aria-pressed={on} onClick={() => toggleCategory(c.key)}>
                {on && <Check size={12} strokeWidth={3} />}
                {c.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* ---------- Provedores (sub-abas isoladas) ---------- */}
      <section className="st-card st-accordion">
        <button type="button" className="st-acc-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <ChevronDown size={16} className={`st-acc-chev ${open ? "is-open" : ""}`} aria-hidden />
          <span className="st-acc-text">
            <b>
              Configurações de envio (WhatsApp e E-mail){configured ? " — configurado" : " — pendente"}
              <i className={`st-dot ${configured ? "is-ok" : "is-warn"}`} aria-hidden />
            </b>
            <small>Clique para alternar entre WhatsApp e E-mail, editar credenciais ou enviar teste</small>
          </span>
        </button>

        {open && (
          <div className="st-acc-body">
            <div className="notif-subtabs" role="tablist" aria-label="Provedores de notificação">
              <button
                type="button"
                role="tab"
                aria-selected={providerTab === "whatsapp"}
                className={`notif-subtab ${providerTab === "whatsapp" ? "is-active" : ""}`}
                onClick={() => setProviderTab("whatsapp")}
              >
                <span className="notif-logo">
                  <WhatsAppLogo />
                </span>
                <span className="notif-subtab-body">
                  <span className="notif-subtab-name">WhatsApp</span>
                  <span className="notif-subtab-sub">Envio oficial</span>
                </span>
                <span className={`notif-state ${whatsappConfigured ? "is-ok" : "is-warn"}`}>
                  <i className="st-dot" aria-hidden />
                  {whatsappConfigured ? "Configurado" : "Pendente"}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={providerTab === "email"}
                className={`notif-subtab ${providerTab === "email" ? "is-active" : ""}`}
                onClick={() => setProviderTab("email")}
              >
                <span className="notif-logo">
                  <GmailLogo />
                </span>
                <span className="notif-subtab-body">
                  <span className="notif-subtab-name">E-mail</span>
                  <span className="notif-subtab-sub">Envio por e-mail</span>
                </span>
                <span className={`notif-state ${emailConfigured ? "is-ok" : "is-warn"}`}>
                  <i className="st-dot" aria-hidden />
                  {emailConfigured ? "Configurado" : "Pendente"}
                </span>
              </button>
            </div>

            {providerTab === "whatsapp" ? (
              <WhatsappBlock draft={draft} saved={saved} set={set} token={token} setToken={setToken} />
            ) : (
              <EmailBlock draft={draft} saved={saved} set={set} apiKey={apiKey} setApiKey={setApiKey} smtpPass={smtpPass} setSmtpPass={setSmtpPass} />
            )}
          </div>
        )}
      </section>
    </div>
  );
}

type BlockProps = { draft: Full; saved: Full; set: <K extends keyof Full>(k: K, v: Full[K]) => void };

function SecretField({ label, value, onChange, has, source, hint }: { label: string; value: string; onChange: (v: string) => void; has: boolean; source: SecretSource; hint?: string }) {
  return (
    <label className="st-field">
      <span>{label}</span>
      <input className="input" type="password" autoComplete="new-password" value={value} onChange={(e) => onChange(e.target.value)} placeholder={has ? "•••••••• (deixe vazio para manter o atual)" : "Cole aqui"} />
      <small className={has ? "st-ok" : "st-muted"}>
        {has ? <><Check size={12} aria-hidden /> Salvo — {sourceLabel(source)}. Deixar vazio mantém o atual.</> : hint ?? "Nenhum valor configurado."}
      </small>
    </label>
  );
}

function WhatsappBlock({ draft, set, saved, token, setToken }: BlockProps & { token: string; setToken: (v: string) => void }) {
  const toast = useToast();
  const [t, setT] = useState({ phoneNumberId: "", templateName: "hello_world", accessToken: "", testPhone: "", customText: "" });
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      const trimmedText = t.customText.trim();
      await (api.testWhatsapp as (body: Record<string, unknown>) => Promise<unknown>)({
        testPhone: t.testPhone,
        phoneNumberId: t.phoneNumberId.trim() || undefined,
        templateName: t.templateName.trim() || undefined,
        accessToken: t.accessToken.trim() || undefined,
        ...(trimmedText ? { customText: trimmedText } : {}),
      });
      toast(trimmedText ? "Mensagem de texto livre enviada pela Meta." : "Mensagem de teste (template) enviada pela Meta.");
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }

  return (
    <div className="notif-panel">
      <div className="notif-card">
        <h4 className="st-h4">Configuração de envio — WhatsApp</h4>
        <div className="st-grid">
          <label className="st-field">
            <span>ID do número (WhatsApp)</span>
            <input className="input" value={draft.whatsappPhoneNumberId} onChange={(e) => set("whatsappPhoneNumberId", e.target.value)} inputMode="numeric" />
          </label>
          <label className="st-field">
            <span>Nome do modelo (template)</span>
            <input className="input" value={draft.whatsappTemplateName} onChange={(e) => set("whatsappTemplateName", e.target.value)} placeholder="resumo_pendencias_semanal" />
          </label>
          <SecretField label="Token de acesso" value={token} onChange={setToken} has={saved.hasToken} source={saved.tokenSource} hint="Nenhum token salvo ou configurado no servidor." />
        </div>
        <p className="st-hint">O modelo deve ter uma variável no corpo ({"{{1}}"}); o resumo é limitado a 1.024 caracteres (com “e mais X” quando exceder).</p>
      </div>

      <div className="notif-card notif-card--sandbox">
        <h5 className="st-h5">Envio de teste — não altera as configurações salvas</h5>
        <div className="st-grid">
          <label className="st-field">
            <span>ID do número de teste</span>
            <input className="input" value={t.phoneNumberId} onChange={(e) => setT({ ...t, phoneNumberId: e.target.value })} placeholder="Vazio = usa o salvo" />
          </label>
          <label className="st-field">
            <span>Nome do modelo de teste</span>
            <input className="input" value={t.templateName} onChange={(e) => setT({ ...t, templateName: e.target.value })} />
          </label>
          <label className="st-field">
            <span>Token de acesso temporário (opcional)</span>
            <input className="input" type="password" autoComplete="new-password" value={t.accessToken} onChange={(e) => setT({ ...t, accessToken: e.target.value })} placeholder="Vazio = usa o salvo" />
          </label>
          <label className="st-field">
            <span>Número de destino</span>
            <input className="input" value={t.testPhone} onChange={(e) => setT({ ...t, testPhone: e.target.value })} inputMode="tel" placeholder="5544991234567" />
          </label>
          <label className="st-field" style={{ gridColumn: "1 / -1" }}>
            <span>Mensagem livre de teste (opcional — exige janela de 24h)</span>
            <textarea
              className="input"
              rows={2}
              maxLength={1024}
              value={t.customText}
              onChange={(e) => setT({ ...t, customText: e.target.value })}
              placeholder="Deixe vazio para enviar o template; preencha para testar texto livre."
            />
          </label>
        </div>
        <button type="button" className="btn btn-dark btn-sm" onClick={send} disabled={busy || !t.testPhone.trim()}>
          <Send size={14} /> {busy ? "Enviando…" : "Enviar teste agora"}
        </button>
      </div>
    </div>
  );
}

function EmailBlock({ draft, set, saved, apiKey, setApiKey, smtpPass, setSmtpPass }: BlockProps & { apiKey: string; setApiKey: (v: string) => void; smtpPass: string; setSmtpPass: (v: string) => void }) {
  const toast = useToast();
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    try {
      // Usa o que está na tela (mesmo sem salvar); segredos vazios caem no salvo/variável de ambiente.
      await api.testEmail({
        testEmail: to,
        provider: draft.emailProvider,
        from: draft.emailFrom || undefined,
        apiKey: apiKey.trim() || undefined,
        smtpHost: draft.smtpHost || undefined,
        smtpPort: draft.smtpPort,
        smtpSecure: draft.smtpSecure,
        smtpUser: draft.smtpUser || undefined,
        smtpPass: smtpPass.trim() || undefined,
      });
      toast("E-mail de teste enviado.");
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }

  return (
    <div className="notif-panel">
      <div className="notif-card">
        <h4 className="st-h4">Configuração de envio — E-mail</h4>
        <div className="st-grid">
          <label className="st-field">
            <span>Provedor</span>
            <select className="input" value={draft.emailProvider} onChange={(e) => set("emailProvider", e.target.value as "resend" | "smtp")}>
              <option value="resend">Resend</option>
              <option value="smtp">SMTP</option>
            </select>
          </label>
          <label className="st-field">
            <span>Remetente</span>
            <input className="input" value={draft.emailFrom} onChange={(e) => set("emailFrom", e.target.value)} placeholder="Grupo Revest <alertas@seudominio.com>" />
          </label>
          {draft.emailProvider === "resend" ? (
            <SecretField label="Chave da API" value={apiKey} onChange={setApiKey} has={saved.hasEmailApiKey} source={saved.emailApiKeySource} hint="Nenhuma chave salva ou configurada no servidor." />
          ) : (
            <>
              <label className="st-field">
                <span>Servidor (host)</span>
                <input className="input" value={draft.smtpHost} onChange={(e) => set("smtpHost", e.target.value)} placeholder="smtp.gmail.com" />
              </label>
              <label className="st-field">
                <span>Porta</span>
                <input className="input" type="number" min={1} max={65535} value={draft.smtpPort} onChange={(e) => set("smtpPort", Number(e.target.value))} />
              </label>
              <label className="st-check st-check-field">
                <input type="checkbox" checked={draft.smtpSecure} onChange={(e) => set("smtpSecure", e.target.checked)} />
                Conexão segura TLS/SSL (porta 465)
              </label>
              <label className="st-field">
                <span>Usuário</span>
                <input className="input" value={draft.smtpUser} onChange={(e) => set("smtpUser", e.target.value)} autoComplete="off" />
              </label>
              <SecretField label="Senha / Senha de App" value={smtpPass} onChange={setSmtpPass} has={saved.hasSmtpPass} source={saved.smtpPassSource} hint="Nenhuma senha salva ou configurada no servidor." />
            </>
          )}
        </div>
      </div>

      <div className="notif-card notif-card--sandbox">
        <h5 className="st-h5">Envio de teste — não altera as configurações salvas</h5>
        <div className="st-extra">
          <input className="input" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="E-mail para teste" aria-label="E-mail para teste" />
          <button type="button" className="btn btn-dark btn-sm" onClick={send} disabled={busy || !to.trim()}>
            <Send size={14} /> {busy ? "Enviando…" : "Enviar e-mail de teste"}
          </button>
        </div>
      </div>
    </div>
  );
}