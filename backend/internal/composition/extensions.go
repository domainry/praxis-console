package composition

import (
	"github.com/domainry/domainry-runtime/pkg/runtimeext"
	"github.com/domainry/domainry-runtime/pkg/runtimehost"
)

func Extensions(runtimehost.ConnectorGateway) (runtimeext.ProjectExtensions, error) {
	return runtimeext.ProjectExtensions{}, nil
}

var _ runtimehost.ProjectExtensionFactory = Extensions
