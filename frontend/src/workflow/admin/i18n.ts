import messages from "./messages";
function t(key: string, params: Record<string, unknown> = {}) {
  return (messages[key as keyof typeof messages] ?? key).replace(
    /\{(\w+)\}/g,
    (_, k) => String(params[k] ?? ""),
  );
}
export function useI18n() {
  return { t };
}
