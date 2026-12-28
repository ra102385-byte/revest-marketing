import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileUp, Sparkles, Upload } from "lucide-react";
import { api, type ActivityType } from "../api";
import { BIRTHDAY_TYPE, lineHasNoYear } from "./CalendarModals";
import { executeImport, fetchExistingSnapshot } from "../lib/io/adapters";
import { detectImportType } from "../lib/io/detectType";
import { buildImportPreview, type ExistingSnapshot } from "../lib/io/parsers";
import {
  MATERIAL_SUBTABS,
  subtabLabel,
  type ImportMode,
  type ImportTarget,
  type IoModule,
  type MaterialSubtab,
} from "../lib/io/types";
import { useConfirm } from "./confirm";
import { useToast } from "./toast";
import { Field, Modal } from "./ui";

const MODULE_LABELS: Record<IoModule, string> = {
  calendar: "Calendário",
  materials: "Materiais",
  suppliers: "Fornecedores",
};

const TARGET_OPTIONS: { value: ImportTarget; label: string }[] = [
  { value: "auto", label: "Detectar automaticamente" },
  { value: "calendar", label: "Calendário" },
  { value: "materials", label: "Materiais" },
  { value: "suppliers", label: "Fornecedores" },
];

export function UniversalImportModal({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone?: (module: IoModule) => void;
}) {
  const toast = useToast();
  const ask = useConfirm();
  const fileRef = useRef<HTMLInputElement>(null);

  const [target, setTarget] = useState<ImportTarget>("auto");
  const [subtab, setSubtab] = useState<MaterialSubtab>("materiais");
  const [mode, setMode] = useState<ImportMode>("merge");
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | undefined>(undefined);

  // Opções específicas do Calendário (preserva 100% do fluxo original)
  const [types, setTypes] = useState<ActivityType[]>([]);
  const [stores, setStores] = useState<string[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [typeId, setTypeId] = useState<number | "">("");
  const [repeat, setRepeat] = useState<boolean | null>(null);
  const [selStores, setSelStores] = useState<string[]>([]);
  const [selPeople, setSelPeople] = useState<string[]>([]);
  const [newPerson, setNewPerson] = useState("");

  // Snapshots existentes para prévia e detecção de duplicatas
  const [snapshots, setSnapshots] = useState<Record<string, ExistingSnapshot>>({});
  const [loadingSnap, setLoadingSnap] = useState(false);

  const [busy, setBusy] = useState(false);
  const [resultMsg, setResultMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Carrega metadados do Calendário (tipos, lojas, responsáveis) ao abrir
  useEffect(() => {
    let alive = true;
    Promise.all([api.listTypes(), api.calendarStores(), api.listUsers()])
      .then(([t, s, u]) => {
        if (!alive) return;
        setTypes(t);
        setStores(s);
        setPeople(u.map((x) => x.name));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // Detecção automática em tempo real
  const detection = useMemo(() => detectImportType(rawText, fileName), [rawText, fileName]);
  const effectiveModule: IoModule = target === "auto" ? (detection.module ?? "calendar") : target;
  const effectiveSubtab: MaterialSubtab =
    effectiveModule === "materials"
      ? target === "auto" && detection.subtab
        ? detection.subtab
        : subtab
      : "materiais";

  // Sincroniza o seletor de subaba quando a detecção automática identifica uma subaba específica
  useEffect(() => {
    if (target === "auto" && detection.module === "materials" && detection.subtab) {
      setSubtab(detection.subtab);
    }
  }, [target, detection.module, detection.subtab]);

  // Busca dados existentes do destino ativo para prévia precisa
  const snapKey = effectiveModule === "materials" ? `materials:${effectiveSubtab}` : effectiveModule;
  useEffect(() => {
    if (snapshots[snapKey]) return;
    let alive = true;
    setLoadingSnap(true);
    fetchExistingSnapshot(effectiveModule, effectiveSubtab)
      .then((snap) => {
        if (!alive) return;
        setSnapshots((prev) => ({ ...prev, [snapKey]: snap }));
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingSnap(false);
      });
    return () => {
      alive = false;
    };
  }, [effectiveModule, effectiveSubtab, snapKey, snapshots]);

  const lines = useMemo(() => rawText.split(/\r?\n/).filter((l) => l.trim()), [rawText]);
  const autoRepeat = lines.length === 0 || lines.some(lineHasNoYear);
  const repeatOn = repeat ?? autoRepeat;
  const selectedType = types.find((t) => t.id === typeId);
  const isBirthday = selectedType?.name.toLowerCase() === BIRTHDAY_TYPE.toLowerCase();

  // Prévia obrigatória antes de gravar
  const preview = useMemo(() => {
    return buildImportPreview({
      rawText,
      format: detection.format,
      module: effectiveModule,
      subtab: effectiveSubtab,
      calendarOpts: {
        typeId,
        typeName: selectedType?.name,
        isBirthday,
        repeatYearly: repeatOn,
        stores: selStores,
        responsibles: selPeople,
      },
      existing: snapshots[snapKey] ?? {},
    });
  }, [rawText, detection.format, effectiveModule, effectiveSubtab, typeId, selectedType?.name, isBirthday, repeatOn, selStores, selPeople, snapshots, snapKey]);

  const handleFile = async (file?: File) => {
    if (!file) return;
    setErrorMsg("");
    setResultMsg("");
    setFileName(file.name);
    try {
      const content = await file.text();
      setRawText(content);
    } catch {
      setErrorMsg("Não foi possível ler o arquivo selecionado.");
    }
  };

  const addPerson = (name: string) => {
    const n = name.trim();
    if (n && !selPeople.includes(n)) setSelPeople([...selPeople, n]);
    setNewPerson("");
  };

  async function runBirthdaysSeed() {
    setBusy(true);
    setErrorMsg("");
    setResultMsg("");
    try {
      const r = await api.seedBirthdays();
      setResultMsg(`${r.added} cidade(s) importada(s), ${r.skipped} duplicado(s) ignorado(s).`);
      window.dispatchEvent(new Event("calendar:refresh"));
      onDone?.("calendar");
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
    setBusy(false);
  }

  async function handleConfirmImport() {
    setErrorMsg("");
    setResultMsg("");

    if (!rawText.trim()) {
      setErrorMsg("Cole os dados ou selecione um arquivo para importar.");
      return;
    }
    if (effectiveModule === "calendar" && preview.isClassicCalendarText && !typeId) {
      setErrorMsg("Escolha o tipo de atividade para importar a lista.");
      return;
    }
    if (preview.validCount === 0) {
      setErrorMsg("Nenhum item válido encontrado na prévia. Corrija os erros antes de continuar.");
      return;
    }

    if (mode === "replace") {
      const destino =
        effectiveModule === "materials"
          ? `${MODULE_LABELS[effectiveModule]} (${subtabLabel(effectiveSubtab)})`
          : MODULE_LABELS[effectiveModule];
      const ok = await ask(
        `Substituir todos os dados de "${destino}"? Isso vai apagar os registros atuais antes de importar os ${preview.validCount} novos itens.`,
        { confirmLabel: "Sim, substituir tudo", danger: true },
      );
      if (!ok) return;
    }

    setBusy(true);
    try {
      const res = await executeImport({
        preview,
        mode,
        rawText,
        calendarOpts: {
          typeId,
          repeatYearly: repeatOn,
          stores: selStores,
          responsibles: selPeople,
        },
      });

      // Atualiza snapshot local para refletir o novo estado
      setSnapshots((prev) => {
        const next = { ...prev };
        delete next[snapKey];
        return next;
      });

      const parts: string[] = [];
      if (res.added) parts.push(`${res.added} adicionado(s)`);
      if (res.updated) parts.push(`${res.updated} atualizado(s)`);
      if (res.skipped) parts.push(`${res.skipped} duplicado(s) ignorado(s)`);
      if (res.removed) parts.push(`${res.removed} removido(s)`);
      const summary = parts.length ? parts.join(", ") + "." : "Nenhuma alteração aplicada.";
      setResultMsg(summary);
      if (res.errors.length) {
        setErrorMsg(res.errors.slice(0, 3).join(" | ") + (res.errors.length > 3 ? "…" : ""));
      } else if (res.added || res.updated) {
        toast("Importação concluída com sucesso.");
        setRawText("");
        setFileName(undefined);
      }
      onDone?.(effectiveModule);
    } catch (e) {
      setErrorMsg((e as Error).message);
    }
    setBusy(false);
  }

  return (
    <Modal
      title="Importar dados"
      subtitle="Importe atividades, materiais ou fornecedores a partir de texto, CSV, TSV ou backup JSON."
      onClose={onClose}
      wide="xl"
    >
      <div className="form io-form">
        {/* Seletor de destino no topo */}
        <div className="io-target-bar">
          <div className="io-target-pills" role="radiogroup" aria-label="Destino da importação">
            {TARGET_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={target === opt.value}
                className={`chip ${target === opt.value ? "is-active" : ""}`}
                onClick={() => setTarget(opt.value)}
                disabled={busy}
              >
                {opt.value === "auto" && <Sparkles size={14} aria-hidden />}
                {opt.label}
              </button>
            ))}
          </div>

          {effectiveModule === "materials" && (
            <Field label="Subaba de Materiais">
              <select
                className="input"
                value={effectiveSubtab}
                onChange={(e) => {
                  if (target === "auto") setTarget("materials");
                  setSubtab(e.target.value as MaterialSubtab);
                }}
                disabled={busy}
              >
                {MATERIAL_SUBTABS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>

        {/* Banner de detecção automática */}
        {rawText.trim() && (
          <div className="io-detect-banner">
            <Sparkles size={16} aria-hidden />
            <div className="io-detect-text">
              <strong>
                {target === "auto" ? "Destino detectado: " : "Destino selecionado: "}
                {MODULE_LABELS[effectiveModule]}
                {effectiveModule === "materials" ? ` → ${subtabLabel(effectiveSubtab)}` : ""}
              </strong>
              <span>{detection.reason}</span>
            </div>
            <span className="io-format-pill">{detection.format.toUpperCase()}</span>
          </div>
        )}

        {/* Entrada: upload + área para colar */}
        <div className="io-input-head">
          <span className="field-label">Arquivo ou texto *</span>
          <div className="io-upload-actions">
            {fileName && <span className="muted io-filename">{fileName}</span>}
            <label className="btn btn-ghost btn-sm io-file-btn">
              <FileUp size={15} aria-hidden /> Escolher arquivo (.json, .csv, .tsv, .txt)
              <input
                ref={fileRef}
                type="file"
                accept=".json,.csv,.tsv,.txt,application/json,text/csv,text/tab-separated-values,text/plain"
                onChange={(e) => {
                  handleFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
                disabled={busy}
              />
            </label>
          </div>
        </div>

        <textarea
          className="input io-textarea"
          rows={6}
          value={rawText}
          onChange={(e) => {
            setRawText(e.target.value);
            if (!e.target.value.trim()) setFileName(undefined);
          }}
          placeholder={
            effectiveModule === "calendar"
              ? "Dia do Cliente;15/09\nMaringá;PR;10/05\nInauguração Loja Nova;02/03/2027"
              : effectiveModule === "suppliers"
                ? "nome;categoria;cidade;telefone;contato;tags\nGráfica Exemplo;Gráfica;Maringá;(44) 99999-0000;Ana;folder, flyer"
                : effectiveSubtab === "plotagens"
                  ? "placa;modelo;unidade;motorista;observacoes\nABC1D23;Fiat Strada;Maringá;João;Plotagem nova"
                  : "item;quantidade;categoria;localizacao\nWindbanner 2m;4;Banner / faixa;Depósito"
          }
          disabled={busy}
        />

        {/* Opções preservadas do Calendário */}
        {effectiveModule === "calendar" && (
          <div className="io-calendar-opts">
            <Field label={preview.isClassicCalendarText ? "Tipo de atividade *" : "Tipo de atividade padrão (se não vier no arquivo)"}>
              <select
                className="input"
                value={typeId}
                onChange={(e) => setTypeId(e.target.value ? Number(e.target.value) : "")}
                disabled={busy}
              >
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
                <button type="button" className="btn btn-dark btn-sm" disabled={busy} onClick={runBirthdaysSeed}>
                  Carregar aniversários
                </button>
              </div>
            )}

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
                  <button
                    type="button"
                    key={st}
                    className={`chip ${selStores.includes(st) ? "is-active" : ""}`}
                    onClick={() => setSelStores((l) => (l.includes(st) ? l.filter((x) => x !== st) : [...l, st]))}
                    disabled={busy}
                  >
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
                  <button
                    type="button"
                    key={p}
                    className="chip is-active"
                    onClick={() => setSelPeople((l) => l.filter((x) => x !== p))}
                    disabled={busy}
                    title="Clique para remover"
                  >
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
          </div>
        )}

        {/* Prévia obrigatória antes de gravar */}
        {rawText.trim() && (
          <div className="io-preview-box">
            <div className="io-preview-head">
              <strong>Prévia da importação</strong>
              {loadingSnap && <span className="muted">Verificando duplicatas…</span>}
            </div>

            <div className="io-preview-stats">
              <div className="io-stat">
                <span>Válidos</span>
                <strong>{preview.validCount}</strong>
              </div>
              <div className="io-stat">
                <span>Novos</span>
                <strong>{preview.newCount}</strong>
              </div>
              <div className="io-stat">
                <span>A atualizar</span>
                <strong>{preview.updateCount}</strong>
              </div>
              <div className="io-stat">
                <span>Duplicados</span>
                <strong>{preview.duplicateCount}</strong>
              </div>
              <div className={`io-stat ${preview.issues.some((i) => i.severity === "error") ? "is-err" : ""}`}>
                <span>Erros / avisos</span>
                <strong>{preview.issues.length}</strong>
              </div>
            </div>

            {preview.sample.length > 0 && (
              <ul className="io-sample-list">
                {preview.sample.map((item, idx) => (
                  <li key={idx} className="io-sample-row">
                    <CheckCircle2 size={14} aria-hidden />
                    <span className="io-sample-label">{item.label}</span>
                    <span className="io-sample-detail">{item.detail}</span>
                    <span className={`io-status-tag is-${item.status}`}>
                      {item.status === "novo" ? "Novo" : item.status === "atualizar" ? "Atualizar" : "Duplicado"}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {preview.issues.length > 0 && (
              <div className="io-issues">
                <div className="io-issues-title">
                  <AlertTriangle size={14} aria-hidden /> Ocorrências encontradas ({preview.issues.length})
                </div>
                <ul>
                  {preview.issues.slice(0, 6).map((iss, idx) => (
                    <li key={idx} className={iss.severity === "error" ? "is-error" : "is-warn"}>
                      Linha {iss.line}: {iss.message}
                    </li>
                  ))}
                  {preview.issues.length > 6 && <li className="muted">… e mais {preview.issues.length - 6} ocorrência(s).</li>}
                </ul>
              </div>
            )}

            {/* Escolha do modo de importação */}
            <div className="io-mode-row">
              <span className="field-label">Modo de importação</span>
              <div className="io-mode-options">
                <label className={`io-mode-card ${mode === "merge" ? "is-active" : ""}`}>
                  <input type="radio" name="import-mode" checked={mode === "merge"} onChange={() => setMode("merge")} disabled={busy} />
                  <div>
                    <strong>Mesclar / Atualizar (Recomendado)</strong>
                    <small>Mantém o que já existe, atualiza correspondências e adiciona novos itens.</small>
                  </div>
                </label>
                <label className={`io-mode-card is-danger ${mode === "replace" ? "is-active" : ""}`}>
                  <input type="radio" name="import-mode" checked={mode === "replace"} onChange={() => setMode("replace")} disabled={busy} />
                  <div>
                    <strong>Substituir tudo</strong>
                    <small>Apaga os dados atuais do destino escolhido e grava apenas esta importação.</small>
                  </div>
                </label>
              </div>
            </div>
          </div>
        )}

        {resultMsg && <p className="form-ok">{resultMsg}</p>}
        {errorMsg && <p className="form-error">{errorMsg}</p>}

        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Fechar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !rawText.trim() || preview.validCount === 0}
            onClick={handleConfirmImport}
          >
            <Upload size={15} aria-hidden />
            {busy ? "Importando…" : `Confirmar importação (${preview.validCount})`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
