import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download, FileSpreadsheet, FileText, PackageCheck } from "lucide-react";
import { fetchExportDataset, filterExportDataset } from "../lib/io/adapters";
import { copyToClipboard, downloadTextFile, formatExportOutput, type ExportDataset } from "../lib/io/exporters";
import { MATERIAL_SUBTABS, type ExportScope, type MaterialSubtab } from "../lib/io/types";
import { useToast } from "./toast";
import { Field, Modal } from "./ui";

const SCOPE_OPTIONS: { value: ExportScope; label: string; hint: string }[] = [
  { value: "all", label: "Tudo (Backup completo)", hint: "Calendário, todas as 7 subabas de Materiais e Fornecedores" },
  { value: "calendar", label: "Apenas Calendário", hint: "Atividades, tipos, lojas, responsáveis e repetições" },
  { value: "materials", label: "Apenas Materiais", hint: "Todas as 7 subabas ou uma subaba específica" },
  { value: "suppliers", label: "Apenas Fornecedores", hint: "Fornecedores, categorias, tags, contatos e favoritos" },
];

const FORMAT_OPTIONS: { value: "json" | "csv" | "tsv"; label: string; desc: string }[] = [
  { value: "json", label: "JSON (Backup)", desc: "Versionado com metadados para reimportação perfeita" },
  { value: "csv", label: "CSV (Excel)", desc: "Separado por ponto e vírgula, UTF-8 com BOM" },
  { value: "tsv", label: "TSV (Planilhas)", desc: "Separado por tabulação, ideal para Google Sheets" },
];

export function UniversalExportModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [scope, setScope] = useState<ExportScope>("all");
  const [subtab, setSubtab] = useState<MaterialSubtab | "all">("all");
  const [format, setFormat] = useState<"json" | "csv" | "tsv">("json");

  const [fullDataset, setFullDataset] = useState<ExportDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    fetchExportDataset("all", "all")
      .then((d) => {
        if (alive) setFullDataset(d);
      })
      .catch((e) => {
        if (alive) setError((e as Error).message || "Não foi possível carregar os dados para exportação.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const dataset = useMemo(() => {
    if (!fullDataset) return null;
    return filterExportDataset(fullDataset, scope, subtab);
  }, [fullDataset, scope, subtab]);

  const output = useMemo(() => {
    if (!dataset) return null;
    return formatExportOutput({ scope, subtab, format, dataset });
  }, [dataset, scope, subtab, format]);

  const handleCopy = async () => {
    if (!output) return;
    const ok = await copyToClipboard(output.content);
    if (ok) {
      setCopied(true);
      toast("Conteúdo copiado para a área de transferência.");
      setTimeout(() => setCopied(false), 2000);
    } else {
      toast("Não foi possível copiar automaticamente.", "error");
    }
  };

  const handleDownload = () => {
    if (!output) return;
    downloadTextFile(output.content, output.filename, output.mime);
    toast(`Arquivo ${output.filename} gerado.`);
  };

  return (
    <Modal
      title="Exportar dados"
      subtitle="Gere backups em JSON ou planilhas em CSV/TSV compatíveis com Excel e Google Sheets."
      onClose={onClose}
      wide
    >
      <div className="form io-form">
        <div className="field">
          <span className="field-label">Escopo da exportação</span>
          <div className="io-scope-grid">
            {SCOPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`io-scope-card ${scope === opt.value ? "is-active" : ""}`}
                onClick={() => setScope(opt.value)}
              >
                <strong>{opt.label}</strong>
                <small>{opt.hint}</small>
              </button>
            ))}
          </div>
        </div>

        {scope === "materials" && (
          <Field label="Subaba de Materiais">
            <select className="input" value={subtab} onChange={(e) => setSubtab(e.target.value as MaterialSubtab | "all")}>
              <option value="all">Todas as 7 subabas</option>
              {MATERIAL_SUBTABS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="field">
          <span className="field-label">Formato de saída</span>
          <div className="io-format-grid">
            {FORMAT_OPTIONS.map((f) => (
              <button
                key={f.value}
                type="button"
                className={`io-format-card ${format === f.value ? "is-active" : ""}`}
                onClick={() => setFormat(f.value)}
              >
                <div className="io-format-head">
                  {f.value === "json" ? <PackageCheck size={16} aria-hidden /> : f.value === "csv" ? <FileSpreadsheet size={16} aria-hidden /> : <FileText size={16} aria-hidden />}
                  <strong>{f.label}</strong>
                </div>
                <small>{f.desc}</small>
              </button>
            ))}
          </div>
        </div>

        {loading && <p className="muted">Preparando dados…</p>}
        {error && <p className="form-error">{error}</p>}

        {!loading && !error && output && (
          <div className="io-export-summary">
            <div>
              <strong>{output.itemCount}</strong> registro(s) pronto(s) para exportação
              <div className="muted">Arquivo: {output.filename}</div>
            </div>
            <span className="io-format-pill">{format.toUpperCase()}</span>
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Fechar
          </button>
          <button type="button" className="btn btn-ghost" disabled={loading || !output} onClick={handleCopy}>
            {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
            {copied ? "Copiado" : "Copiar"}
          </button>
          <button type="button" className="btn btn-primary" disabled={loading || !output} onClick={handleDownload}>
            <Download size={15} aria-hidden /> Baixar arquivo
          </button>
        </div>
      </div>
    </Modal>
  );
}
