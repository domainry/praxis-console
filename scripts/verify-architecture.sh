#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ -e "$project_root/go.work" || -e "$project_root/backend/go.work" ]]; then
  echo "go.work is forbidden" >&2
  exit 1
fi
if [[ -d "$project_root/vendor" || -d "$project_root/backend/vendor" || -d "$project_root/frontend/vendor" ]]; then
  echo "vendored dependency source is forbidden" >&2
  exit 1
fi
if [[ -e "$project_root/go.mod" || -e "$project_root/go.sum" ]]; then
  echo "root Go module is forbidden; use backend/" >&2
  exit 1
fi
if [[ ! -f "$project_root/backend/go.mod" || ! -d "$project_root/backend/cmd/runtime" || ! -d "$project_root/backend/internal" ]]; then
  echo "backend module, runtime entry, or internal source is missing" >&2
  exit 1
fi
if [[ -d "$project_root/backend/cmd/console" ]]; then
  echo "retired Console entry is forbidden" >&2
  exit 1
fi
module_count="$(find "$project_root" -name go.mod -not -path '*/node_modules/*' | wc -l | tr -d ' ')"
if [[ "$module_count" != "1" ]]; then
  echo "exactly one Go module is required" >&2
  exit 1
fi
if grep -Eq '^[[:space:]]*replace([[:space:](]|$)' "$project_root/backend/go.mod"; then
  echo "local or remote replace directives are forbidden" >&2
  exit 1
fi
while IFS= read -r directory; do
  case "$(basename "$directory")" in
    cmd|internal) ;;
    *)
      echo "unexpected backend directory: $directory" >&2
      exit 1
      ;;
  esac
done < <(find "$project_root/backend" -mindepth 1 -maxdepth 1 -type d | LC_ALL=C sort)
while IFS= read -r file; do
  case "$(basename "$file")" in
    go.mod|go.sum|model.json) ;;
    *)
      echo "unexpected backend file: $file" >&2
      exit 1
      ;;
  esac
done < <(find "$project_root/backend" -mindepth 1 -maxdepth 1 -type f | LC_ALL=C sort)
if [[ -e "$project_root/.bootstrap-model.json" ]]; then
  echo "builder bootstrap residue is forbidden" >&2
  exit 1
fi
if rg -n -i 'domainry-builder|@domainry/builder|builder-cli|builder[[:space:]_-]+cli|\.bootstrap-model\.json' "$project_root/backend" "$project_root/frontend/src" >/dev/null; then
  echo "builder-owned delivery references are forbidden" >&2
  exit 1
fi
if [[ ! -f "$project_root/backend/model.json" || ! -f "$project_root/frontend/public/asset-manifest.json" ]]; then
  echo "source-owned model or frontend manifest is missing" >&2
  exit 1
fi

for retired_source in \
  "$project_root/backend/internal/httpapi/source.go" \
  "$project_root/backend/internal/httpapi/guard.go" \
  "$project_root/backend/internal/httpapi/code_control.go" \
  "$project_root/backend/internal/httpapi/service_conversation.go" \
  "$project_root/frontend/src/pages/SourceControlPages.tsx" \
  "$project_root/frontend/src/pages/CodeControlPages.tsx" \
  "$project_root/frontend/src/pages/GuardPage.tsx"; do
  if [[ -e "$retired_source" ]]; then
    echo "retired Guard/Model/Secret Console ownership returned: $retired_source" >&2
    exit 1
  fi
done
if rg -n 'DOMAINRY_(GUARD|MODEL|SECRET)_(ENDPOINT|TOKEN_FILE)|/api/(sources|guard)/|sourceClientsFromEnvironment|type sourceClient struct|projectClient\.(models|modelPolicies|secrets|guard)' \
  "$project_root/backend" "$project_root/frontend/src" >/dev/null; then
  echo "retired Guard/Model/Secret Console BFF contract is forbidden" >&2
  exit 1
fi
if rg -n 'PRAXIS_CONTROL_(ENDPOINT|CONTEXT_KEY_FILE)|X-Domainry-User-Context|domainry-control-principal|console-code-messages|code_message_binding' \
  "$project_root/backend" "$project_root/frontend/src" "$project_root/backend/model.json" >/dev/null; then
  echo "retired Console-to-Control HMAC or message proxy contract is forbidden" >&2
  exit 1
fi
if rg -n 'IDENTITY_(SERVICE_ACCESS_TOKEN|APPLICATION_SERVICE_VERIFIER_ACCESS_TOKEN|TENANT_ID)|CallerRegistry|caller_registry|CONSOLE_[A-Z_]*HMAC|console[_-]?hmac' \
  "$project_root/backend" "$project_root/frontend/src" >/dev/null; then
  echo "static service credentials, caller registries, and Console HMAC authority are forbidden" >&2
  exit 1
fi
if ! rg -q 'type consoleIdentityCapabilities interface' "$project_root/backend/internal/composition/owner_modules.go" ||
  ! rg -q 'capability != "workflow_workload_identity"' "$project_root/backend/internal/composition/owner_modules.go" ||
  rg -q 'WorkflowWorkloadIdentityBinding' "$project_root/backend/internal/composition/owner_modules.go"; then
  echo "Console Identity binding must exclude workflow workload release authority" >&2
  exit 1
fi
if ! rg -q 'github.com/domainry/praxis-identity-sdk/serviceidentity' "$project_root/backend/internal/composition/service_verifier.go" ||
  ! rg -q 'serviceidentity\.LoadVerifier' "$project_root/backend/internal/composition/service_verifier.go" ||
  ! rg -q 'PRAXIS_CONSOLE_SERVICE_TRUST_BUNDLE_FILE' "$project_root/backend/internal/composition/service_verifier.go" ||
  ! rg -q 'ApplicationServiceVerificationBinding' "$project_root/backend/internal/composition/owner_modules.go"; then
  echo "Console must verify short-lived service principals locally through the published Praxis Identity SDK" >&2
  exit 1
fi
if rg -n --glob '!**/*_test.go' '/api/code/|codeControl\(|codeControlActions' "$project_root/backend" >/dev/null ||
  rg -n --glob '!*.test.*' '/api/code/|CodeControlPages|projectClient\.code\.' "$project_root/frontend/src" >/dev/null; then
  echo "retired Console Code page, client, or BFF contract is forbidden" >&2
  exit 1
fi
if rg -n '/api/console/overview|PRAXIS_CONSOLE_INTERNAL_ENDPOINT|overviewSourceCount|overviewMonitoringIssueCount' \
  "$project_root/backend" "$project_root/frontend/src" >/dev/null; then
  echo "Console business overview BFF is forbidden" >&2
  exit 1
fi
if rg -n --glob '!*.test.*' 'projectClient\.monitoring|/api/monitoring/v2/snapshot|/api/identity/(roles|users|organization-units)|AnalyticsPage' \
  "$project_root/frontend/src" >/dev/null; then
  echo "Identity and Monitoring pages must be loaded from their Source Owner modules" >&2
  exit 1
fi
if rg -n --glob '!*.test.*' 'AccountSecurityDialog|authClient\.totp|/api/auth/totp|TOTPResult' "$project_root/frontend/src" >/dev/null; then
  echo "Identity account security UI and DTOs must remain in the Identity Source Owner module" >&2
  exit 1
fi
for console_business_source in \
  "$project_root/frontend/src/web-push.ts" \
  "$project_root/frontend/src/components/NotificationPushPanel.tsx" \
  "$project_root/frontend/src/pages/AuditPage.tsx" \
  "$project_root/frontend/src/pages/AutomationsPage.tsx" \
  "$project_root/frontend/src/pages/ConsoleResourcePage.tsx" \
  "$project_root/frontend/src/pages/DeliveryPage.tsx" \
  "$project_root/frontend/src/pages/IntegrationGovernancePanels.tsx" \
  "$project_root/frontend/src/pages/IntegrationsPage.tsx" \
  "$project_root/frontend/src/pages/LifecyclePage.tsx" \
  "$project_root/frontend/src/pages/OwnerCollectionPage.tsx" \
  "$project_root/backend/internal/codeevents" \
  "$project_root/backend/internal/httpapi/resources.go"; do
  if [[ -e "$console_business_source" ]]; then
    echo "Console shell must not own business source: $console_business_source" >&2
    exit 1
  fi
done
if rg -n 'IntegrationFactory|KnowledgeFactory|Connectors[[:space:]]*=|MonitoringFactory|NotificationFactory|ReportFactory|SchedulerFactory|DeliveryFactory|/api/console/\{resource\}' \
  "$project_root/backend/internal" >/dev/null; then
  echo "Console shell must not install optional business modules or generic business CRUD" >&2
  exit 1
fi
if ! jq -e '.objects == {} and (.roles | keys) == ["console_administrator"] and .roles.console_administrator.permissions == []' \
  "$project_root/backend/model.json" >/dev/null; then
  echo "Console model must remain identity-only with no business objects or permissions" >&2
  exit 1
fi
if rg -n 'export class [A-Za-z0-9_]+Client\b|new [A-Za-z0-9_]+Client\(|searchEnterpriseAssets|EnterpriseAssetSearchResult' \
  "$project_root/frontend/src" --glob '*.{ts,tsx}' >/dev/null; then
  echo "dependency-holding clients and hard-coded cross-owner asset search are forbidden" >&2
  exit 1
fi
if rg -n --glob '*.tsx' --glob '!**/*.test.*' --glob '!**/*.spec.*' 'Source Owner|无业务 BFF|单进程[[:space:]]*·|:31800|已授权入口|模块入口' \
  "$project_root/frontend/src" >/dev/null; then
  echo "Console product UI must not expose implementation topology or module diagnostics" >&2
  exit 1
fi
for locale_file in en-US zh-CN ja-JP; do
  if [[ ! -f "$project_root/frontend/src/locales/$locale_file.ts" ]]; then
    echo "Console locale file is missing: $locale_file" >&2
    exit 1
  fi
done
if rg -n '[一-龯ぁ-んァ-ヶ]' "$project_root/frontend/src" \
  --glob '*.{ts,tsx}' --glob '!**/locales/**' --glob '!**/*.test.*' --glob '!**/*.spec.*' >/dev/null; then
  echo "user-facing CJK copy must live in the three locale catalogs" >&2
  exit 1
fi
if rg -n 'instanceof Error[^\n]*\.message|super\(response\.message\)|instanceof IdentityError[^\n]*\.message' \
  "$project_root/frontend/src/App.tsx" \
  "$project_root/frontend/src/auth-client.ts" \
  "$project_root/frontend/src/components/SurfaceState.tsx" >/dev/null; then
  echo "raw upstream error messages must not cross the Console UI boundary" >&2
  exit 1
fi
for retired_message_source in \
  "$project_root/frontend/src/modules/messages.ts" \
  "$project_root/frontend/src/components/ConfirmationDialog.tsx"; do
  if [[ -e "$retired_message_source" ]]; then
    echo "retired duplicate Console message or business dialog source returned: $retired_message_source" >&2
    exit 1
  fi
done
if rg -n '<(button|input|select|textarea)\b' "$project_root/frontend/src" --glob '*.tsx' --glob '!**/components/ui/**' >/dev/null; then
  echo "raw interactive controls outside shared UI primitives are forbidden" >&2
  exit 1
fi
for guard_proxy in \
  'VITE_PRAXIS_LLM_GUARD_PROXY_TARGET' \
  '/praxis/modules/praxis-llm-guard' \
  '/api/guard-management' \
  '/api/guard/v1/auth'; do
  if ! rg -q "$guard_proxy" "$project_root/frontend/vite.config.ts"; then
    echo "Guard Source Owner development proxy is incomplete: $guard_proxy" >&2
    exit 1
  fi
done

for monitoring_proxy in \
  'VITE_PRAXIS_MONITORING_PROXY_TARGET' \
  '/praxis/modules/praxis-monitoring' \
  '/api/monitoring-management' \
  '/api/monitoring/v1/auth'; do
  if ! rg -q "$monitoring_proxy" "$project_root/frontend/vite.config.ts"; then
    echo "Monitoring Source Owner development proxy is incomplete: $monitoring_proxy" >&2
    exit 1
  fi
done

for monitoring_source in \
  "$project_root/backend/internal/runtimebindings/consolemonitoring/recorder.go" \
  "$project_root/backend/internal/runtimebindings/consolemonitoring/provider.go" \
  "$project_root/backend/internal/domain/consolemonitoring/event.go" \
  "$project_root/backend/internal/httpapi/consolemonitoring/observations.go" \
  "$project_root/backend/internal/httpapi/consolemonitoring/adapter.go" \
  "$project_root/frontend/src/monitoring.ts"; do
  if [[ ! -f "$monitoring_source" ]]; then
    echo "Console source-owned monitoring contract is incomplete: $monitoring_source" >&2
    exit 1
  fi
done
observation_fields="$(sed -n '/type observationRequest struct {/,/^}/p' "$project_root/backend/internal/httpapi/consolemonitoring/observations.go" | rg -o 'json:"[^"]+"' | LC_ALL=C sort | tr '\n' ' ')"
if [[ "$observation_fields" != 'json:"contract_version" json:"kind" json:"outcome" ' ]]; then
  echo "Console browser observation payload must remain a closed kind/outcome contract" >&2
  exit 1
fi
if ! rg -q 'monitoringSnapshotCaller[[:space:]]*=[[:space:]]*"service:praxis-monitoring"' "$project_root/backend/internal/httpapi/consolemonitoring/adapter.go" ||
  ! rg -q 'monitoringMetricsCaller[[:space:]]*=[[:space:]]*"service:praxis-prometheus-scraper"' "$project_root/backend/internal/httpapi/consolemonitoring/adapter.go" ||
  ! rg -q 'maximumServiceTokenLifetime[[:space:]]*=[[:space:]]*5\*time.Minute[[:space:]]*\+[[:space:]]*30\*time.Second' "$project_root/backend/internal/httpapi/consolemonitoring/adapter.go" ||
  ! rg -q 'identity\.Principal\.TenantID' "$project_root/backend/internal/httpapi/consolemonitoring/observations.go"; then
  echo "Console monitoring must use the exact Monitoring caller, bounded token lifetime, and verified Principal Tenant" >&2
  exit 1
fi

GOWORK=off go run "$project_root/scripts/quality/backend-domain-predicate-gate.go" --project "$project_root/backend"

