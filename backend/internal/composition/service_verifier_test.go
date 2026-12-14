package composition

import (
	"context"
	"errors"
	"testing"
	"time"

	identitysdk "github.com/domainry/domainry-identity-sdk"
	praxisserviceidentity "github.com/domainry/praxis-identity-sdk/serviceidentity"
)

type servicePrincipalVerifierStub struct {
	principal praxisserviceidentity.Principal
	err       error
	token     string
	audience  string
	grant     praxisserviceidentity.Grant
	now       time.Time
}

func (stub *servicePrincipalVerifierStub) Verify(token, audience string, grant praxisserviceidentity.Grant, now time.Time) (praxisserviceidentity.Principal, error) {
	stub.token, stub.audience, stub.grant, stub.now = token, audience, grant, now
	return stub.principal, stub.err
}

func TestConsoleServiceVerifierProjectsExactWorkloadPrincipal(t *testing.T) {
	now := time.Date(2026, 12, 13, 1, 2, 3, 0, time.UTC)
	stub := &servicePrincipalVerifierStub{principal: praxisserviceidentity.Principal{
		Subject: "service:praxis-monitoring", Audience: "praxis-console", TenantID: "tenant-a",
		ApplicationKey: "praxis-monitoring", WorkloadKeyID: "monitoring-key-1",
		AuthorizationRevision: "revision-1", ExpiresAt: now.Add(5 * time.Minute),
	}}
	verifier := &consoleApplicationServiceVerifier{verifier: stub, now: func() time.Time { return now }}
	request := identitysdk.VerifyApplicationServiceTokenRequest{
		AccessToken: "signed-service-token", Audience: "praxis-console",
		Grant: identitysdk.ApplicationServiceGrant{Resource: "monitoring.snapshot", Action: "read"},
	}
	principal, err := verifier.Verify(t.Context(), request)
	if err != nil {
		t.Fatal(err)
	}
	if stub.token != request.AccessToken || stub.audience != string(request.Audience) ||
		stub.grant != (praxisserviceidentity.Grant{Resource: "monitoring.snapshot", Action: "read"}) || !stub.now.Equal(now) {
		t.Fatalf("verification input was not preserved: token=%q audience=%q grant=%+v now=%s", stub.token, stub.audience, stub.grant, stub.now)
	}
	if principal.SubjectID != "service:praxis-monitoring" || principal.Application.TenantID != "tenant-a" ||
		principal.Application.ApplicationKey != "praxis-monitoring" || principal.Audience != "praxis-console" ||
		principal.CredentialID != "monitoring-key-1" || principal.AuthorizationRevision != "revision-1" ||
		!principal.ExpiresAt.Equal(now.Add(5*time.Minute)) {
		t.Fatalf("unexpected projected principal: %+v", principal)
	}
}

func TestConsoleServiceVerifierFailsClosed(t *testing.T) {
	now := time.Date(2026, 12, 13, 1, 2, 3, 0, time.UTC)
	validRequest := identitysdk.VerifyApplicationServiceTokenRequest{
		AccessToken: "signed-service-token", Audience: "praxis-console",
		Grant: identitysdk.ApplicationServiceGrant{Resource: "monitoring.snapshot", Action: "read"},
	}
	tests := []struct {
		name      string
		verifier  *consoleApplicationServiceVerifier
		request   identitysdk.VerifyApplicationServiceTokenRequest
		wantClass identitysdk.ErrorClass
	}{
		{name: "missing verifier", verifier: &consoleApplicationServiceVerifier{}, request: validRequest, wantClass: identitysdk.ErrorClassUnavailable},
		{name: "invalid request", verifier: &consoleApplicationServiceVerifier{verifier: &servicePrincipalVerifierStub{}, now: func() time.Time { return now }}, request: identitysdk.VerifyApplicationServiceTokenRequest{}, wantClass: identitysdk.ErrorClassBadRequest},
		{name: "invalid token", verifier: &consoleApplicationServiceVerifier{verifier: &servicePrincipalVerifierStub{err: praxisserviceidentity.ErrForbidden}, now: func() time.Time { return now }}, request: validRequest, wantClass: identitysdk.ErrorClassForbidden},
		{name: "mismatched principal", verifier: &consoleApplicationServiceVerifier{verifier: &servicePrincipalVerifierStub{principal: praxisserviceidentity.Principal{Subject: "service:other", Audience: "other", TenantID: "tenant-a", ApplicationKey: "other", WorkloadKeyID: "key-1", AuthorizationRevision: "revision-1", ExpiresAt: now.Add(time.Minute)}}, now: func() time.Time { return now }}, request: validRequest, wantClass: identitysdk.ErrorClassForbidden},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			_, err := test.verifier.Verify(context.Background(), test.request)
			var identityError *identitysdk.Error
			if !errors.As(err, &identityError) || identityError.Class != test.wantClass {
				t.Fatalf("error=%v", err)
			}
		})
	}
}
