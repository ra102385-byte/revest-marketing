/** Cada aba do modal expõe `save()` (botão "Salvar alterações" do rodapé) e, só nas Preferências, `restore()`. */
export type TabHandle = { save: () => Promise<boolean>; restore?: () => Promise<void> };
export type TabProps = { ref?: React.Ref<TabHandle>; onBusy: (busy: boolean) => void };
