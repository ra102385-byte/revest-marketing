import { useImperativeHandle, useState } from "react";
import { Check, Image as ImageIcon, List, Maximize2, Minimize2, RectangleHorizontal, Rows3 } from "lucide-react";
import type { CalendarWidth, ItemSize, TabsLayout, Theme } from "../../api";
import { DEFAULT_PREFS, usePreferences } from "../../preferences";
import { useToast } from "../toast";
import { useConfirm } from "../confirm";
import type { TabProps } from "./types";

const THEMES: { value: Theme; label: string }[] = [
  { value: "gradient", label: "Degradê padrão" },
  { value: "cream", label: "Creme" },
  { value: "white", label: "Branco" },
  { value: "dark", label: "Escuro" },
];
const SIZES: { value: ItemSize; label: string; hint: string; icon: React.ReactNode }[] = [
  { value: "small", label: "Ícones pequenos", hint: "Lista compacta", icon: <List size={20} /> },
  { value: "medium", label: "Ícones médios", hint: "Formato intermediário", icon: <Rows3 size={20} /> },
  { value: "large", label: "Ícones grandes", hint: "Card com capa em destaque", icon: <ImageIcon size={20} /> },
];
const CALENDAR_WIDTHS: { value: CalendarWidth; label: string; hint: string; icon: React.ReactNode }[] = [
  { value: "compact", label: "Compacto", hint: "Centralizado e mais focado", icon: <Minimize2 size={20} /> },
  { value: "medium", label: "Médio", hint: "Largura intermediária centralizada", icon: <RectangleHorizontal size={20} /> },
  { value: "full", label: "Tela cheia", hint: "Ocupa toda a largura disponível", icon: <Maximize2 size={20} /> },
];

/** Preferências pessoais: tudo daqui vale só para a conta logada (user_preferences). */
export function PreferencesTab({ ref, onBusy }: TabProps) {
  const { prefs, previewTheme, save, reset } = usePreferences();
  const toast = useToast();
  const ask = useConfirm();
  const [theme, setTheme] = useState<Theme>(prefs.theme);
  const [layout, setLayout] = useState<TabsLayout>(prefs.tabsLayout);
  const [size, setSize] = useState<ItemSize>(prefs.itemSize);
  const [calendarWidth, setCalendarWidth] = useState<CalendarWidth>(prefs.calendarWidth);
  const [autoFill, setAutoFill] = useState(prefs.autoFillName);

  useImperativeHandle(ref, () => ({
    restore,
    isDirty: () =>
      theme !== prefs.theme ||
      layout !== prefs.tabsLayout ||
      size !== prefs.itemSize ||
      calendarWidth !== prefs.calendarWidth ||
      autoFill !== prefs.autoFillName,
    async save() {
      onBusy(true);
      try {
        await save({ theme, tabsLayout: layout, itemSize: size, calendarWidth, autoFillName: autoFill });
        toast("Preferências salvas.");
        return true;
      } catch (err) {
        toast((err as Error).message, "error");
        return false;
      } finally {
        onBusy(false);
      }
    },
  }));

  const pickTheme = (t: Theme) => {
    setTheme(t);
    previewTheme(t); // prévia ao clicar; Cancelar/fechar sem salvar volta ao tema salvo
  };

  async function restore() {
    if (!(await ask("Restaurar as suas preferências para o padrão? Isso não afeta outros usuários nem os cadastros.", { confirmLabel: "Restaurar", danger: false }))) return;
    onBusy(true);
    try {
      await reset();
      setTheme(DEFAULT_PREFS.theme);
      setLayout(DEFAULT_PREFS.tabsLayout);
      setSize(DEFAULT_PREFS.itemSize);
      setCalendarWidth(DEFAULT_PREFS.calendarWidth);
      setAutoFill(DEFAULT_PREFS.autoFillName);
      toast("Preferências restauradas para o padrão.");
    } catch (err) {
      toast((err as Error).message, "error");
    }
    onBusy(false);
  }

  return (
    <div className="st-pane">
      <p className="st-lead">Preferências pessoais — afeta apenas a sua conta</p>

      <section className="st-block">
        <h3 className="st-h">Tema / Fundo</h3>
        <div className="st-theme-grid" role="radiogroup" aria-label="Tema">
          {THEMES.map((t) => (
            <button key={t.value} type="button" role="radio" aria-checked={theme === t.value} className={`st-theme ${theme === t.value ? "is-on" : ""}`} onClick={() => pickTheme(t.value)}>
              <span className={`st-swatch st-swatch-${t.value}`} aria-hidden>
                {t.value === "dark" && (
                  <>
                    <i className="st-sw-bar" />
                    <i className="st-sw-row" />
                    <i className="st-sw-row" />
                  </>
                )}
              </span>
              <span className="st-theme-label">{t.label}</span>
              {theme === t.value && (
                <span className="st-theme-check" aria-hidden>
                  <Check size={13} strokeWidth={3} />
                </span>
              )}
            </button>
          ))}
        </div>
      </section>

      <section className="st-block">
        <h3 className="st-h">Layout do menu de abas</h3>
        <div className="st-opt-row" role="radiogroup" aria-label="Layout do menu de abas">
          {(
            [
              { value: "extended", label: "Estendida", hint: "Mantém todas as abas abertas lado a lado na barra" },
              { value: "compact", label: "Compacta", hint: "Agrupa o inventário sob “Materiais” com menu lateral" },
            ] as { value: TabsLayout; label: string; hint: string }[]
          ).map((o) => (
            <button key={o.value} type="button" role="radio" aria-checked={layout === o.value} className={`st-opt ${layout === o.value ? "is-on" : ""}`} onClick={() => setLayout(o.value)}>
              <span className="st-radio" aria-hidden />
              <span className="st-opt-text">
                <b>{o.label}</b>
                <small>{o.hint}</small>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="st-block">
        <h3 className="st-h">Tamanho dos itens nas listagens</h3>
        <div className="st-seg" role="radiogroup" aria-label="Tamanho dos itens">
          {SIZES.map((o) => (
            <button key={o.value} type="button" role="radio" aria-checked={size === o.value} className={`st-seg-btn ${size === o.value ? "is-on" : ""}`} onClick={() => setSize(o.value)}>
              {o.icon}
              <span className="st-opt-text">
                <b>
                  {o.label}
                  {o.value === "large" ? " (padrão)" : ""}
                </b>
                <small>{o.hint}</small>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="st-block">
        <h3 className="st-h">Largura / tamanho do Calendário</h3>
        <div className="st-seg" role="radiogroup" aria-label="Largura do Calendário">
          {CALENDAR_WIDTHS.map((o) => (
            <button key={o.value} type="button" role="radio" aria-checked={calendarWidth === o.value} className={`st-seg-btn ${calendarWidth === o.value ? "is-on" : ""}`} onClick={() => setCalendarWidth(o.value)}>
              {o.icon}
              <span className="st-opt-text">
                <b>
                  {o.label}
                  {o.value === "full" ? " (padrão)" : ""}
                </b>
                <small>{o.hint}</small>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="st-block">
        <h3 className="st-h">Preenchimento automático</h3>
        <label className="st-switch-row">
          <input type="checkbox" className="st-switch" checked={autoFill} onChange={(e) => setAutoFill(e.target.checked)} />
          <span className="st-opt-text">
            <b>Pré-preencher Responsável / Vistoriador com meu nome</b>
            <small>Preenche automaticamente em vistorias, movimentações e reservas usando seu nome de cadastro</small>
          </span>
        </label>
      </section>
    </div>
  );
}
