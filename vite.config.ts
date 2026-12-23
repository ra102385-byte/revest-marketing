import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://localhost:8889",
        changeOrigin: true,
      },
      "/.netlify/functions": {
        target: "http://localhost:8889",
        changeOrigin: true,
      },
      "/.netlify/images": {
        target: "http://localhost:8889",
        changeOrigin: true,
        rewrite: (path) => {
          const parsed = new URL(path, "http://localhost");
          const targetUrl = parsed.searchParams.get("url");
          return targetUrl || path;
        },
      },
    },
  },
});