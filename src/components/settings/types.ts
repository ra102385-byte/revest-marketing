/** Cada aba do modal expõe `save()` (botão "Salvar alterações" do rodapé), `isDirty()` e, só nas Preferências, `restore()`. */
export type TabHandle = { save: () => Promise<boolean>; restore?: () => Promise<void>; isDirty?: () => boolean };
export type TabProps = { ref?: React.Ref<TabHandle>; onBusy: (busy: boolean) => void };
