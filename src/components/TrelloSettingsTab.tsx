import { useState } from "react";
import { RefreshCw } from "lucide-react";
import type { ActivityType } from "../api";
import { DEFAULT_TRELLO_CONFIG, type TrelloSyncConfig } from "../trello";

const KNOWN_LISTS = [
  "Backlog",
  "Planejamentos",
  "IDEIAS",
  "Recorrente",
  "Pausadas",
  "Reuniões",
  "Finalizadas",
  "2027",
  "Ketlyn",
  "Gabi",
  "Gi",
  "Gabriel",
  "Prata",
  "Pedro",
];

export function TrelloSettingsTab({
  value,
  types,
  onChange,
  onSyncNow,
}: {
  value?: TrelloSyncConfig;
  types: ActivityType[];
  onChange: (next: TrelloSyncConfig) => void;
  onSyncNow: () => Promise<number>;
}) {
  const cfg = { ...DEFAULT_TRELLO_CONFIG, ...value };
  const [syncing, setSyncing] = useState(false);
  const [status, setStatus] = useState("");

  const toggleIgnored = (name: string) => {
    const exists = cfg.ignoredListNames.includes(name);
    onChange({
      ...cfg,
      ignoredListNames: exists
        ? cfg.ignoredListNames.filter((x) => x !== name)
        : [...cfg.ignoredListNames, name],
    });
  };

  const handleSync = async () => {
    setSyncing(true);
    setStatus("");
    try {
      const count = await onSyncNow();
      setStatus(`Sincronizado: ${count} cartão(ões) elegíveis.`);
    } catch (e) {
      setStatus((e as Error).message || "Erro ao sincronizar.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="st-pane">
      <section className="st-card">
        <div className="st-card-head">
          <div>
            <h3 className="st-h">Trello — Revest Mkt</h3>
            <p className="st-hint">Credenciais ficam nas variáveis de ambiente da Netlify (nunca no front).</p>
          </div>
          <button type="button" className="st-add-btn" onClick={handleSync} disabled={syncing}>
            <RefreshCw size={15} /> {syncing ? "Sincronizando..." : "Sincronizar agora"}
          </button>
        </div>

        <label className="st-switch-row">
          <input
            type="checkbox"
            className="st-switch"
            checked={cfg.enabled}
            onChange={(e) => onChange({ ...cfg, enabled: e.target.checked })}
          />
          <span>Ativar integração com o calendário</span>
        </label>

        <label className="st-switch-row">
          <input
            type="checkbox"
            className="st-switch"
            checked={cfg.onlyWithDue}
            onChange={(e) => onChange({ ...cfg, onlyWithDue: e.target.checked })}
          />
          <span>Sincronizar apenas cartões com data de entrega (due)</span>
        </label>

        {cfg.lastSyncedAt && (
          <p className="st-last">Última sincronização: {new Date(cfg.lastSyncedAt).toLocaleString("pt-BR")}</p>
        )}
        {status && <p className="st-note" role="status">{status}</p>}
      </section>

      <section className="st-card">
        <h3 className="st-h">Listas ignoradas na sincronização</h3>
        <div className="st-chips">
          {KNOWN_LISTS.map((name) => {
            const ignored = cfg.ignoredListNames.includes(name);
            return (
              <button
                key={name}
                type="button"
                className={`st-cat ${ignored ? "is-on" : ""}`}
                onClick={() => toggleIgnored(name)}
              >
                {name} {ignored ? "· ignorada" : ""}
              </button>
            );
          })}
        </div>
      </section>

      <section className="st-card">
        <h3 className="st-h">Mapear listas de fluxo → Tipo de atividade</h3>
        <div className="st-grid">
          {["Planejamentos", "Reuniões", "Recorrente", "2027"].map((listName) => (
            <label key={listName} className="st-field">
              <span>{listName}</span>
              <select
                className="input"
                value={cfg.flowTypeMap[listName] ?? ""}
                onChange={(e) =>
                  onChange({
                    ...cfg,
                    flowTypeMap: {
                      ...cfg.flowTypeMap,
                      [listName]: Number(e.target.value) || 0,
                    },
                  })
                }
              >
                <option value="">Padrão do calendário</option>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
