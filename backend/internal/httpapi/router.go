package httpapi

import (
	"net/http"

	"github.com/domainry/domainry-foundation/httpresponse"
	identityhttp "github.com/domainry/domainry-identity-sdk/httpmiddleware"
	domaincatalog "github.com/domainry/praxis-console/internal/domain/modulecatalog"
	"github.com/domainry/praxis-console/internal/httpapi/consolemonitoring"
	modulecatalogapi "github.com/domainry/praxis-console/internal/httpapi/modulecatalog"
	"github.com/domainry/praxis-console/internal/httpapi/workflow"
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
	return identityhttp.RequireAuthenticated(router)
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
