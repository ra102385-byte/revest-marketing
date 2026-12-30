import { useEffect, useState, type FormEvent } from "react";
import { Building2, Download, LayoutGrid, List, MapPin, MessageCircle, Pencil, Phone, Plus, Search, Star, Tag, Trash2, Upload, User } from "lucide-react";
import { EmptyState, ErrorState, Field, Modal } from "../components/ui";
import { useConfirm } from "../components/confirm";
import { useToast } from "../components/toast";
import { collator } from "../lib";
import { usePreferences } from "../preferences";
import { loadSuppliers, mergePayload, parsePayload, saveSuppliers, SEED, type Supplier, type SupplierCategory, type SuppliersPayload } from "../suppliers";

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const digits = (s: string) => s.replace(/\D/g, "");
/** Texto escuro sobre cores claras, branco sobre as escuras. */
const textOn = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 140 ? "#121214" : "#fff";
};
const today = () => new Date().toLocaleDateString("en-CA");
const queryFromUrl = () => new URLSearchParams(window.location.search).get("q") ?? "";

type Dialog = { kind: "form"; item?: Supplier } | { kind: "categories" } | null;

export function SuppliersPage() {
  const { prefs } = usePreferences();
  const toast = useToast();
  const ask = useConfirm();
  const [initial] = useState(() => {
    try {
      return { data: loadSuppliers(), error: "" };
    } catch {
      return { data: SEED, error: "Os dados salvos neste navegador estão ilegíveis. Nada foi sobrescrito." };
    }
  });
  const [data, setData] = useState<SuppliersPayload>(initial.data);
  const [query, setQuery] = useState(queryFromUrl);
  const [onlyFav, setOnlyFav] = useState(false);
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState("fav");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [dialog, setDialog] = useState<Dialog>(null);

  useEffect(() => {
    const on = () => setQuery(queryFromUrl());
    const refresh = () => {
      try {
        setData(loadSuppliers());
      } catch {
        /* ignora */
      }
    };
    window.addEventListener("popstate", on);
    window.addEventListener("suppliers:refresh", refresh);
    return () => {
      window.removeEventListener("popstate", on);
      window.removeEventListener("suppliers:refresh", refresh);
    };
  }, []);

  if (initial.error) return <ErrorState message={initial.error} />;

  const commit = (next: SuppliersPayload, message?: string) => {
    try {
      saveSuppliers(next);
      setData(next);
      if (message) toast(message);
      return true;
    } catch {
      toast("Não foi possível salvar neste navegador.", "error");
      return false;
    }
  };
  const update = (suppliers: Supplier[], message?: string) => commit({ ...data, suppliers }, message);

  const cats = new Map(data.supplierCategories.map((c) => [c.id, c]));
  const words = norm(query).split(/\s+/).filter(Boolean);
  const list = data.suppliers
    .filter((s) => (!onlyFav || s.favorite) && (!category || s.categoryId === category))
    .filter((s) => {
      const text = norm([s.name, s.contactPerson, s.city, cats.get(s.categoryId)?.name, ...s.tags].join(" "));
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => (sort === "fav" ? Number(b.favorite) - Number(a.favorite) : sort === "new" ? b.createdAt.localeCompare(a.createdAt) : 0) || collator.compare(a.name, b.name));

  const exportJson = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = `fornecedores-${today()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importJson = async (file?: File) => {
    if (!file) return;
    try {
      const incoming = parsePayload(JSON.parse(await file.text()));
      commit(mergePayload(data, incoming), `${incoming.suppliers.length} fornecedores importados`);
    } catch (e) {
      toast(e instanceof SyntaxError ? "O arquivo não é um JSON válido." : (e as Error).message, "error");
    }
  };

  return (
    <>
      <header className="sup-head">
        <div>
          <h1>Fornecedores</h1>
          <p>Contatos e parceiros de marketing do Grupo Revest</p>
        </div>
        <div className="sup-actions">
          <button className="btn btn-ghost btn-sm" onClick={() => setDialog({ kind: "categories" })}><Tag size={16} /> Categorias</button>
          <button className="btn btn-ghost btn-sm" onClick={exportJson}><Download size={16} /> Exportar</button>
          <label className="btn btn-ghost btn-sm sup-import">
            <Upload size={16} /> Importar
            <input type="file" accept=".json,application/json" onChange={(e) => { importJson(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <button className="btn btn-primary btn-sm" onClick={() => setDialog({ kind: "form" })}><Plus size={16} /> Novo fornecedor</button>
        </div>
      </header>

      <div className="sup-toolbar">
        <div className="search search-sm">
          <Search size={17} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nome, categoria, tag, cidade…" aria-label="Buscar fornecedores" />
        </div>
        <button className={`chip ${onlyFav ? "is-active" : ""}`} aria-pressed={onlyFav} onClick={() => setOnlyFav(!onlyFav)}><Star size={15} /> Favoritos</button>
        <select className="input sup-sort" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Ordenar por">
          <option value="fav">Favoritos primeiro</option>
          <option value="name">Nome (A–Z)</option>
          <option value="new">Mais recentes</option>
        </select>
        {(["grid", "list"] as const).map((v) => (
          <button key={v} className={`chip ${view === v ? "is-active" : ""}`} aria-pressed={view === v} aria-label={v === "grid" ? "Ver em grade" : "Ver em lista"} onClick={() => setView(v)}>
            {v === "grid" ? <LayoutGrid size={16} /> : <List size={16} />}
          </button>
        ))}
      </div>

      <div className="chips">
        {data.supplierCategories.map((c) => (
          <button key={c.id} className={`chip chip-sm ${category === c.id ? "is-active" : ""}`} aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? "" : c.id)}>
            <i className="sup-dot" style={{ background: c.color }} /> {c.name}
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <EmptyState icon={<Building2 size={28} />} title="Nenhum fornecedor encontrado" text="Ajuste a busca ou os filtros, ou cadastre um novo fornecedor." />
      ) : (
        <div className={view === "grid" ? `grid grid-${prefs.itemSize}` : `sup-list sup-list-${prefs.itemSize}`}>
          {list.map((s) => {
            const c = cats.get(s.categoryId);
            return (
              <article key={s.id} className="card sup-card">
                <div className="sup-top">
                  <h3>{s.name}</h3>
                  <button className={`icon-btn icon-btn-sm sup-star ${s.favorite ? "is-on" : ""}`} aria-pressed={s.favorite} aria-label={`Favoritar ${s.name}`} onClick={() => update(data.suppliers.map((x) => (x.id === s.id ? { ...x, favorite: !x.favorite } : x)))}>
                    <Star size={17} fill={s.favorite ? "currentColor" : "none"} />
                  </button>
                </div>
                {c && <span className="sup-cat" style={{ background: c.color, color: textOn(c.color) }}>{c.name}</span>}
                <ul className="sup-info">
                  {s.contactPerson && <li><User size={14} /> {s.contactPerson}</li>}
                  {s.city && <li><MapPin size={14} /> {s.city}</li>}
                  {s.phone && <li><Phone size={14} /> {s.phone}</li>}
                </ul>
                <div className="sup-tags">{s.tags.map((t, i) => <span key={i}>{t}</span>)}</div>
                <footer className="sup-foot">
                  {s.phone && <a className="icon-btn" href={`tel:+${digits(s.phone)}`} aria-label={`Ligar para ${s.name}`}><Phone size={17} /></a>}
                  {(s.whatsapp || s.phone) && <a className="icon-btn sup-wa" href={`https://wa.me/${digits(s.whatsapp || s.phone)}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${s.name}`}><MessageCircle size={17} /></a>}
                  <button className="icon-btn sup-edit" aria-label={`Editar ${s.name}`} onClick={() => setDialog({ kind: "form", item: s })}><Pencil size={16} /></button>
                  <button
                    className="icon-btn"
                    aria-label={`Excluir ${s.name}`}
                    onClick={async () => {
                      if (await ask(`Excluir “${s.name}”? Essa ação não pode ser desfeita.`)) {
                        update(data.suppliers.filter((x) => x.id !== s.id), "Fornecedor excluído");
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      )}

      {dialog?.kind === "form" && (
        <SupplierForm item={dialog.item} categories={data.supplierCategories} onClose={() => setDialog(null)}
          onSave={(s) => update(dialog.item ? data.suppliers.map((x) => (x.id === s.id ? s : x)) : [...data.suppliers, s], "Fornecedor salvo") && setDialog(null)} />
      )}
      {dialog?.kind === "categories" && (
        <Modal title="Categorias" subtitle="Categorias em uso não podem ser excluídas" onClose={() => setDialog(null)}>
          {[...data.supplierCategories, { id: "", name: "", color: "#64748b" }].map((c) => (
            <CategoryRow key={c.id || `new-${data.supplierCategories.length}`} item={c} inUse={data.suppliers.some((s) => s.categoryId === c.id)}
              onSave={(n) => commit(mergePayload(data, { supplierCategories: [{ ...n, id: n.id || crypto.randomUUID() }], suppliers: [] }), "Categoria salva")}
              onDelete={() => commit({ ...data, supplierCategories: data.supplierCategories.filter((x) => x.id !== c.id) }, "Categoria excluída")} />
          ))}
        </Modal>
      )}
    </>
  );
}

function CategoryRow({ item, inUse, onSave, onDelete }: { item: SupplierCategory; inUse: boolean; onSave: (c: SupplierCategory) => void; onDelete: () => void }) {
  const [c, setC] = useState(item);
  return (
    <form className="sup-catrow" onSubmit={(e) => { e.preventDefault(); if (c.name.trim()) onSave({ ...c, name: c.name.trim() }); }}>
      <input type="color" value={c.color} onChange={(e) => setC({ ...c, color: e.target.value })} aria-label="Cor" />
      <input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="Nova categoria" aria-label="Nome da categoria" required />
      <button className="btn btn-ghost btn-sm">{item.id ? "Salvar" : "Adicionar"}</button>
      {item.id && <button type="button" className="icon-btn" disabled={inUse} onClick={onDelete} aria-label={`Excluir ${item.name}`}><Trash2 size={16} /></button>}
    </form>
  );
}

function SupplierForm({ item, categories, onClose, onSave }: { item?: Supplier; categories: SupplierCategory[]; onClose: () => void; onSave: (s: Supplier) => void }) {
  const [f, setF] = useState({
    name: item?.name ?? "", categoryId: item?.categoryId ?? categories[0]?.id ?? "", contactPerson: item?.contactPerson ?? "",
    city: item?.city ?? "", phone: item?.phone ?? "", whatsapp: item?.whatsapp ?? "", tags: item?.tags.join(", ") ?? "",
  });
  const input = (key: keyof typeof f, label: string, hint?: string, required = false) => (
    <Field label={label} hint={hint}>
      <input className="input" value={f[key]} required={required} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </Field>
  );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    const { whatsapp, ...rest } = f;
    const { whatsapp: _old, ...base } = item ?? { id: crypto.randomUUID(), favorite: false, createdAt: today(), whatsapp: "" };
    onSave({ ...base, ...rest, name: f.name.trim(), tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean), ...(whatsapp.trim() ? { whatsapp: whatsapp.trim() } : {}) });
  };
  return (
    <Modal title={item ? "Editar fornecedor" : "Novo fornecedor"} onClose={onClose}>
      <form className="sup-form" onSubmit={submit}>
        {input("name", "Nome", undefined, true)}
        <Field label="Categoria">
          <select className="input" value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <div className="form-row">{input("contactPerson", "Contato")}{input("city", "Cidade")}</div>
        <div className="form-row">{input("phone", "Telefone", "Com DDI: +55 44 …")}{input("whatsapp", "WhatsApp", "Vazio usa o telefone")}</div>
        {input("tags", "Tags", "Separe por vírgulas")}
        <button className="btn btn-primary">Salvar fornecedor</button>
      </form>
    </Modal>
  );
}
