import "./mercosul-plate.css";

export type PlateSize = "sm" | "md" | "lg";

/**
 * Bandeira do Brasil vetorial fiel (verde, losango amarelo, círculo azul e faixa branca),
 * usada na faixa superior da placa Mercosul sem depender de emoji.
 */
function BrazilFlag() {
  return (
    <svg className="mp-flag" viewBox="0 0 28 20" aria-hidden="true">
      <rect width="28" height="20" rx="1.5" fill="#009c3b" />
      <polygon points="14,2.2 25.2,10 14,17.8 2.8,10" fill="#ffdf00" />
      <circle cx="14" cy="10" r="4.3" fill="#002776" />
      <path d="M9.8 9.2c2.6-.9 5.8-.5 8.4 1.3" fill="none" stroke="#ffffff" strokeWidth="1.05" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Emblema compacto do Mercosul (arco com estrelas estilizadas) para o canto esquerdo da faixa azul.
 */
function MercosulEmblem() {
  return (
    <span className="mp-mercosul" aria-hidden="true">
      <svg className="mp-mercosul-icon" viewBox="0 0 20 14">
        <path d="M2 11.5c4.5-3.2 11.5-3.2 16 0" fill="none" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" />
        <circle cx="6.2" cy="5.2" r="1.05" fill="#ffffff" />
        <circle cx="10" cy="3.6" r="1.1" fill="#ffffff" />
        <circle cx="13.8" cy="5.2" r="1.05" fill="#ffffff" />
        <circle cx="10" cy="7.2" r="1.05" fill="#ffffff" />
      </svg>
      <span className="mp-mercosul-text">MERCOSUL</span>
    </span>
  );
}

/**
 * QR quadrado discreto no canto superior esquerdo do corpo branco da placa Mercosul.
 */
function PlateQrMark() {
  return (
    <svg className="mp-qr" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1" y="1" width="5" height="5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <rect x="2.6" y="2.6" width="1.8" height="1.8" fill="currentColor" />
      <rect x="10" y="1" width="5" height="5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <rect x="11.6" y="2.6" width="1.8" height="1.8" fill="currentColor" />
      <rect x="1" y="10" width="5" height="5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <rect x="2.6" y="11.6" width="1.8" height="1.8" fill="currentColor" />
      <rect x="7.5" y="2" width="1.4" height="1.4" fill="currentColor" />
      <rect x="7.5" y="5" width="1.4" height="3" fill="currentColor" />
      <rect x="2" y="7.5" width="3" height="1.4" fill="currentColor" />
      <rect x="7.5" y="9.5" width="2.2" height="1.5" fill="currentColor" />
      <rect x="11" y="8" width="1.5" height="3" fill="currentColor" />
      <rect x="13.5" y="10.5" width="1.5" height="4.5" fill="currentColor" />
      <rect x="8.5" y="13" width="3.5" height="1.8" fill="currentColor" />
    </svg>
  );
}

/**
 * Componente único de placa padrão Mercosul compartilhado entre Plotagens e Retirada de Veículos.
 */
export function MercosulPlate({
  plate,
  size = "md",
  className = "",
}: {
  plate: string;
  size?: PlateSize;
  className?: string;
}) {
  const normalized = plate.trim().toUpperCase();
  return (
    <span className={`mp-plate mp-plate--${size} ${className}`.trim()} aria-label={`Placa ${normalized}`}>
      <span className="mp-band">
        <MercosulEmblem />
        <span className="mp-country">BRASIL</span>
        <BrazilFlag />
      </span>
      <span className="mp-body">
        <PlateQrMark />
        <span className="mp-br" aria-hidden="true">BR</span>
        <span className="mp-code">{normalized}</span>
      </span>
    </span>
  );
}
