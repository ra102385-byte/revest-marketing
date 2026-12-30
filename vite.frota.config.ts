import { copyFileSync, cpSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

/** Copia apenas os ativos PWA exclusivos do /frota para o `dist` sem reescrever o restante de `public`. */
function copyFrotaPwaAssets(): Plugin {
  return {
    name: "copy-frota-pwa-assets",
    closeBundle() {
      const distDir = resolve(process.cwd(), "dist");
      mkdirSync(distDir, { recursive: true });

      const manifestSrc = resolve(process.cwd(), "public/frota.webmanifest");
      if (existsSync(manifestSrc)) {
        copyFileSync(manifestSrc, resolve(distDir, "frota.webmanifest"));
      }

      const swSrc = resolve(process.cwd(), "public/frota-sw.js");
      if (existsSync(swSrc)) {
        copyFileSync(swSrc, resolve(distDir, "frota-sw.js"));
      }

      const iconsSrc = resolve(process.cwd(), "public/icons");
      if (existsSync(iconsSrc)) {
        cpSync(iconsSrc, resolve(distDir, "icons"), { recursive: true });
      }
    },
  };
}

/** Build só da página /frota. Roda depois do build principal, sem apagar o `dist`. */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  publicDir: false,
  plugins: [copyFrotaPwaAssets()],
  build: { emptyOutDir: false, rollupOptions: { input: "frota.html" } },
});
