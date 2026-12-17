import { fileURLToPath, URL } from "node:url"
import { defineConfig } from "vitest/config"
import react from "@vitejs/plugin-react"

export default defineConfig({
  plugins: [react()],
  server: { fs: { allow: [".", "../../praxis-plugins/backend/internal/governance/assets", "../../praxis-llm-guard/crates/praxis-llm-guard/assets", ...["praxis-control", "praxis-secret", "praxis-llm-gateway"].map(owner => `../../${owner}/backend/internal/httpapi/frontendmodule/assets`)] } },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
})
