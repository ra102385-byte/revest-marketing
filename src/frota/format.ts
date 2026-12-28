export const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''
export const toLocal = (iso?: string | null) => {
  const d = iso ? new Date(iso) : new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export const toIso = (local: string) => new Date(local).toISOString()
export const km = (n: number) => n.toLocaleString('pt-BR')
