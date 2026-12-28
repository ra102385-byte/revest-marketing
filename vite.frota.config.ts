import { defineConfig } from "vite";

/** Build só da página /frota. Roda depois do build principal, sem apagar o `dist`. */
export default defineConfig({
  esbuild: { jsx: "automatic" },
  publicDir: false,
  build: { emptyOutDir: false, rollupOptions: { input: "frota.html" } },
});
