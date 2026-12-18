package httpapi

import (
	"net/http"
	"strings"

	"github.com/domainry/domainry-foundation/httpresponse"
	"github.com/domainry/domainry-foundation/telemetry"
	identitysdk "github.com/domainry/domainry-identity-sdk"
	identityhttp "github.com/domainry/domainry-identity-sdk/httpmiddleware"
	domaincatalog "github.com/domainry/praxis-console/internal/domain/modulecatalog"
	"github.com/domainry/praxis-console/internal/httpapi/consolemonitoring"
	modulecatalogapi "github.com/domainry/praxis-console/internal/httpapi/modulecatalog"
	"github.com/domainry/praxis-console/internal/httpapi/workflow"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

type projectStatusResponse struct {
	ProjectKey  string `json:"project_key"`
	ProjectName string `json:"project_name"`
	Status      string `json:"status"`
}

func New(monitoring consolemonitoring.ObservationRecorder) http.Handler {
	observations := consolemonitoring.NewObservationHandler(monitoring)
	modules, err := domaincatalog.LoadFromEnvironment()
	if err != nil {
		panic(err)
	}
	catalog := modulecatalogapi.NewHandler(modules)
	router := http.NewServeMux()
	router.Handle("/api/console/workflows", workflow.New())
	router.HandleFunc("GET /api/project/status", serveProjectStatus)
	router.HandleFunc("GET /api/console/modules", catalog.ServeCatalog)
	router.HandleFunc("POST /api/console/observations", observations.RecordObservation)
	authed := identityhttp.RequireAuthenticated(withAuthenticatedSpanTenant(router))
	return withSpanRoute(authed)
}

func consoleRouteTemplate(rawPath string) string {
	switch strings.TrimSpace(rawPath) {
	case "/api/console/workflows":
		return "/api/console/workflows"
	case "/api/project/status":
		return "/api/project/status"
	case "/api/console/modules":
		return "/api/console/modules"
	case "/api/console/observations":
		return "/api/console/observations"
	default:
		return ""
	}
}

func withSpanRoute(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r != nil && r.URL != nil {
			if route := consoleRouteTemplate(r.URL.Path); route != "" {
				telemetry.RecordHTTPRoute(r, route)
			}
		}
		next.ServeHTTP(w, r)
	})
}

func withAuthenticatedSpanTenant(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if principal, ok := identitysdk.PrincipalFromContext(r.Context()); ok {
			if tid := strings.TrimSpace(principal.TenantID); tid != "" && len(tid) <= 64 {
				if span := trace.SpanFromContext(r.Context()); span.IsRecording() {
					span.SetAttributes(attribute.String("praxis.tenant_id", tid))
				}
			}
		}
		next.ServeHTTP(w, r)
	})
}

func serveProjectStatus(response http.ResponseWriter, _ *http.Request) {
	response.Header().Set("Cache-Control", "no-store")
	response.Header().Set("X-Content-Type-Options", "nosniff")
	httpresponse.WriteJSON(response, http.StatusOK, projectStatusResponse{
		ProjectKey:  "praxis_console",
		ProjectName: "Praxis Console",
		Status:      "ready",
	})
}
