package modulecatalog

import (
	"net/http"

	"github.com/domainry/domainry-foundation/httpresponse"
	domaincatalog "github.com/domainry/praxis-console/internal/domain/modulecatalog"
)

type Handler struct {
	modules domaincatalog.Catalog
}

func NewHandler(modules domaincatalog.Catalog) *Handler {
	return &Handler{modules: modules}
}

func (handler *Handler) ServeCatalog(response http.ResponseWriter, request *http.Request) {
	response.Header().Set("Cache-Control", "no-store")
	response.Header().Set("X-Content-Type-Options", "nosniff")
	response.Header().Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
	response.Header().Set("Referrer-Policy", "no-referrer")
	if request.URL.RawQuery != "" || request.ContentLength > 0 {
		httpresponse.WriteError(response, request, httpresponse.Failure{
			Status:  http.StatusBadRequest,
			Code:    "console.module_catalog_request_invalid",
			Message: "请求内容无效",
		})
		return
	}
	httpresponse.WriteJSON(response, http.StatusOK, handler.modules)
}
