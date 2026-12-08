import QRCode from "./vendor/qr-encoder.js";

/** Níveis de correção de erro da biblioteca: M = 0, L = 1, H = 2, Q = 3. */
const LEVEL_M = 0;

/** Gera a matriz do QR Code escolhendo automaticamente a menor versão que comporta o texto. */
export function qrMatrix(text: string): boolean[][] {
  for (let type = 1; type <= 40; type++) {
    try {
      const qr = new QRCode(type, LEVEL_M);
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
    } catch {
      /* texto grande demais para esta versão: tenta a próxima */
    }
  }
  throw new Error("Texto grande demais para um QR Code.");
}

/** Caminho SVG (um único <path>) com a zona de silêncio de 4 módulos. */
export function qrSvgPath(text: string): { path: string; size: number } {
  const m = qrMatrix(text);
  const quiet = 4;
  let d = "";
  m.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
    }),
  );
  return { path: d, size: m.length + quiet * 2 };
}
