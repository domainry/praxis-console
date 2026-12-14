package composition

import (
	"net/http"
	"strings"
	"testing"

	identitysdk "github.com/domainry/domainry-identity-sdk"
	identityremote "github.com/domainry/domainry-identity-sdk/remote"
)

func TestConsoleIdentityBrowserCookiesUsePublicAPIPath(t *testing.T) {
	t.Setenv("APP_ENV", "development")

	config := identityBrowserGatewayConfig()
	if config.Cookie.Path != "/api/auth" || config.TenantSelectionCookie.Path != "/api/auth" {
		t.Fatalf("Console browser cookies must be scoped to the public auth API: refresh=%q tenant_selection=%q", config.Cookie.Path, config.TenantSelectionCookie.Path)
	}
	if config.Cookie.Secure || config.TenantSelectionCookie.Secure {
		t.Fatal("development browser cookies must not require HTTPS")
	}
	if config.Cookie.SameSite != http.SameSiteLaxMode || config.TenantSelectionCookie.SameSite != http.SameSiteLaxMode {
		t.Fatal("Console browser cookies must use SameSite=Lax")
	}
}

func TestConsoleRejectsTenantPinnedIdentityBinding(t *testing.T) {
	_, err := validateConsoleIdentityConfig(identityremote.Config{TenantID: "tenant-default"})
	if err == nil || !strings.Contains(err.Error(), "installation-global") {
		t.Fatalf("expected installation-global Identity binding error, got %v", err)
	}
}

func TestConsoleRejectsStaticIdentityServiceCredential(t *testing.T) {
	for _, config := range []identityremote.Config{
		{ServiceAccessToken: "static-service-credential"},
		{ApplicationServiceVerifierAccessToken: "static-verifier-credential"},
	} {
		_, err := validateConsoleIdentityConfig(config)
		if err == nil || !strings.Contains(err.Error(), "must not contain a service credential") {
			t.Fatalf("expected static service credential rejection, got %v", err)
		}
	}
}

func TestConsoleIdentityBindingDoesNotExposeWorkflowReleaseAuthority(t *testing.T) {
	var binding any = &consoleIdentityBinding{serviceVerifier: &consoleApplicationServiceVerifier{}}
	if _, exposed := binding.(identitysdk.WorkflowWorkloadIdentityBinding); exposed {
		t.Fatal("Console shell must not expose workflow workload release authority")
	}
	serviceBinding, exposed := binding.(identitysdk.ApplicationServiceVerificationBinding)
	if !exposed || serviceBinding.ApplicationServiceVerifier() == nil {
		t.Fatal("Console shell must expose only local Workload Key service verification")
	}
}
