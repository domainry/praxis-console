package composition

import (
	"net/http"

	"github.com/domainry/domainry-runtime/pkg/runtimeengine"
	"github.com/domainry/praxis-console/internal/httpapi"
	monitoringbinding "github.com/domainry/praxis-console/internal/runtimebindings/consolemonitoring"
)

func HTTP(monitoring *monitoringbinding.Recorder) runtimeengine.HTTPFactory {
	return func(runtimeengine.Engine) http.Handler {
		return httpapi.New(monitoring)
	}
}
