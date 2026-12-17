import { fileURLToPath, URL } from "node:url"
import { defineConfig, loadEnv } from "vite"
import react from "@vitejs/plugin-react"

// A disposable preview backend and Runtime use the same public paths. Development changes only
// this proxy target; Source Owner modules keep their own clients and business contracts.
function apiForwarders(target: string | undefined) {
  if (!target) return undefined
  const runtimeOwnedPrefixes = [
    "/auth", "/agent", "/audit", "/data-exchange", "/discovery", "/identity", "/integration",
    "/lifecycle", "/metadata", "/monitoring", "/notification", "/operations",
    "/organization", "/records", "/report", "/scheduler", "/uploads", "/workflow",
  ]
  return {
    "/api": {
      target,
      changeOrigin: true,
      rewrite: (path: string) => {
        const backendPath = path.replace(/^\/api/, "") || "/"
        return runtimeOwnedPrefixes.some((prefix) => backendPath === prefix || backendPath.startsWith(`${prefix}/`))
          ? backendPath
          : path
      },
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env }
  const identityTarget = env.VITE_PRAXIS_IDENTITY_PROXY_TARGET
  const usageTarget = env.VITE_PRAXIS_LLM_USAGE_PROXY_TARGET
  const secretTarget = env.VITE_PRAXIS_SECRET_PROXY_TARGET
  const modelTarget = env.VITE_PRAXIS_LLM_GATEWAY_PROXY_TARGET
  const guardTarget = env.VITE_PRAXIS_LLM_GUARD_PROXY_TARGET
  const monitoringTarget = env.VITE_PRAXIS_MONITORING_PROXY_TARGET
  const controlTarget = env.VITE_PRAXIS_CONTROL_PROXY_TARGET
  const pluginsTarget = env.VITE_PRAXIS_PLUGINS_PROXY_TARGET
  const proxy = {
    ...(identityTarget ? {
      "/praxis/modules/praxis-identity": { target: identityTarget, changeOrigin: true },
      "/api/identity-management/v1": { target: identityTarget, changeOrigin: true },
      "/api/identity/v1/auth": { target: identityTarget, changeOrigin: true },
    } : {}),
    ...(usageTarget ? {
      "/praxis/modules/praxis-llm-usage": { target: usageTarget, changeOrigin: true },
      "/api/usage-management": { target: usageTarget, changeOrigin: true },
      "/api/usage/v1/auth": { target: usageTarget, changeOrigin: true },
    } : {}),
    ...(secretTarget ? {
      "/praxis/modules/praxis-secret": { target: secretTarget, changeOrigin: true },
      "/api/secret-management": { target: secretTarget, changeOrigin: true },
      "/api/secret/v1/auth": { target: secretTarget, changeOrigin: true },
    } : {}),
    ...(modelTarget ? {
      "/praxis/modules/praxis-llm-gateway": { target: modelTarget, changeOrigin: true },
      "/api/model-management": { target: modelTarget, changeOrigin: true },
      "/api/model/v1/auth": { target: modelTarget, changeOrigin: true },
    } : {}),
    ...(guardTarget ? {
      "/praxis/modules/praxis-llm-guard": { target: guardTarget, changeOrigin: true },
      "/api/guard-management": { target: guardTarget, changeOrigin: true },
      "/api/guard/v1/auth": { target: guardTarget, changeOrigin: true },
    } : {}),
    ...(monitoringTarget ? {
      "/praxis/modules/praxis-monitoring": { target: monitoringTarget, changeOrigin: true },
      "/api/monitoring-management": { target: monitoringTarget, changeOrigin: true },
      "/api/monitoring/v1/auth": { target: monitoringTarget, changeOrigin: true },
    } : {}),
    ...(controlTarget ? {
      "/praxis/modules/praxis-control": { target: controlTarget, changeOrigin: true },
      "/api/control-management": { target: controlTarget, changeOrigin: true },
      "/api/code/v1/workspaces/": { target: controlTarget, changeOrigin: true },
      "/api/code/v1/auth": { target: controlTarget, changeOrigin: true },
    } : {}),
    ...(pluginsTarget ? {
      "/praxis/modules/praxis-plugins": { target: pluginsTarget, changeOrigin: true },
      "/api/plugins-management": { target: pluginsTarget, changeOrigin: true },
      "/api/plugins/v1/auth": { target: pluginsTarget, changeOrigin: true },
    } : {}),
    ...(apiForwarders(env.VITE_PRAXIS_API_PROXY_TARGET) ?? {}),
  }
  return {
    plugins: [react()],
    server: { proxy: Object.keys(proxy).length ? proxy : undefined },
    preview: { proxy: Object.keys(proxy).length ? proxy : undefined },
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    // Only the product entry is scanned for pre-bundling; delivered packages
    // (for example under domainry/) are consumed through their declared entrypoints.
    optimizeDeps: { entries: ["index.html"] },
  }
})
