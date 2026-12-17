package composition

import (
	"net/http"

	"github.com/domainry/domainry-runtime/pkg/runtimeengine"
	"github.com/domainry/praxis-console/internal/httpapi"
	monitoringbinding "github.com/domainry/praxis-console/internal/runtimebindings/consolemonitoring"
)

func HTTP(monitoring *monitoringbinding.Recorder) runtimeengine.HTTPFactory {
	return func(runtimeengine.Engine) http.Handler {
		// Outer domainry-runtime HTTP middleware already owns the SERVER root span
		// and W3C traceparent context; avoid wrapping a second root tracer here.
		return httpapi.New(monitoring)
	}
}
