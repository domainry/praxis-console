package modulecatalog

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"testing"
)

func TestCatalogValidationAcceptsPinnedSourceOwnerModule(t *testing.T) {
	catalog := validTestCatalog()
	if err := catalog.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestCatalogValidationAcceptsIdentitySourceNavigationIcons(t *testing.T) {
	for _, icon := range []string{"network", "users", "bot", "fingerprint", "lock-keyhole", "laptop-key", "workflow"} {
		t.Run(icon, func(t *testing.T) {
			catalog := validTestCatalog()
			catalog.Modules[0].Navigation[0].Icon = icon
			if err := catalog.Validate(); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestCatalogValidationAcceptsAuthenticatedSelfServiceRoute(t *testing.T) {
	catalog := validTestCatalog()
	catalog.Modules[0].Routes[0].RequiredCapabilities = []string{}
	catalog.Modules[0].Navigation[0].RequiredCapabilities = []string{}
	if err := catalog.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestCatalogValidationRejectsNullCapabilities(t *testing.T) {
	catalog := validTestCatalog()
	catalog.Modules[0].Routes[0].RequiredCapabilities = nil
	catalog.Modules[0].Navigation[0].RequiredCapabilities = nil
	if err := catalog.Validate(); err == nil {
		t.Fatal("null capabilities accepted")
	}
}

func TestCatalogValidationAcceptsControlReadOnlyModule(t *testing.T) {
	catalog := validTestCatalog()
	module := &catalog.Modules[0]
	module.ModuleKey, module.OwnerService = "praxis-control", "praxis-control"
	module.FrontendEntry = "/praxis/modules/praxis-control/0.1.0/praxis-control-module.v0.1.0.js"
	module.Routes = []Route{{Path: "/code/resources", Export: "mountPraxisControlResourcesModule", RequiredCapabilities: []string{"code.control_resources.read"}}}
	module.Navigation = []Navigation{{
		Group: "development", Key: "control-resources", Route: "/code/resources", Icon: "server",
		Labels: map[string]string{"en-US": "Resources", "zh-CN": "资源", "ja-JP": "リソース"}, RequiredCapabilities: []string{"code.control_resources.read"},
	}}
	module.APIBindings = []APIBinding{{Audience: "praxis-control", PathPrefixes: []string{"/api/control-management/v1/"}, Methods: []string{"GET"}, BrowserSessionPath: "/api/code/v1/auth"}}
	if err := catalog.Validate(); err != nil {
		t.Fatal(err)
	}
}

func TestCatalogValidationRejectsTrustBoundaryChanges(t *testing.T) {
	tests := []struct {
		name   string
		change func(*Catalog)
	}{
		{name: "cross origin entry", change: func(value *Catalog) { value.Modules[0].FrontendEntry = "https://evil.example/module.js" }},
		{name: "entry query", change: func(value *Catalog) { value.Modules[0].FrontendEntry += "?tenant=other" }},
		{name: "digest mismatch", change: func(value *Catalog) {
			value.Modules[0].ContentDigestSHA256 = "00" + value.Modules[0].ContentDigestSHA256[2:]
		}},
		{name: "future console", change: func(value *Catalog) { value.Modules[0].MinimumConsoleVersion = "2.0.0" }},
		{name: "unknown route", change: func(value *Catalog) { value.Modules[0].Navigation[0].Route = "/identity/other" }},
		{name: "reserved shell route", change: func(value *Catalog) {
			value.Modules[0].Routes[0].Path = "/overview"
			value.Modules[0].Navigation[0].Route = "/overview"
		}},
		{name: "navigation capability drift", change: func(value *Catalog) {
			value.Modules[0].Navigation[0].RequiredCapabilities = []string{"praxis_service_workload_key.create"}
		}},
		{name: "missing locale", change: func(value *Catalog) { delete(value.Modules[0].Navigation[0].Labels, "ja-JP") }},
		{name: "broad API path", change: func(value *Catalog) { value.Modules[0].APIBindings[0].PathPrefixes = []string{"/"} }},
		{name: "missing browser session path", change: func(value *Catalog) { value.Modules[0].APIBindings[0].BrowserSessionPath = "" }},
		{name: "browser session overlaps API", change: func(value *Catalog) { value.Modules[0].APIBindings[0].BrowserSessionPath = "/praxis/management/auth" }},
		{name: "duplicate capability", change: func(value *Catalog) {
			value.Modules[0].Routes[0].RequiredCapabilities = []string{"praxis_service_workload_key.read", "praxis_service_workload_key.read"}
		}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			catalog := validTestCatalog()
			test.change(&catalog)
			if err := catalog.Validate(); err == nil {
				t.Fatal("invalid catalog accepted")
			}
		})
	}
}

func validTestCatalog() Catalog {
	digest := sha256.Sum256([]byte("trusted identity module"))
	return Catalog{
		Schema: Schema, Revision: "release-2026-12-08", ShellContract: ShellContract,
		Modules: []Module{{
			ModuleKey: "praxis-identity", OwnerService: "praxis-identity", Version: "0.1.0", ShellContractVersion: ShellContract,
			FrontendEntry:       "/praxis/modules/praxis-identity/0.1.0/praxis-identity-module.v0.1.0.js",
			ContentDigestSHA256: hex.EncodeToString(digest[:]), Integrity: "sha256-" + base64.StdEncoding.EncodeToString(digest[:]),
			Routes: []Route{{Path: "/identity/workload-keys", Export: "mountPraxisIdentityModule", RequiredCapabilities: []string{"praxis_service_workload_key.read"}}},
			Navigation: []Navigation{{
				Group: "identity", Key: "workload-keys", Route: "/identity/workload-keys", Icon: "key-round",
				Labels:               map[string]string{"en-US": "Workload keys", "zh-CN": "工作负载密钥", "ja-JP": "ワークロードキー"},
				RequiredCapabilities: []string{"praxis_service_workload_key.read"},
			}},
			APIBindings: []APIBinding{{Audience: "praxis-identity", PathPrefixes: []string{"/praxis/management/"}, Methods: []string{"GET", "POST"}, BrowserSessionPath: "/api/identity/v1/auth"}},
			Locales:     []string{"en-US", "zh-CN", "ja-JP"}, MinimumConsoleVersion: "0.1.0",
		}},
	}
}
