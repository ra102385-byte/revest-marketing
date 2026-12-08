import { useState, type FormEvent } from "react";
import { Lock, User } from "lucide-react";
import { api, type AppUser } from "../api";

const LOGOS = ["/logos/revest.png", "/logos/red.jpg", "/logos/atelier.jpg"];

export function LoginPage({ needsSetup, onLogin }: { needsSetup: boolean; onLogin: (u: AppUser) => void }) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      onLogin(needsSetup ? await api.setup({ name, username, password }) : await api.login(username, password));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-bg" aria-hidden>
        {Array.from({ length: 30 }).map((_, i) => (
          <img key={i} src={LOGOS[i % LOGOS.length]} alt="" loading="lazy" />
        ))}
      </div>
      <form className="login-card" onSubmit={submit}>
        <div className="login-logos">
          {LOGOS.map((l) => (
            <img key={l} src={l} alt="" />
          ))}
        </div>
        <h1>Grupo Revest</h1>
        <p className="muted">{needsSetup ? "Primeiro acesso: crie o usuário administrador." : "Entre com seu usuário e senha."}</p>

        {needsSetup && (
          <label className="login-field">
            <User size={17} />
            <input className="login-input" placeholder="Seu nome" value={name} onChange={(e) => setName(e.target.value)} required autoFocus disabled={busy} />
          </label>
        )}
        <label className="login-field">
          <User size={17} />
          <input
            className="login-input"
            placeholder="Usuário"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            required
            autoFocus={!needsSetup}
            disabled={busy}
          />
        </label>
        <label className="login-field">
          <Lock size={17} />
          <input
            className="login-input"
            type="password"
            placeholder={needsSetup ? "Senha (mínimo 6 caracteres)" : "Senha"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={needsSetup ? "new-password" : "current-password"}
            required
            disabled={busy}
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary login-btn" disabled={busy}>
          {busy ? "Entrando…" : needsSetup ? "Criar acesso e entrar" : "Entrar"}
        </button>
      </form>
    </div>
  );
}
