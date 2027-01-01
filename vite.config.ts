import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;

          if (
            /\/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(
              id,
            )
          ) {
            return "vendor-react";
          }

          if (/\/node_modules\/katex\//.test(id)) {
            return "vendor-katex";
          }

          if (/\/node_modules\/@replit\/codemirror-vim/.test(id)) {
            return "codemirror-vim";
          }

          if (/\/node_modules\/(@codemirror\/lang-cpp|@lezer\/cpp)\//.test(id)) {
            return "lang-cpp";
          }

          if (
            /\/node_modules\/(@codemirror\/lang-python|@lezer\/python)\//.test(
              id,
            )
          ) {
            return "lang-python";
          }

          if (
            /\/node_modules\/(@codemirror\/lang-rust|@lezer\/rust)\//.test(id)
          ) {
            return "lang-rust";
          }

          if (
            /\/node_modules\/(@codemirror\/lang-java|@lezer\/java)\//.test(id)
          ) {
            return "lang-java";
          }

          if (
            /\/node_modules\/(@uiw\/react-codemirror|@uiw\/codemirror-|codemirror\/|@codemirror\/|@lezer\/|@marijn\/|style-mod\/|w3c-keyname\/|crelt\/)/.test(
              id,
            )
          ) {
            return "vendor-codemirror";
          }
        },
      },
    },
  },
});
