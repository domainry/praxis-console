package consolemonitoring

import (
	"bytes"
	"errors"
	"net/http"
	"strings"
	"time"

	actioncontract "github.com/domainry/domainry-foundation/action"
	"github.com/domainry/domainry-foundation/httpresponse"
	"github.com/domainry/domainry-foundation/modulehttp"
	identitysdk "github.com/domainry/domainry-identity-sdk"
	monitoringsdk "github.com/domainry/domainry-monitoring-sdk"
	"github.com/domainry/domainry-monitoring-sdk/contract"
	"github.com/domainry/domainry-monitoring-sdk/modulehost"
	"github.com/domainry/domainry-monitoring-sdk/openmetrics"
	"github.com/domainry/praxis-console/internal/observability"
)

const (
	Owner                        = "console"
	DescriptorPath               = "/console" + monitoringsdk.InternalDescriptorPath
	SnapshotPath                 = "/console" + monitoringsdk.InternalSnapshotPath
	MetricsPath                  = "/console/metrics"
	monitoringSnapshotCaller     = "service:praxis-monitoring"
	monitoringMetricsCaller      = "service:praxis-prometheus-scraper"
	maximumServiceTokenLifetime  = 5*time.Minute + 30*time.Second
	monitoringSnapshotPermission = "monitoring.snapshot.read"
	monitoringMetricsPermission  = "monitoring.metrics.read"
)

type SnapshotSource interface {
	TenantProvider(tenantID string, observedAt time.Time) (modulehost.Provider, error)
	InstallationProvider(observedAt time.Time) (modulehost.Provider, error)
}

type Adapter struct {
	source SnapshotSource
	now    func() time.Time
	routes []modulehttp.Route
	router http.Handler
}

func NewAdapter(source SnapshotSource) (*Adapter, error) {
	if source == nil {
		return nil, errors.New("Console monitoring recorder is required")
	}
	definitions := []actioncontract.ActionDefinition{
		monitoringAction("console.monitoring.descriptor.read", "read_descriptor", DescriptorPath, monitoringSnapshotPermission),
		monitoringAction("console.monitoring.snapshot.read", "read_snapshot", SnapshotPath, monitoringSnapshotPermission),
		monitoringAction("console.monitoring.metrics.read", "read_metrics", MetricsPath, monitoringMetricsPermission),
	}
	routes := make([]modulehttp.Route, 0, len(definitions))
	for _, definition := range definitions {
		route, err := modulehttp.RouteFromAction(definition)
		if err != nil {
			return nil, err
		}
		routes = append(routes, route)
	}
	adapter := &Adapter{source: source, now: func() time.Time { return time.Now().UTC() }, routes: routes}
	router := http.NewServeMux()
	router.HandleFunc("GET "+DescriptorPath, adapter.descriptor)
	router.HandleFunc("GET "+SnapshotPath, adapter.snapshot)
	router.HandleFunc("GET "+MetricsPath, adapter.metrics)
	adapter.router = router
	return adapter, nil
}

func (*Adapter) ContractVersion() string { return modulehttp.ContractVersion }
func (*Adapter) Owner() string           { return Owner }
func (*Adapter) Name() string            { return "monitoring" }
func (adapter *Adapter) Routes() []modulehttp.Route {
	return append([]modulehttp.Route(nil), adapter.routes...)
}
func (adapter *Adapter) Handler() http.Handler { return adapter }

func (adapter *Adapter) ServeHTTP(response http.ResponseWriter, request *http.Request) {
	setSecurityHeaders(response.Header())
	if invalidRequest(request) {
		writeError(response, request, http.StatusBadRequest, "console.monitoring.request_invalid")
		return
	}
	identity, ok := identitysdk.RequestIdentityFromContext(request.Context())
	caller, knownPath := monitoringCallerForPath(request.URL.Path)
	if !ok || !knownPath || !validMonitoringPrincipal(identity.Principal, caller, adapter.now()) {
		writeError(response, request, http.StatusForbidden, "console.monitoring.forbidden")
		return
	}
	adapter.router.ServeHTTP(response, request)
}

func (adapter *Adapter) descriptor(response http.ResponseWriter, request *http.Request) {
	if !exactAccept(request, "application/json") || !hasExactPermission(request, monitoringSnapshotPermission) {
		writeError(response, request, http.StatusBadRequest, "console.monitoring.request_invalid")
		return
	}
	httpresponse.WriteJSON(response, http.StatusOK, monitoringsdk.Descriptor{
		ProtocolVersion: monitoringsdk.ProtocolVersionV2,
		Mode:            monitoringsdk.DeploymentModeSaaS,
		Capabilities:    []string{monitoringsdk.CapabilitySnapshot},
	})
}

func (adapter *Adapter) snapshot(response http.ResponseWriter, request *http.Request) {
	if !exactAccept(request, "application/json") || !hasExactPermission(request, monitoringSnapshotPermission) {
		writeError(response, request, http.StatusBadRequest, "console.monitoring.request_invalid")
		return
	}
	snapshot, err := adapter.collectTenant(request)
	if err != nil {
		writeError(response, request, http.StatusServiceUnavailable, "console.monitoring.snapshot_unavailable")
		return
	}
	httpresponse.WriteJSON(response, http.StatusOK, snapshot)
}

func (adapter *Adapter) metrics(response http.ResponseWriter, request *http.Request) {
	if !metricsAccept(request) || !hasExactPermission(request, monitoringMetricsPermission) {
		writeError(response, request, http.StatusBadRequest, "console.monitoring.request_invalid")
		return
	}
	snapshot, err := adapter.collectInstallation(request)
	if err != nil {
		writeError(response, request, http.StatusServiceUnavailable, "console.monitoring.metrics_unavailable")
		return
	}
	var output bytes.Buffer
	if err := openmetrics.WriteSnapshot(&output, snapshot); err != nil {
		writeError(response, request, http.StatusServiceUnavailable, "console.monitoring.metrics_unavailable")
		return
	}
	observability.WriteOTLPMetrics(&output, "praxis-console")
	response.Header().Set("Content-Type", "application/openmetrics-text; version=1.0.0; charset=utf-8")
	response.WriteHeader(http.StatusOK)
	_, _ = response.Write(output.Bytes())
	_, _ = response.Write([]byte("# EOF\n"))
}

func (adapter *Adapter) collectTenant(request *http.Request) (contract.ObservationEnvelope, error) {
	identity, ok := identitysdk.RequestIdentityFromContext(request.Context())
	if !ok {
		return contract.ObservationEnvelope{}, errors.New("Console monitoring principal is unavailable")
	}
	now := adapter.now().UTC()
	provider, err := adapter.source.TenantProvider(identity.Principal.TenantID, now)
	if err != nil {
		return contract.ObservationEnvelope{}, err
	}
	return modulehost.CollectSnapshotAt(request.Context(), "praxis_console", ownerHost{provider: provider}, now)
}

func (adapter *Adapter) collectInstallation(request *http.Request) (contract.ObservationEnvelope, error) {
	now := adapter.now().UTC()
	provider, err := adapter.source.InstallationProvider(now)
	if err != nil {
		return contract.ObservationEnvelope{}, err
	}
	return modulehost.CollectSnapshotAt(request.Context(), "praxis_console", ownerHost{provider: provider}, now)
}

type ownerHost struct{ provider modulehost.Provider }

func (ownerHost) Identity() contract.Identity {
	return contract.Identity{ServiceName: "praxis_console"}
}

func (host ownerHost) Providers() []modulehost.Provider {
	return []modulehost.Provider{host.provider}
}

func monitoringAction(key, operation, path, permission string) actioncontract.ActionDefinition {
	return actioncontract.ActionDefinition{
		Key: key, Owner: "module:" + Owner, SourceKind: "module_http",
		CapabilityKey: "console.monitoring", CapabilityLabel: "Console monitoring",
		OperationKey: operation, OperationLabel: operation, Label: operation,
		Exposures: []actioncontract.Exposure{actioncontract.ExposureOps},
		Authorization: actioncontract.Authorization{
			Strategy: actioncontract.AuthorizationSigned, PolicyKey: permission,
			Audiences: []string{"praxis-console"}, SignedPermissions: []string{permission},
		},
		HTTP:        &actioncontract.HTTPBinding{Method: http.MethodGet, RouteTemplate: path},
		EffectClass: actioncontract.EffectRead, RiskLevel: actioncontract.RiskLow,
		IdempotencyDecision: "not_applicable", AuditClass: "monitoring_read", LifecycleStatus: actioncontract.LifecycleActive,
	}
}

func validMonitoringPrincipal(principal identitysdk.Principal, caller string, now time.Time) bool {
	return principal.Known && principal.UserID == caller && principal.TenantID != "" && principal.AuthorizationRevision != "" &&
		principal.AccessBundle != nil && principal.AccessBundle.ExpiresAt.After(now) &&
		!principal.AccessBundle.ExpiresAt.After(now.Add(maximumServiceTokenLifetime))
}

func monitoringCallerForPath(path string) (string, bool) {
	switch path {
	case DescriptorPath, SnapshotPath:
		return monitoringSnapshotCaller, true
	case MetricsPath:
		return monitoringMetricsCaller, true
	default:
		return "", false
	}
}

func hasExactPermission(request *http.Request, permission string) bool {
	identity, ok := identitysdk.RequestIdentityFromContext(request.Context())
	return ok && len(identity.Principal.Permissions) == 1 && identity.Principal.Permissions[0] == permission && identity.Principal.HasPermission(permission)
}

func invalidRequest(request *http.Request) bool {
	if request == nil || request.URL == nil || request.URL.RawQuery != "" || request.URL.RawPath != "" || request.ContentLength != 0 ||
		request.Body != nil && request.Body != http.NoBody || len(request.TransferEncoding) != 0 ||
		len(request.Header.Values("Content-Type")) != 0 || len(request.Header.Values("Content-Encoding")) != 0 {
		return true
	}
	for _, name := range []string{
		"Cookie", "Origin", "Referer", "Forwarded", "X-Forwarded-For", "X-Forwarded-Host", "X-Forwarded-Proto",
		"X-Tenant-ID", "X-Domainry-Tenant-ID", "X-Praxis-Tenant-ID", "X-User-ID", "X-Domainry-User-ID",
		"X-Principal-ID", "X-Authorization-Revision", "DPoP", "Idempotency-Key", "Sec-Fetch-Dest", "Sec-Fetch-Mode", "Sec-Fetch-Site",
	} {
		if len(request.Header.Values(name)) != 0 {
			return true
		}
	}
	return false
}

func exactAccept(request *http.Request, expected string) bool {
	values := request.Header.Values("Accept")
	return len(values) == 1 && strings.EqualFold(strings.TrimSpace(values[0]), expected)
}

func metricsAccept(request *http.Request) bool {
	values := request.Header.Values("Accept")
	if len(values) == 0 {
		return true
	}
	return len(values) == 1 && strings.Contains(strings.ToLower(values[0]), "application/openmetrics-text")
}

func setSecurityHeaders(header http.Header) {
	header.Set("Cache-Control", "no-store")
	header.Set("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'")
	header.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("X-Content-Type-Options", "nosniff")
}

func writeError(response http.ResponseWriter, request *http.Request, status int, code string) {
	httpresponse.WriteError(response, request, httpresponse.Failure{
		Status:  status,
		Code:    code,
		Message: http.StatusText(status),
	})
}

var _ modulehttp.Adapter = (*Adapter)(nil)
