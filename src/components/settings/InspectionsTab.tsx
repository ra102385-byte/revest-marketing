import { useEffect, useImperativeHandle, useState } from "react";
import { Check } from "lucide-react";
import { api } from "../../api";
import { useAuth } from "../../auth";
import { DEFAULT_INSPECTION_DAYS, type InspectionDaysBySection, type InspectionSectionKey } from "../../lib";
import { useToast } from "../toast";
import { ErrorState } from "../ui";
import type { TabProps } from "./types";

const MIN_DAYS = 7;
const MAX_DAYS = 365;

const FIELDS: { key: InspectionSectionKey; label: string; hint: string; defaultDays: number }[] = [
  {
    key: "comunicacao_visual",
    label: "Comunicação visual",
    hint: "Lonas e painéis rodoviários (padrão: 30 dias)",
    defaultDays: DEFAULT_INSPECTION_DAYS.comunicacao_visual,
  },
  {
    key: "plotagens",
    label: "Plotagens",
    hint: "Adesivação da frota de veículos (padrão: 30 dias)",
    defaultDays: DEFAULT_INSPECTION_DAYS.plotagens,
  },
  {
    key: "materiais",
    label: "Materiais de MKT",
    hint: "Infláveis, tendas, lonas e displays (padrão: 90 dias)",
    defaultDays: DEFAULT_INSPECTION_DAYS.materiais,
  },
];

type Draft = Record<InspectionSectionKey, string>;

const toDraft = (d: InspectionDaysBySection): Draft => ({
  comunicacao_visual: String(d.comunicacao_visual),
  plotagens: String(d.plotagens),
  materiais: String(d.materiais),
});

/** Prazos de vistoria por seção (global, só administrador). */
export function InspectionsTab({ ref, onBusy }: TabProps) {
  const { inspectionDays, setInspectionDays } = useAuth();
  const toast = useToast();
  const [saved, setSaved] = useState<InspectionDaysBySection>(inspectionDays);
  const [draft, setDraft] = useState<Draft>(() => toDraft(inspectionDays));
  const [error, setError] = useState("");
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const load = () => {
    setError("");
    api
      .inspectionSettings()
      .then((res) => {
        setSaved(res.inspectionDaysBySection);
        setDraft(toDraft(res.inspectionDaysBySection));
        setInspectionDays(res.inspectionDaysBySection);
      })
      .catch((e) => setError((e as Error).message));
  };

  useEffect(load, []);

  useImperativeHandle(ref, () => ({
    isDirty: () =>
      FIELDS.some((f) => draft[f.key].trim() !== String(saved[f.key])),
    async restore() {
      setDraft(toDraft(DEFAULT_INSPECTION_DAYS));
      setSavedAt(null);
      toast("Valores padrão (30d / 90d) preenchidos. Clique em Salvar alterações para aplicar.");
    },
    async save() {
      const next = { ...DEFAULT_INSPECTION_DAYS };
      for (const f of FIELDS) {
        const raw = draft[f.key].trim();
        const num = Number(raw);
        if (!raw || !Number.isInteger(num) || num < MIN_DAYS || num > MAX_DAYS) {
          toast(`Prazo inválido em ${f.label}. Informe um número inteiro entre ${MIN_DAYS} e ${MAX_DAYS} dias.`, "error");
          return false;
        }
        next[f.key] = num;
      }

      onBusy(true);
      try {
        const res = await api.saveInspectionSettings(next);
        setSaved(res.inspectionDaysBySection);
        setDraft(toDraft(res.inspectionDaysBySection));
        setInspectionDays(res.inspectionDaysBySection);
        setSavedAt(new Date().toLocaleTimeString("pt-BR"));
        window.dispatchEvent(new Event("inventory:refresh"));
        toast("Prazos de vistoria salvos.");
        return true;
      } catch (e) {
        toast((e as Error).message, "error");
        return false;
      } finally {
        onBusy(false);
      }
    },
  }));

  if (error) return <ErrorState message={error} onRetry={load} title="Não foi possível carregar os prazos de vistoria" />;

  return (
    <div className="st-pane">
      <p className="st-lead">
        Prazo em dias para considerar uma vistoria vencida (entre {MIN_DAYS} e {MAX_DAYS} dias) — afeta filtros, pendências e o resumo semanal
      </p>

      <section className="st-card">
        <div className="st-card-head">
          <div>
            <h3 className="st-h">Prazo por seção</h3>
            <p className="st-hint">Itens sem vistoria ou com a última vistoria mais antiga que o prazo entram como pendentes.</p>
          </div>
          {savedAt && (
            <p className="st-last" role="status" aria-live="polite">
              <Check size={14} aria-hidden /> Salvo às {savedAt}
            </p>
          )}
        </div>

        <div className="st-grid">
          {FIELDS.map((f) => (
            <label key={f.key} className="st-field">
              <span>{f.label} (dias)</span>
              <input
                type="number"
                className="input"
                min={MIN_DAYS}
                max={MAX_DAYS}
                step={1}
                inputMode="numeric"
                value={draft[f.key]}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, [f.key]: e.target.value }));
                  setSavedAt(null);
                }}
              />
              <small className="st-muted">{f.hint}</small>
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
