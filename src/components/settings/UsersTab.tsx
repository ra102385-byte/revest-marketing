import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, Pencil, Plus, Trash2, UserPlus, X } from "lucide-react";
import { api, type AppUser, type Role } from "../../api";
import { useAuth } from "../../auth";
import { formatPhone } from "../../lib";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";

type Draft = { name: string; username: string; phone: string; email: string; password: string; role: Role };
const EMPTY: Draft = { name: "", username: "", phone: "", email: "", password: "", role: "editor" };

/** Gestão de usuários (somente administrador). As ações aqui valem na hora, sem depender do botão do rodapé. */
export function UsersTab() {
  const { user: me } = useAuth();
  const toast = useToast();
  const ask = useConfirm();
  const [users, setUsers] = useState<AppUser[] | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);

  const load = () => api.listUsers().then(setUsers).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const admins = (users ?? []).filter((u) => u.role === "admin").length;
  const isLastAdmin = (u: AppUser) => u.role === "admin" && admins <= 1;

  async function remove(u: AppUser) {
    if (!(await ask(`Remover o acesso de "${u.name}"?`))) return;
    try {
      await api.deleteUser(u.id);
      toast("Acesso removido.");
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  return (
    <div className="st-pane">
      <p className="st-lead">Gerenciamento de contas e perfis — exclusivo para administradores</p>

      <section className="st-card">
        <header className="st-card-head">
          <div>
            <h3 className="st-h">Usuários cadastrados</h3>
            <small className="st-muted">
              {users ? `${users.length} usuário${users.length === 1 ? "" : "s"} ativo${users.length === 1 ? "" : "s"} no sistema` : "Carregando…"}
            </small>
          </div>
          {!adding && (
            <button type="button" className="st-add-btn" onClick={() => { setAdding(true); setEditing(null); }}>
              <Plus size={16} strokeWidth={2.5} /> Adicionar novo usuário
            </button>
          )}
        </header>

        {adding && (
          <UserForm
            title="Novo usuário"
            onCancel={() => setAdding(false)}
            onSaved={() => {
              setAdding(false);
              toast("Usuário adicionado.");
              load();
            }}
          />
        )}

        {error && <p className="form-error">{error}</p>}

        <div className="st-table-wrap">
          <table className="st-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Usuário</th>
                <th>WhatsApp / Telefone</th>
                <th>E-mail</th>
                <th>Perfil</th>
                <th>Senha</th>
                <th className="st-right">Ações</th>
              </tr>
            </thead>
            <tbody>
              {(users ?? []).map((u) => (
                <UserRows key={u.id} u={u} me={me.id} editing={editing === u.id} lastAdmin={isLastAdmin(u)} onEdit={() => { setEditing(u.id); setAdding(false); }} onCancel={() => setEditing(null)} onRemove={() => remove(u)} onSaved={() => { setEditing(null); toast("Usuário atualizado."); load(); }} />
              ))}
            </tbody>
          </table>
        </div>
        <p className="st-note">Não é possível excluir ou rebaixar o único administrador ativo.</p>
      </section>
    </div>
  );
}

function UserRows({ u, me, editing, lastAdmin, onEdit, onCancel, onRemove, onSaved }: { u: AppUser; me: number; editing: boolean; lastAdmin: boolean; onEdit: () => void; onCancel: () => void; onRemove: () => void; onSaved: () => void }) {
  const self = u.id === me;
  return (
    <>
      <tr>
        <td>
          <span className="st-user">
            <span className="st-avatar" aria-hidden>{u.name.slice(0, 1).toUpperCase()}</span>
            <span>
              {u.name}
              {self && <small className="st-muted st-block-line">(Você)</small>}
            </span>
          </span>
        </td>
        <td>{u.username}</td>
        <td>{u.phone ? formatPhone(u.phone) : <span className="st-muted">—</span>}</td>
        <td>{u.email || <span className="st-muted">—</span>}</td>
        <td>
          <span className={`st-role st-role-${u.role}`}>{u.role === "admin" ? "Admin" : "Editor"}</span>
        </td>
        <td aria-label="Senha oculta">••••••••</td>
        <td className="st-right">
          <span className="st-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onEdit}>
              <Pencil size={13} /> Alterar
            </button>
            <button type="button" className="icon-btn icon-btn-sm st-trash" onClick={onRemove} disabled={self || lastAdmin} aria-label={`Remover ${u.name}`} title={self ? "Você não pode remover o próprio acesso" : lastAdmin ? "É o único administrador" : "Remover"}>
              <Trash2 size={16} />
            </button>
          </span>
        </td>
      </tr>
      {editing && (
        <tr className="st-edit-row">
          <td colSpan={7}>
            <UserForm title={`Alterar ${u.name}`} user={u} lastAdmin={lastAdmin} onCancel={onCancel} onSaved={onSaved} />
          </td>
        </tr>
      )}
    </>
  );
}

function UserForm({ title, user, lastAdmin, onCancel, onSaved }: { title: string; user?: AppUser; lastAdmin?: boolean; onCancel: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Draft>(user ? { name: user.name, username: user.username, phone: user.phone ? formatPhone(user.phone) : "", email: user.email ?? "", password: "", role: user.role } : EMPTY);
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((cur) => ({ ...cur, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      if (user) await api.updateUser(user.id, { name: d.name, username: d.username, phone: d.phone, email: d.email, role: d.role, ...(d.password ? { password: d.password } : {}) });
      else await api.createUser({ name: d.name, username: d.username, phone: d.phone, email: d.email, role: d.role, password: d.password });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  return (
    <form className="st-userform" onSubmit={submit}>
      <div className="st-userform-head">
        <b>{title}</b>
        <button type="button" className="icon-btn icon-btn-sm" onClick={onCancel} aria-label="Fechar formulário">
          <X size={16} />
        </button>
      </div>
      <div className="st-grid">
        <label className="st-field">
          <span>Nome</span>
          <input className="input" value={d.name} onChange={(e) => set("name", e.target.value)} required disabled={saving} />
        </label>
        <label className="st-field">
          <span>Login / Usuário</span>
          <input className="input" value={d.username} onChange={(e) => set("username", e.target.value)} autoCapitalize="none" placeholder="Ex.: maria" required disabled={saving} />
        </label>
        <label className="st-field">
          <span>WhatsApp / Telefone</span>
          <input className="input" value={d.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" placeholder="(44) 99123-4567" disabled={saving} />
        </label>
        <label className="st-field">
          <span>E-mail</span>
          <input className="input" type="email" value={d.email} onChange={(e) => set("email", e.target.value)} placeholder="nome@empresa.com" disabled={saving} />
        </label>
        <label className="st-field">
          <span>Senha</span>
          <span className="st-pass">
            <input className="input" type={show ? "text" : "password"} value={d.password} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" minLength={6} required={!user} placeholder={user ? "Deixe vazio para manter a atual" : "Mínimo de 6 caracteres"} disabled={saving} />
            <button type="button" className="icon-btn icon-btn-sm" onClick={() => setShow((s) => !s)} aria-label={show ? "Ocultar senha" : "Mostrar senha"}>
              {show ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </span>
        </label>
        <label className="st-field">
          <span>Perfil</span>
          <select className="input" value={d.role} onChange={(e) => set("role", e.target.value as Role)} disabled={saving || (!!user && lastAdmin)}>
            <option value="editor">Editor</option>
            <option value="admin">Admin</option>
          </select>
          {user && lastAdmin && <small className="st-muted">É o único administrador: o perfil não pode ser rebaixado.</small>}
        </label>
      </div>
      {error && <p className="form-error">{error}</p>}
      <div className="st-userform-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} disabled={saving}>
          Cancelar
        </button>
        <button className="btn btn-primary btn-sm" disabled={saving}>
          <UserPlus size={14} /> {user ? "Salvar usuário" : "Adicionar usuário"}
        </button>
      </div>
    </form>
  );
}
