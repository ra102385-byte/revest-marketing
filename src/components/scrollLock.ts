import { useEffect } from "react";

// Vários modais podem ficar abertos ao mesmo tempo (detalhe + formulário + galeria + lightbox).
// Um contador evita que o modal de cima, ao fechar, destrave a rolagem do que continua aberto.
let locks = 0;

export function useBodyScrollLock() {
  useEffect(() => {
    if (locks++ === 0) document.body.style.overflow = "hidden";
    return () => {
      if (--locks === 0) document.body.style.overflow = "";
    };
  }, []);
}
