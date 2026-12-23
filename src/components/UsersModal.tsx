import { useEffect, useState, type FormEvent } from "react";
import { api, type AppUser } from "../api";
import { useAuth } from "../auth";
import { Field, Modal } from "./ui";
import { useToast } from "./toast";

export function UsersModal({ onClose }: { onClose: () => void }) {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AppUser[] | null>(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();

  const load = () => api.listUsers().then(setUsers).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      await api.createUser({ name, username, password, role: "editor", phone: "", email: "" });
      setName("");
      setUsername("");
      setPassword("");
      toast("Usuário adicionado.");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
    setSaving(false);
  }

  async function remove(u: AppUser) {
    if (!confirm(`Remover o acesso de "${u.name}"?`)) return;
    try {
      await api.deleteUser(u.id);
      toast("Acesso removido.");
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  }

  return (
    <Modal title="Usuários com acesso" subtitle="Quem tem login para usar o sistema" onClose={onClose}>
      <ul className="user-list">
        {(users ?? []).map((u) => (
          <li key={u.id}>
            <span>
              <b>{u.name}</b> <small className="muted">{u.username}</small>
            </span>
            {u.id !== me.id ? (
              <button className="btn btn-ghost btn-sm btn-danger" onClick={() => remove(u)}>
                Remover
              </button>
            ) : (
              <small className="muted">você</small>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="form user-form">
        <Field label="Nome">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} required disabled={saving} />
        </Field>
        <div className="form-row">
          <Field label="Usuário">
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Ex: maria" autoCapitalize="none" required disabled={saving} />
          </Field>
          <Field label="Senha">
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={6} required disabled={saving} />
          </Field>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Fechar
          </button>
          <button className="btn btn-primary" disabled={saving}>
            Adicionar
          </button>
        </div>
      </form>
    </Modal>
  );
}
