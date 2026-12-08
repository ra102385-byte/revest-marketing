import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2, Search } from "lucide-react";
import { api, type PublicItem } from "../api";
import { collator, sectionByKey } from "../lib";

const NAME_KEY = "withdraw-name";

/** Página pública (sem login) aberta pelo QR Code: registra entrada/saída de itens. */
export function WithdrawPage() {
  const [items, setItems] = useState<PublicItem[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("");
  const [itemId, setItemId] = useState<number | "">("");
  const [type, setType] = useState<"entrada" | "saida">("saida");
  const [quantity, setQuantity] = useState<number | "">(1);
  const [person, setPerson] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ item: string; type: "entrada" | "saida"; qty: number; balance: number } | null>(null);

  const load = () => api.publicItems().then(setItems).catch((e) => setLoadError(e.message));
  useEffect(() => {
    load();
  }, []);

  const grouped = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const map = new Map<string, PublicItem[]>();
    for (const it of (items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q))) {
      map.set(it.section, [...(map.get(it.section) ?? []), it]);
    }
    return [...map.entries()].sort((a, b) => collator.compare(sectionByKey(a[0]).label, sectionByKey(b[0]).label));
  }, [items, filter]);

  const selected = items?.find((i) => i.id === itemId);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected) return setError("Escolha o item.");
    setBusy(true);
    setError("");
    try {
      const m = await api.publicMovement({ materialId: selected.id, type, quantity: Number(quantity), person, notes });
      try {
        localStorage.setItem(NAME_KEY, person);
      } catch {
        /* ignora */
      }
      setDone({ item: selected.name, type, qty: m.quantity, balance: m.balanceAfter });
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  function again() {
    setDone(null);
    setItemId("");
    setQuantity(1);
    setNotes("");
    setFilter("");
    load();
  }

  return (
    <div className="withdraw">
      <header className="withdraw-head">
        <div className="login-logos">
          <img src="/logos/revest.png" alt="Revest" />
          <img src="/logos/red.jpg" alt="Revest Red" />
          <img src="/logos/atelier.jpg" alt="Atelier Portinari" />
        </div>
        <h1>Retirada e devolução</h1>
        <p className="muted">Registre o que você pegou ou devolveu.</p>
      </header>

      {done ? (
        <div className="withdraw-card withdraw-done">
          <CheckCircle2 size={56} />
          <h2>{done.type === "entrada" ? "Entrada registrada!" : "Saída registrada!"}</h2>
          <p>
            <b>{done.qty}</b> × {done.item}
          </p>
          <p className="muted">Saldo atual: {done.balance}</p>
          <button className="btn btn-primary" onClick={again}>
            Registrar outro item
          </button>
        </div>
      ) : (
        <form className="withdraw-card form" onSubmit={submit}>
          <div className="move-toggle" role="radiogroup" aria-label="Tipo">
            <button type="button" role="radio" aria-checked={type === "saida"} className={`move-opt move-saida ${type === "saida" ? "is-selected" : ""}`} onClick={() => setType("saida")}>
              <ArrowUpFromLine size={20} /> Retirei
            </button>
            <button type="button" role="radio" aria-checked={type === "entrada"} className={`move-opt move-entrada ${type === "entrada" ? "is-selected" : ""}`} onClick={() => setType("entrada")}>
              <ArrowDownToLine size={20} /> Devolvi / entrou
            </button>
          </div>

          <label className="field">
            <span className="field-label">Seu nome *</span>
            <input className="input input-lg" value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Nome e sobrenome" autoComplete="name" required disabled={busy} />
          </label>

          <div className="field">
            <span className="field-label">Item *</span>
            <div className="search search-sm">
              <Search size={17} />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar item…" />
            </div>
            <select className="input input-lg" value={itemId} onChange={(e) => setItemId(e.target.value ? Number(e.target.value) : "")} required disabled={busy || !items}>
              <option value="">{items ? "Escolha o item" : "Carregando…"}</option>
              {grouped.map(([key, list]) => (
                <optgroup key={key} label={sectionByKey(key).label}>
                  {list.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} — saldo {i.quantity}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {loadError && <span className="form-error">{loadError}</span>}
          </div>

          <div className="form-row">
            <label className="field">
              <span className="field-label">Quantidade *</span>
              <input className="input input-lg" type="number" inputMode="numeric" min={1} value={quantity} onChange={(e) => setQuantity(e.target.value === "" ? "" : Number(e.target.value))} required disabled={busy} />
            </label>
            <label className="field">
              <span className="field-label">Observação</span>
              <input className="input input-lg" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Evento, loja…" disabled={busy} />
            </label>
          </div>

          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-lg" disabled={busy || !selected || !person.trim() || Number(quantity) < 1}>
            {busy ? "Registrando…" : type === "entrada" ? "Registrar entrada" : "Registrar retirada"}
          </button>
        </form>
      )}
    </div>
  );
}
