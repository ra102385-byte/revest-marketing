import { useEffect, useState, type FormEvent } from "react";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { api, type Activity, type ActivityType, type AppUser, type AuditEntry, type Recurrence } from "../api";
import { brDate, isDone, MONTHS, PALETTE } from "../calendar-lib";
import { formatDateTime } from "../lib";
import { Field, Modal } from "./ui";

/* ---------- Atividade ---------- */

export function ActivityForm({
  activity,
  initialDate,
  occurrence,
  types,
  stores,
  people,
  onClose,
  onSaved,
}: {
  activity?: Activity;
  initialDate: string;
  /** Dia em que a atividade foi aberta (vale para marcar "concluída" de aniversários anuais). */
  occurrence: string;
  types: ActivityType[];
  stores: string[];
  people: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [title, setTitle] = useState(activity?.title ?? "");
  const [typeId, setTypeId] = useState<number | "">(activity?.typeId ?? types.find((t) => t.name === "Atividades")?.id ?? types[0]?.id ?? "");
  const [date, setDate] = useState(activity?.date ?? initialDate);
  const [endDate, setEndDate] = useState(activity?.endDate ?? "");
  const [recurrence, setRecurrence] = useState<Recurrence>(activity?.recurrence ?? "none");
  const [selStores, setSelStores] = useState<string[]>(activity?.stores ?? []);
  const [selPeople, setSelPeople] = useState<string[]>(activity?.responsibles ?? []);
  const [newPerson, setNewPerson] = useState("");
  const [notes, setNotes] = useState(activity?.notes ?? "");
  const [done, setDone] = useState(activity ? isDone(activity, occurrence) : false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const allPeople = [...new Set([...people, ...selPeople])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  function addPerson() {
    const n = newPerson.trim();
    if (n && !selPeople.includes(n)) setSelPeople([...selPeople, n]);
    setNewPerson("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const input = { title, typeId: Number(typeId), date, endDate: endDate || null, recurrence, stores: selStores, responsibles: selPeople, notes };
      if (activity) {
        await api.updateActivity(activity.id, input);
        if (done !== isDone(activity, occurrence)) await api.setActivityDone(activity.id, occurrence, done);
        onSaved("Atividade atualizada.");
      } else {
        const created = await api.createActivity(input);
        if (done) await api.setActivityDone(created.id, date, true);
        onSaved("Atividade criada.");
      }
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  async function remove() {
    if (!activity || !confirm(`Excluir "${activity.title}"${activity.recurrence === "yearly" ? " (todos os anos)" : ""}?`)) return;
    setSaving(true);
    try {
      await api.deleteActivity(activity.id);
      onSaved("Atividade excluída.");
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal title={activity ? "Editar atividade" : "Nova atividade"} subtitle={activity ? `Criada por ${activity.createdBy || "—"}` : "Preencha os dados e escolha o tipo"} onClose={saving ? () => {} : onClose} wide>
      <form onSubmit={submit} className="form">
        <Field label="Título *">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus disabled={saving} placeholder="Ex: Post de Natal — Atelier" />
        </Field>
        <div className="form-row">
          <Field label="Tipo *">
            <select className="input" value={typeId} onChange={(e) => setTypeId(Number(e.target.value))} required disabled={saving}>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="form-row form-row-tight">
            <Field label={recurrence === "yearly" ? "Data (dia/mês)" : "Data *"}>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required disabled={saving} />
            </Field>
            {recurrence === "none" && (
              <Field label="Até (opcional)">
                <input type="date" className="input" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} disabled={saving} />
              </Field>
            )}
          </div>
        </div>

        <div className="check-row">
          <label className="check">
            <input type="checkbox" checked={recurrence === "yearly"} onChange={(e) => setRecurrence(e.target.checked ? "yearly" : "none")} disabled={saving} />
            Repete todo ano
          </label>
          <label className="check">
            <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} disabled={saving} />
            Concluída{activity?.recurrence === "yearly" ? ` (em ${brDate(occurrence)})` : ""}
          </label>
        </div>

        <div className="field">
          <span className="field-label">Lojas <small className="muted">(nenhuma marcada = todas)</small></span>
          <div className="chips chips-tight">
            {stores.map((s) => (
              <button type="button" key={s} className={`chip chip-sm ${selStores.includes(s) ? "is-active" : ""}`} onClick={() => toggle(selStores, setSelStores, s)} disabled={saving}>
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field-label">Responsáveis</span>
          <div className="chips chips-tight">
            {allPeople.map((p) => (
              <button type="button" key={p} className={`chip chip-sm ${selPeople.includes(p) ? "is-active" : ""}`} onClick={() => toggle(selPeople, setSelPeople, p)} disabled={saving}>
                {p}
              </button>
            ))}
            <span className="chip-add">
              <input
                value={newPerson}
                onChange={(e) => setNewPerson(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addPerson();
                  }
                }}
                placeholder="Adicionar nome"
                disabled={saving}
              />
              <button type="button" onClick={addPerson} aria-label="Adicionar responsável" disabled={saving}>
                <Plus size={14} />
              </button>
            </span>
          </div>
        </div>

        <Field label="Observações">
          <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={saving} />
        </Field>

        {error && <p className="form-error">{error}</p>}
        <div className="form-actions form-actions-split">
          {activity && (
            <button type="button" className="btn btn-ghost btn-danger" onClick={remove} disabled={saving}>
              <Trash2 size={16} /> Excluir
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {saving ? "Salvando…" : activity ? "Salvar" : "Criar atividade"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Tipo de atividade ---------- */

export function TypeModal({ type, onClose, onSaved }: { type?: ActivityType; onClose: () => void; onSaved: (message: string) => void }) {
  const [name, setName] = useState(type?.name ?? "");
  const [color, setColor] = useState(type?.color ?? PALETTE[7]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (type) await api.updateType(type.id, { name, color });
      else await api.createType({ name, color });
      onSaved(type ? "Tipo atualizado." : "Tipo criado.");
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  async function remove() {
    if (!type || !confirm(`Excluir o tipo "${type.name}"?`)) return;
    try {
      await api.deleteType(type.id);
      onSaved("Tipo excluído.");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Modal title={type ? "Editar tipo" : "Tipos de atividade"} subtitle="Crie tipos e escolha as cores que aparecem no calendário." onClose={onClose}>
      <form onSubmit={submit} className="form">
        <Field label="Nome do tipo *">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Stories, Reunião, Campanha…" required autoFocus disabled={saving} />
        </Field>
        <div className="field">
          <span className="field-label">Cor</span>
          <div className="swatches">
            {PALETTE.map((c) => (
              <button type="button" key={c} className={`swatch ${color.toLowerCase() === c ? "is-selected" : ""}`} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Cor ${c}`}>
                {color.toLowerCase() === c && <Check size={16} />}
              </button>
            ))}
            <label className="swatch swatch-custom" title="Escolher outra cor">
              <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
            </label>
          </div>
        </div>
        <div className="type-preview">
          <span className="muted">PRÉVIA:</span>
          <span className="cal-pill" style={{ ["--tc" as string]: color }}>
            {name || "Nome do tipo"}
          </span>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions form-actions-split">
          {type && (
            <button type="button" className="btn btn-ghost btn-danger" onClick={remove}>
              <Trash2 size={16} /> Excluir
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={saving}>
            {type ? "Salvar" : "Criar tipo"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TypesManager({ types, onClose, onEdit, onCreate }: { types: ActivityType[]; onClose: () => void; onEdit: (t: ActivityType) => void; onCreate: () => void }) {
  return (
    <Modal title="Tipos de atividade" subtitle="Cada tipo tem uma cor própria no calendário." onClose={onClose}>
      <ul className="user-list">
        {types.map((t) => (
          <li key={t.id}>
            <span className="type-row" style={{ ["--tc" as string]: t.color }}>
              <span className="cal-dot" /> <b>{t.name}</b>
            </span>
            <button className="btn btn-ghost btn-sm" onClick={() => onEdit(t)}>
              <Pencil size={14} /> Editar
            </button>
          </li>
        ))}
      </ul>
      <div className="form-actions">
        <button className="btn btn-ghost" onClick={onClose}>
          Fechar
        </button>
        <button className="btn btn-primary" onClick={onCreate}>
          <Plus size={17} /> Novo tipo
        </button>
      </div>
    </Modal>
  );
}

/* ---------- Atividades de um dia ---------- */

export function DayModal({
  day,
  items,
  typeById,
  onClose,
  onOpen,
}: {
  day: string;
  items: Activity[];
  typeById: Map<number, ActivityType>;
  onClose: () => void;
  onOpen: (a: Activity) => void;
}) {
  const [y, m, d] = day.split("-").map(Number);
  return (
    <Modal title={`${d} de ${MONTHS[m - 1]} de ${y}`} subtitle={`${items.length} atividade${items.length === 1 ? "" : "s"}`} onClose={onClose}>
      <div className="day-list">
        {items.map((a) => {
          const t = typeById.get(a.typeId);
          return (
            <button key={a.id} className={`cal-list-item ${isDone(a, day) ? "is-done" : ""}`} style={{ ["--tc" as string]: t?.color ?? "#64748b" }} onClick={() => onOpen(a)}>
              <span className="cal-dot" />
              <span className="cal-list-title">{a.title}</span>
              <span className="cal-list-meta">{t?.name}</span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

/* ---------- Importar aniversários de cidades ---------- */

export function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const summary = (r: { added: number; skipped: number; invalid?: string[] }) =>
    `${r.added} cadastrado${r.added === 1 ? "" : "s"}, ${r.skipped} já existia${r.skipped === 1 ? "" : "m"}${r.invalid?.length ? `, ${r.invalid.length} linha(s) ignorada(s): ${r.invalid.slice(0, 3).join(" | ")}` : ""}.`;

  async function run(fn: () => Promise<{ added: number; skipped: number; invalid?: string[] }>) {
    setBusy(true);
    setError("");
    setResult("");
    try {
      setResult(summary(await fn()));
      onDone();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <Modal title="Aniversários de cidades" subtitle="Cadastra os aniversários de município, que se repetem todo ano." onClose={onClose} wide>
      <div className="form">
        <div className="import-box">
          <b>Cidades já incluídas no sistema</b>
          <p className="muted">Principais cidades do Paraná e de São Paulo. Não duplica o que já estiver cadastrado.</p>
          <button className="btn btn-dark btn-sm" disabled={busy} onClick={() => run(() => api.seedBirthdays())}>
            Carregar aniversários
          </button>
        </div>
        <Field label="Importar lista própria" hint="Uma cidade por linha, no formato Cidade;UF;DD/MM — ex.: Sarandi;PR;26/11. Pode colar direto de uma planilha.">
          <textarea className="input" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Mandaguaçu;PR;26/11\nAraraquara;SP;22/08"} disabled={busy} />
        </Field>
        {result && <p className="form-ok">{result}</p>}
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button className="btn btn-ghost" onClick={onClose}>
            Fechar
          </button>
          <button className="btn btn-primary" disabled={busy || !text.trim()} onClick={() => run(() => api.importBirthdays(text))}>
            Importar lista
          </button>
        </div>
      </div>
    </Modal>
  );
}

/* ---------- Histórico do calendário ---------- */

const VERB: Record<string, string> = { criou: "criou", editou: "editou", excluiu: "excluiu", importou: "importou" };

export function HistoryModal({ onClose }: { onClose: () => void }) {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [filter, setFilter] = useState("");
  const [items, setItems] = useState<AuditEntry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.listUsers().then(setUsers).catch(() => {});
  }, []);

  useEffect(() => {
    setItems(null);
    api
      .history(filter)
      .then((r) => {
        setItems(r.items);
        setHasMore(r.hasMore);
      })
      .catch((e) => setError(e.message));
  }, [filter]);

  async function more() {
    if (!items?.length) return;
    const r = await api.history(filter, items[items.length - 1].id);
    setItems([...items, ...r.items]);
    setHasMore(r.hasMore);
  }

  const what = (e: AuditEntry) => (e.action === "importou" ? "" : e.entity === "tipo" ? " o tipo" : " a atividade");

  return (
    <Modal title="Histórico de edições" subtitle="Quem criou, editou ou excluiu o quê — mais recentes primeiro" onClose={onClose} wide>
      <div className="form">
        <label className="field history-filter">
          <span className="field-label">Filtrar por usuário</span>
          <select className="input" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">Todos os usuários</option>
            {users.map((u) => (
              <option key={u.id} value={u.name}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        {error && <p className="form-error">{error}</p>}
        {!items && !error && <p className="muted">Carregando…</p>}
        {items && items.length === 0 && <p className="muted">Nenhuma alteração registrada{filter ? ` por ${filter}` : ""}.</p>}
        <ul className="history-list">
          {items?.map((e) => (
            <li key={e.id} className="history-item">
              <div className="history-top">
                <span>
                  <b>{e.userName}</b> {VERB[e.action] ?? e.action}
                  {what(e)} <b>{e.action === "importou" ? e.entityName : `"${e.entityName}"`}</b>
                </span>
                <time>{formatDateTime(e.createdAt)}</time>
              </div>
              {e.changes.map((c, i) => (
                <div key={i} className="history-change">
                  <b>{c.field}:</b> {c.from} → {c.to}
                </div>
              ))}
            </li>
          ))}
        </ul>
        {hasMore && (
          <button className="btn btn-ghost" onClick={more}>
            Carregar mais
          </button>
        )}
      </div>
    </Modal>
  );
}
