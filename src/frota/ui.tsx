import type { ReactNode } from 'react'
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-slate-900/60 sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-white p-4 pb-8 sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold">{title}</h2>
          <button type="button" className="btn ghost" onClick={onClose}>Fechar</button>
        </div>
        {children}
      </div>
    </div>
  )
}
export const Field = ({ label, children }: { label: string; children: ReactNode }) =>
  <label className="mb-3 block"><span className="mb-1 block text-sm font-medium">{label}</span>{children}</label>

export const Plate = ({ value }: { value: string }) => (
  <span className="inline-block overflow-hidden rounded-md border-2 border-[#17212B] bg-white text-center">
    <span className="block h-1.5 bg-[#0B4F8A]" />
    <span className="block px-3 font-plate text-2xl tracking-wider">{value}</span>
  </span>
)
