import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownToLine, ArrowUpFromLine, CheckCircle2 } from "lucide-react";
import { api, type PublicItem } from "../api";
import { ItemPicker } from "../components/ItemPicker";
import { QtyStepper } from "../components/ui";

const NAME_KEY = "withdraw-name";

/** Acompanha o tema (atributo data-theme no <html>) para trocar os logotipos: no escuro entram as variantes claras. */
function useDarkTheme() {
  const read = () => document.documentElement.getAttribute("data-theme") === "dark";
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    setDark(read());
    return () => mo.disconnect();
  }, []);
  return dark;
}

/** Página pública (sem login) aberta pelo QR Code: registra entrada/saída de itens. */
export function WithdrawPage() {
  const dark = useDarkTheme();
  const logoTone = dark ? "light" : "dark"; // "-light" = logotipo claro (para fundo escuro); "-dark" = logotipo escuro (para fundo claro)
  const [items, setItems] = useState<PublicItem[] | null>(null);
  const [loadError, setLoadError] = useState("");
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

  const selected = items?.find((i) => i.id === itemId);
  // Retirada: no máximo o saldo do item. Devolução/entrada: sem teto além do limite do sistema.
  const maxQty = type === "saida" && selected ? Math.max(selected.quantity, 1) : undefined;
  useEffect(() => {
    if (maxQty !== undefined && Number(quantity) > maxQty) setQuantity(maxQty);
  }, [maxQty, quantity]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!selected) return setError("Escolha o item.");
    if (type === "saida" && selected.quantity <= 0) return setError("Este item está sem estoque para retirada.");
    if (!notes.trim()) return setError("Informe a observação (evento, loja…).");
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
    load();
  }

  return (
    <div className="withdraw">
      <header className="withdraw-head">
        <div className="login-logos">
          <img src="/logos/revest.png" alt="Revest" className="is-square" />
          <img src={`/logos/red-${logoTone}.png`} alt="Revest Red" />
          <img src={`/logos/atelier-${logoTone}.png`} alt="Atelier Portinari" />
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
            <ItemPicker items={items} value={itemId} onChange={setItemId} disabled={busy} disableEmpty={type === "saida"} />
            {loadError && <span className="form-error">{loadError}</span>}
          </div>

          <div className="form-row">
            <div className="field">
              <span className="field-label">Quantidade *</span>
              <QtyStepper value={quantity} onChange={setQuantity} min={1} max={maxQty} disabled={busy} />
              {maxQty !== undefined && selected && selected.quantity > 0 && <small className="muted">Disponível: {selected.quantity}</small>}
            </div>
            <label className="field">
              <span className="field-label">Observação *</span>
              <input className="input input-lg" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Evento, loja…" required disabled={busy} />
            </label>
          </div>

          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-lg" disabled={busy || !selected || (type === "saida" && selected.quantity <= 0) || !person.trim() || !notes.trim() || Number(quantity) < 1}>
            {busy ? "Registrando…" : type === "entrada" ? "Registrar entrada" : "Registrar retirada"}
          </button>
        </form>
      )}
    </div>
  );
}
