import { useEffect, useState, type FormEvent } from "react";
import { Check, Copy, Package, Pencil, Plus, Store, Trash2, Users } from "lucide-react";
import { api, type Activity, type ActivityInput, type ActivityType, type AppUser, type AuditEntry, type PublicItem, type Recurrence } from "../api";
import { brDate, daysBetween, isDone, MONTHS, PALETTE, RECURRENCE_OPTIONS, shiftDay, WEEKDAYS } from "../calendar-lib";
import { formatDateTime } from "../lib";
import { ItemPicker } from "./ItemPicker";
import { Field, Modal } from "./ui";
import { useConfirm } from "./confirm";

/* ---------- Atividade ---------- */

/** Dias (AAAA-MM-DD) de uma atividade única: da data inicial até a final (um só dia se não houver data final). */
export function spanDays(start: string, end?: string | null, cap = 400): string[] {
  const out = [start];
  let d = start;
  while (end && d < end && out.length < cap) {
    d = shiftDay(d, 1);
    out.push(d);
  }
  return out;
}

/** Marca/desmarca a conclusão em todos os dias em uma única requisição em lote. */
export async function setDoneSpan(id: number, days: string[], value: boolean) {
  if (!days.length) return;
  if (days.length === 1) {
    await api.setActivityDone(id, days[0], value);
    return;
  }
  await api.setActivityDoneBatch(id, days, value);
}

export function ActivityForm({
  activity,
  template,
  initialDate,
  occurrence,
  types,
  stores,
  people,
  onClose,
  onSaved,
  onReserve,
}: {
  activity?: Activity;
  /** Atividade copiada: abre como NOVA, já preenchida (a data é a do dia clicado). */
  template?: Activity;
  initialDate: string;
  /** Dia em que a atividade foi aberta (vale para marcar "concluída" de aniversários anuais). */
  occurrence: string;
  types: ActivityType[];
  stores: string[];
  people: string[];
  onClose: () => void;
  onSaved: (message: string) => void;
  /** Edição de atividade única: abre o fluxo de reserva de material já existente, por cima do formulário (que continua aberto). */
  onReserve?: (a: Activity) => void;
}) {
  const base = activity ?? template;
  const [title, setTitle] = useState(base?.title ?? "");
  const [typeId, setTypeId] = useState<number | "">(base?.typeId ?? ""); // nova atividade começa sem tipo: o usuário precisa escolher
  const [date, setDate] = useState(activity?.date ?? initialDate);
  const [endDate, setEndDate] = useState(activity ? activity.endDate ?? "" : template?.endDate ? shiftDay(initialDate, daysBetween(template.date, template.endDate)) : "");
  const [recurrence, setRecurrence] = useState<Recurrence>(base?.recurrence ?? "none");
  const [repeatUntil, setRepeatUntil] = useState(activity ? activity.repeatUntil ?? "" : template?.repeatUntil ? shiftDay(initialDate, daysBetween(template.date, template.repeatUntil)) : "");
  // Repetição por dia/semana/mês: a segunda data vira "Repetir até". No anual não há data final.
  const repeatsUntil = recurrence !== "none" && recurrence !== "yearly";
  const [selStores, setSelStores] = useState<string[]>(base?.stores ?? []);
  const [selPeople, setSelPeople] = useState<string[]>(base?.responsibles ?? []);
  const [newPerson, setNewPerson] = useState("");
  const [notes, setNotes] = useState(base?.notes ?? "");
  // Atividade única de vários dias: só conta como concluída se TODOS os dias estiverem concluídos.
  const initialDone = activity ? (activity.recurrence === "none" ? spanDays(activity.date, activity.endDate).every((d) => isDone(activity, d)) : isDone(activity, occurrence)) : false;
  const [done, setDone] = useState(initialDone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Materiais vinculados ao evento (só na criação).
  const [linkOn, setLinkOn] = useState(false);
  const [stock, setStock] = useState<PublicItem[] | null>(null);
  const [stockError, setStockError] = useState("");
  const [links, setLinks] = useState<{ key: number; materialId: number | ""; quantity: number | "" }[]>([{ key: 1, materialId: "", quantity: 1 }]);
  // Materiais de MKT: a disponibilidade vale para as datas do evento, então recarrega quando elas mudam.
  useEffect(() => {
    if (!linkOn || !date) return;
    let alive = true;
    setStockError("");
    api
      .stockItems(date, endDate || date)
      .then((s) => alive && setStock(s))
      .catch((e) => alive && setStockError(e.message));
    return () => {
      alive = false;
    };
  }, [linkOn, date, endDate]);
  const setLink = (key: number, patch: Partial<(typeof links)[number]>) => setLinks((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  // Reserva em edição: vale para as datas já salvas; se a pessoa mexeu nas datas, precisa salvar antes.
  const datesChanged = !!activity && (date !== activity.date || (endDate || "") !== (activity.endDate ?? ""));
  const allPeople = [...new Set([...people, ...selPeople])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  function addPerson() {
    const n = newPerson.trim();
    if (n && !selPeople.includes(n)) setSelPeople([...selPeople, n]);
    setNewPerson("");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!typeId) return setError("Escolha o tipo da atividade.");
    setSaving(true);
    setError("");
    try {
      const input: ActivityInput = { title, typeId: Number(typeId), date, endDate: endDate || null, recurrence, repeatUntil: repeatsUntil && repeatUntil ? repeatUntil : null, stores: selStores, responsibles: selPeople, notes };
      if (!activity && linkOn) {
        const filled = links.filter((l) => l.materialId !== "");
        if (!filled.length) throw new Error("Escolha ao menos um material ou desmarque “Vincular materiais a este evento”.");
        for (const l of filled) {
          const item = stock?.find((i) => i.id === l.materialId);
          const qty = Number(l.quantity);
          if (!item || !Number.isInteger(qty) || qty < 1) throw new Error("Informe uma quantidade válida em cada material.");
          const free = item.available ?? item.quantity;
          if (qty > free) throw new Error(item.section === "materiais" ? `“${item.name}”: só há ${free} un livres nessas datas (saldo ${item.quantity}).` : `Saldo insuficiente de “${item.name}”: há ${item.quantity} em estoque.`);
        }
        input.materials = filled.map((l) => ({ materialId: l.materialId as number, quantity: Number(l.quantity) }));
      }
      if (activity) {
        await api.updateActivity(activity.id, input);
        if (recurrence === "none") {
          // a conclusão vale para o intervalo inteiro (e acompanha uma mudança de datas)
          if (done !== initialDone || (done && datesChanged)) await setDoneSpan(activity.id, spanDays(date, endDate || null), done);
        } else if (done !== isDone(activity, occurrence)) await api.setActivityDone(activity.id, occurrence, done);
        onSaved("Atividade atualizada.");
      } else {
        const created = await api.createActivity(input);
        if (done) {
          if (recurrence === "none") await setDoneSpan(created.id, spanDays(date, endDate || null), true);
          else await api.setActivityDone(created.id, date, true);
        }
        onSaved("Atividade criada.");
      }
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  const ask = useConfirm();
  async function remove() {
    if (!activity || !(await ask(`Excluir "${activity.title}"${activity.recurrence === "yearly" ? " (todos os anos)" : activity.recurrence !== "none" ? " (todas as repetições)" : ""}?`))) return;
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
            <select className="input" value={typeId} onChange={(e) => setTypeId(e.target.value ? Number(e.target.value) : "")} required disabled={saving}>
              <option value="" disabled>
                Selecione um tipo…
              </option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="form-row form-row-tight">
            <Field label={recurrence === "yearly" ? "Data (dia/mês)" : repeatsUntil ? "Primeira data *" : "Data *"}>
              <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required disabled={saving} />
            </Field>
            {recurrence === "none" && (
              <Field label="Até (opcional)">
                <input type="date" className="input" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} disabled={saving} />
              </Field>
            )}
            {repeatsUntil && (
              <Field label="Repetir até (opcional)">
                <input type="date" className="input" value={repeatUntil} min={date} onChange={(e) => setRepeatUntil(e.target.value)} disabled={saving} />
              </Field>
            )}
          </div>
        </div>

        <div className="field">
          <span className="field-label">Repetir</span>
          <div className="chips chips-tight" role="radiogroup" aria-label="Repetir">
            {RECURRENCE_OPTIONS.map((o) => (
              <button
                type="button"
                role="radio"
                aria-checked={recurrence === o.value}
                key={o.value}
                className={`chip chip-sm ${recurrence === o.value ? "is-active" : ""}`}
                onClick={() => {
                  setRecurrence(o.value);
                  if (o.value !== "none") setLinkOn(false);
                }}
                disabled={saving}
              >
                {recurrence === o.value && <Check size={14} />}
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="check-row">
          <label className="check">
            <input type="checkbox" checked={done} onChange={(e) => setDone(e.target.checked)} disabled={saving} />
            Concluída{activity && recurrence !== "none" ? ` (em ${brDate(occurrence)})` : ""}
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

        {!activity && recurrence === "none" && (
          <div className="link-box">
            <label className="check">
              <input type="checkbox" checked={linkOn} onChange={(e) => setLinkOn(e.target.checked)} disabled={saving} />
              <Package size={16} /> Vincular materiais a este evento
            </label>
            {linkOn && (
              <div className="link-body">
                {stockError && <p className="form-error">{stockError}</p>}
                {links.map((l) => {
                  const item = stock?.find((i) => i.id === l.materialId);
                  return (
                    <div key={l.key} className="link-line">
                      <div className="link-row">
                        <ItemPicker
                          items={stock}
                          value={l.materialId}
                          onChange={(id) => setLink(l.key, { materialId: id })}
                          disabled={saving}
                          disableEmpty
                          excludeIds={links.filter((x) => x.key !== l.key && x.materialId !== "").map((x) => x.materialId as number)}
                        />
                        <input
                          className="input input-lg link-qty"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={item ? item.available ?? item.quantity : undefined}
                          value={l.quantity}
                          onChange={(e) => setLink(l.key, { quantity: e.target.value === "" ? "" : Number(e.target.value) })}
                          aria-label="Quantidade"
                          placeholder="Qtd"
                          disabled={saving}
                        />
                        <button type="button" className="btn btn-ghost btn-icon" onClick={() => setLinks((x) => (x.length > 1 ? x.filter((y) => y.key !== l.key) : [{ key: l.key, materialId: "", quantity: 1 }]))} aria-label="Remover material" disabled={saving}>
                          <Trash2 size={16} />
                        </button>
                      </div>
                      {item && (
                        <small className={`link-hint ${item.section === "materiais" ? "is-reserve" : ""}`}>
                          {item.section === "materiais"
                            ? `Será reservado de ${brDate(date)}${endDate && endDate !== date ? ` a ${brDate(endDate)}` : ""} (livre nessas datas: ${item.available ?? item.quantity} un). Em outras datas o material continua disponível.`
                            : "Baixa definitiva no estoque ao salvar. Não há devolução."}
                        </small>
                      )}
                    </div>
                  );
                })}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLinks((x) => [...x, { key: Math.max(...x.map((y) => y.key)) + 1, materialId: "", quantity: 1 }])} disabled={saving}>
                  <Plus size={15} /> Adicionar item
                </button>
              </div>
            )}
          </div>
        )}

        {activity && activity.recurrence === "none" && onReserve && (
          <div className="link-box link-box--edit">
            <div className="edit-reserve">
              <span className="edit-reserve-text">
                <b>
                  <Package size={16} aria-hidden /> Materiais deste evento
                </b>
                <small className={datesChanged ? "edit-reserve-warn" : ""}>
                  {datesChanged ? "Você mudou as datas: salve a atividade antes de reservar material." : "Reserve ou vincule materiais sem sair daqui. O que você já preencheu neste formulário continua aberto."}
                </small>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReserve(activity)} disabled={saving || datesChanged}>
                <Package size={15} /> Reservar material
              </button>
            </div>
          </div>
        )}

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

  const ask = useConfirm();
  async function remove() {
    if (!type || !(await ask(`Excluir o tipo "${type.name}"?`))) return;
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

export function TypesManager({ types, onClose, onEdit, onCreate, onDelete }: { types: ActivityType[]; onClose: () => void; onEdit: (t: ActivityType) => void; onCreate: () => void; onDelete: (t: ActivityType) => void }) {
  return (
    <Modal title="Tipos de atividade" subtitle="Cada tipo tem uma cor própria no calendário." onClose={onClose}>
      <ul className="type-list">
        {types.map((t) => (
          <li key={t.id} className="type-card" style={{ ["--tc" as string]: t.color }}>
            <span className="cal-dot" />
            <span className="type-card-main">
              <b>{t.name}</b>
              <small>
                {t.activityCount ?? 0} atividade{t.activityCount === 1 ? "" : "s"}
              </small>
            </span>
            <button className="icon-btn icon-btn-sm" onClick={() => onEdit(t)} aria-label={`Editar ${t.name}`} title="Editar">
              <Pencil size={16} />
            </button>
            <button className="icon-btn icon-btn-sm" onClick={() => onDelete(t)} aria-label={`Excluir ${t.name}`} title="Excluir">
              <Trash2 size={16} />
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
  onNew,
  onToggleDone,
  onDuplicate,
  onDelete,
  onReserve,
}: {
  day: string;
  items: Activity[];
  typeById: Map<number, ActivityType>;
  onClose: () => void;
  onOpen: (a: Activity) => void;
  onNew: () => void;
  /** Marca/desmarca a atividade como concluída neste dia. */
  onToggleDone: (a: Activity) => void;
  /** Copia a atividade para este dia (abre o formulário já preenchido). */
  onDuplicate: (a: Activity) => void;
  onDelete: (a: Activity) => void;
  /** Reservar material direto da atividade (só eventos únicos). */
  onReserve?: (a: Activity) => void;
}) {
  const [y, m, d] = day.split("-").map(Number);
  const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  const weekday = wd === "Sábado" || wd === "Domingo" ? wd : `${wd}-feira`;
  const shortStore = (s: string) => s.replace(/^Revest /, "");
  return (
    <Modal title={`${weekday}, ${d} de ${MONTHS[m - 1].toLowerCase()} de ${y}`} onClose={onClose}>
      <div className="day-list">
        {items.length === 0 && <p className="muted day-empty">Nenhuma atividade neste dia.</p>}
        {items.map((a) => {
          const t = typeById.get(a.typeId);
          return (
            <div key={a.id} className={`day-card ${isDone(a, day) ? "is-done" : ""}`} style={{ ["--tc" as string]: t?.color ?? "#64748b" }}>
              <button type="button" className="day-check" onClick={() => onToggleDone(a)} aria-pressed={isDone(a, day)} aria-label={isDone(a, day) ? "Marcar como não concluída" : "Marcar como concluída"} title={isDone(a, day) ? "Concluída — clique para desmarcar" : "Marcar como concluída"}>
                {isDone(a, day) && <Check size={15} strokeWidth={3} />}
              </button>
              <button type="button" className="day-card-body" onClick={() => onOpen(a)}>
                <span className="day-card-top">
                  <span className="cal-dot" aria-hidden />
                  <span className="day-card-title">{a.title}</span>
                </span>
                {t && (
                  <span className="day-card-meta">
                    <span className="day-card-type">{t.name}</span>
                  </span>
                )}
                {a.notes && <span className="day-card-notes">{a.notes}</span>}
                {(a.stores.length > 0 || a.responsibles.length > 0) && (
                  <span className="day-card-info">
                    {a.stores.length > 0 && (
                      <span className="day-card-group" title="Lojas">
                        <Store size={13} aria-hidden />
                        {a.stores.map((s) => (
                          <span key={s} className="day-card-tag">
                            {shortStore(s)}
                          </span>
                        ))}
                      </span>
                    )}
                    {a.responsibles.length > 0 && (
                      <span className="day-card-group" title="Responsáveis">
                        <Users size={13} aria-hidden />
                        {a.responsibles.map((r) => (
                          <span key={r} className="day-card-tag is-person">
                            {r}
                          </span>
                        ))}
                      </span>
                    )}
                  </span>
                )}
              </button>
              <span className="day-card-tools">
                {onReserve && a.recurrence === "none" && (
                  <button type="button" className="icon-btn icon-btn-sm" onClick={() => onReserve(a)} aria-label="Reservar material para esta atividade" title="Reservar material">
                    <Package size={16} />
                  </button>
                )}
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => onDuplicate(a)} aria-label="Copiar atividade" title="Copiar">
                  <Copy size={16} />
                </button>
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => onOpen(a)} aria-label="Editar atividade" title="Editar">
                  <Pencil size={16} />
                </button>
                <button type="button" className="icon-btn icon-btn-sm" onClick={() => onDelete(a)} aria-label="Excluir atividade" title="Excluir">
                  <Trash2 size={16} />
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Fechar
        </button>
        <button type="button" className="btn btn-primary" onClick={onNew}>
          <Plus size={17} /> Nova atividade
        </button>
      </div>
    </Modal>
  );
}

/* ---------- Importar aniversários de cidades ---------- */

export const BIRTHDAY_TYPE = "Aniversários Cidades";

/** Última coluna da linha sem ano (DD/MM): essas linhas se repetem todo ano por padrão. */
export const lineHasNoYear = (line: string) => {
  const last = line.split(/\t|;|,/).pop()?.trim() ?? "";
  return /^\d{1,2}\s*[\/.-]\s*\d{1,2}$/.test(last);
};

/** Importação em lote genérica: cola uma lista "Título;DD/MM" (ou "Cidade;UF;DD/MM") e escolhe o tipo de atividade. */
export function ImportModal({
  types,
  stores,
  people,
  onClose,
  onDone,
}: {
  types: ActivityType[];
  stores: string[];
  people: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [typeId, setTypeId] = useState<number | "">("");
  const [text, setText] = useState("");
  const [repeat, setRepeat] = useState<boolean | null>(null); // null = automático (pela data digitada)
  const [selStores, setSelStores] = useState<string[]>([]);
  const [selPeople, setSelPeople] = useState<string[]>([]);
  const [newPerson, setNewPerson] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const [error, setError] = useState("");

  const type = types.find((t) => t.id === typeId);
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  // Marcado por padrão quando a data vem só como DD/MM; desmarcado quando todas trazem o ano.
  const autoRepeat = lines.length === 0 || lines.some(lineHasNoYear);
  const repeatOn = repeat ?? autoRepeat;
  const isBirthday = type?.name.toLowerCase() === BIRTHDAY_TYPE.toLowerCase();

  const addPerson = (name: string) => {
    const n = name.trim();
    if (n && !selPeople.includes(n)) setSelPeople([...selPeople, n]);
    setNewPerson("");
  };

  async function run(fn: () => Promise<{ added: number; skipped: number; invalid?: string[] }>) {
    setBusy(true);
    setError("");
    setResult("");
    try {
      const r = await fn();
      const bad = r.invalid?.length ?? 0;
      setResult(
        `${r.added} item${r.added === 1 ? "" : "s"} importado${r.added === 1 ? "" : "s"}, ${r.skipped} duplicado${r.skipped === 1 ? "" : "s"} ignorado${r.skipped === 1 ? "" : "s"}` +
          (bad ? `, ${bad} linha${bad === 1 ? "" : "s"} inválida${bad === 1 ? "" : "s"} (${r.invalid!.slice(0, 3).join(" | ")}${bad > 3 ? "…" : ""})` : "") +
          ".",
      );
      if (r.added) setText("");
      onDone(); // recarrega o calendário na hora
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <Modal title="Importar lista" subtitle="Cadastra várias atividades de uma vez, no tipo escolhido." onClose={onClose} wide>
      <div className="form">
        <Field label="Tipo de atividade *">
          <select className="input" value={typeId} onChange={(e) => setTypeId(e.target.value ? Number(e.target.value) : "")} required disabled={busy}>
            <option value="">Escolha o tipo…</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>

        {isBirthday && (
          <div className="import-box">
            <b>Cidades já incluídas no sistema</b>
            <p className="muted">Principais cidades do Paraná e de São Paulo. Não duplica o que já estiver cadastrado.</p>
            <button className="btn btn-dark btn-sm" disabled={busy} onClick={() => run(() => api.seedBirthdays())}>
              Carregar aniversários
            </button>
          </div>
        )}

        <Field
          label="Lista *"
          hint="Uma atividade por linha: Título;DD/MM ou Título;DD/MM/AAAA. Para aniversários, também vale Cidade;UF;DD/MM. Pode colar direto de uma planilha."
        >
          <textarea className="input" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Dia do Cliente;15/09\nMaringá;PR;10/05\nInauguração Loja Nova;02/03/2027"} disabled={busy} />
        </Field>

        <label className="check">
          <input type="checkbox" checked={repeatOn} onChange={(e) => setRepeat(e.target.checked)} disabled={busy} />
          Repetir todo ano
          <span className="muted"> {repeat === null ? "(automático: marcado quando a data vem só como DD/MM)" : ""}</span>
        </label>

        <div className="field">
          <span className="field-label">Lojas (opcional — nenhuma marcada = todas)</span>
          <div className="chips chips-tight">
            <button type="button" className={`chip ${selStores.length === 0 ? "is-active" : ""}`} onClick={() => setSelStores([])} disabled={busy}>
              Todas
            </button>
            {stores.map((st) => (
              <button type="button" key={st} className={`chip ${selStores.includes(st) ? "is-active" : ""}`} onClick={() => setSelStores((l) => (l.includes(st) ? l.filter((x) => x !== st) : [...l, st]))} disabled={busy}>
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <span className="field-label">Responsáveis (opcional — valem para todo o lote)</span>
          <input
            className="input"
            value={newPerson}
            onChange={(e) => setNewPerson(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addPerson(newPerson);
              }
            }}
            placeholder="Digite um nome e pressione Enter"
            disabled={busy}
          />
          <div className="chips chips-tight">
            {selPeople.map((p) => (
              <button type="button" key={p} className="chip is-active" onClick={() => setSelPeople((l) => l.filter((x) => x !== p))} disabled={busy} title="Clique para remover">
                {p} ×
              </button>
            ))}
            {people
              .filter((p) => !selPeople.includes(p))
              .map((p) => (
                <button type="button" key={p} className="chip" onClick={() => addPerson(p)} disabled={busy}>
                  + {p}
                </button>
              ))}
          </div>
        </div>

        {result && <p className="form-ok">{result}</p>}
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button className="btn btn-ghost" onClick={onClose}>
            Fechar
          </button>
          <button
            className="btn btn-primary"
            disabled={busy || !typeId || !text.trim()}
            onClick={() => run(() => api.importActivities({ typeId: Number(typeId), text, repeatYearly: repeatOn, stores: selStores, responsibles: selPeople }))}
          >
            {busy ? "Importando…" : `Importar${lines.length ? ` ${lines.length} linha${lines.length === 1 ? "" : "s"}` : ""}`}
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

  const ITEM_LABEL: Record<string, string> = { material: "o material", veiculo: "a plotagem" };
  const BASIC = ["criou", "editou", "excluiu", "importou"];
  const what = (e: AuditEntry) => (e.action === "importou" ? "" : e.entity === "tipo" ? " o tipo" : e.entity === "configuracao" ? " a configuração" : e.entity === "material" || e.entity === "veiculo" ? ` ${ITEM_LABEL[e.entity]}` : " a atividade");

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
                  {(e.entity === "material" || e.entity === "veiculo") && !BASIC.includes(e.action) ? ` em ${ITEM_LABEL[e.entity].replace(/^(o|a) /, "")}` : what(e)}{" "}
                  <b>{e.action === "importou" ? e.entityName : `"${e.entityName}"`}</b>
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
