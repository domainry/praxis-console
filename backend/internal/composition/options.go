package composition

import (
	connector "github.com/domainry/domainry-connector-sdk"
	"github.com/domainry/domainry-foundation/modulehttp"
	"github.com/domainry/domainry-runtime/pkg/runtimeext"
	"github.com/domainry/domainry-runtime/pkg/runtimehost"
	monitoringhttp "github.com/domainry/praxis-console/internal/httpapi/consolemonitoring"
	monitoringbinding "github.com/domainry/praxis-console/internal/runtimebindings/consolemonitoring"
)

func Options(version string) (runtimehost.Options, error) {
	monitoring := monitoringbinding.NewRecorder()
	options := runtimehost.Options{
		Identity: runtimehost.BuildIdentity{
			RuntimeVersion:            version,
			RuntimeextContractVersion: runtimeext.ContractVersion,
			ConnectorContractVersion:  connector.ContractVersion,
		},
		ModelFile:         "backend/model.json",
		ProjectExtensions: Extensions,
		ProjectHTTP:       HTTP(monitoring),
		ProjectHTTPAdapters: func() []modulehttp.Adapter {
			consoleMonitoring, err := monitoringhttp.NewAdapter(monitoring)
			if err != nil {
				panic(err)
			}
			return []modulehttp.Adapter{consoleMonitoring}
		},
	}
	if err := installOwnerModules(&options); err != nil {
		return runtimehost.Options{}, err
	}
	return options, nil
}
