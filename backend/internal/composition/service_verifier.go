package composition

import (
	"context"
	"errors"
	"os"
	"strings"
	"time"

	identitysdk "github.com/domainry/domainry-identity-sdk"
	praxisserviceidentity "github.com/domainry/praxis-identity-sdk/serviceidentity"
)

const maximumConsoleServiceTokenLifetime = 5*time.Minute + 30*time.Second

type praxisServicePrincipalVerifier interface {
	Verify(string, string, praxisserviceidentity.Grant, time.Time) (praxisserviceidentity.Principal, error)
}

type consoleApplicationServiceVerifier struct {
	verifier praxisServicePrincipalVerifier
	now      func() time.Time
}

func consoleApplicationServiceVerifierFromEnvironment() (*consoleApplicationServiceVerifier, error) {
	issuer := strings.TrimSpace(os.Getenv("PRAXIS_IDENTITY_RUNTIME_ISSUER"))
	trustBundle := strings.TrimSpace(os.Getenv("PRAXIS_CONSOLE_SERVICE_TRUST_BUNDLE_FILE"))
	if issuer == "" || trustBundle == "" {
		return nil, errors.New("Console service identity issuer and trust bundle are required")
	}
	verifier, err := praxisserviceidentity.LoadVerifier(issuer, trustBundle)
	if err != nil {
		return nil, errors.New("open Console service identity verifier")
	}
	return &consoleApplicationServiceVerifier{verifier: verifier, now: func() time.Time { return time.Now().UTC() }}, nil
}

func (verifier *consoleApplicationServiceVerifier) Verify(
	ctx context.Context,
	request identitysdk.VerifyApplicationServiceTokenRequest,
) (identitysdk.ApplicationServicePrincipal, error) {
	if verifier == nil || verifier.verifier == nil || verifier.now == nil || ctx == nil {
		return identitysdk.ApplicationServicePrincipal{}, serviceIdentityError(identitysdk.ErrorClassUnavailable, "identity.service_verifier_unavailable", nil)
	}
	if err := ctx.Err(); err != nil {
		return identitysdk.ApplicationServicePrincipal{}, serviceIdentityError(identitysdk.ErrorClassUnavailable, "identity.service_verifier_unavailable", err)
	}
	if !request.Audience.Valid() || !request.Grant.Valid() {
		return identitysdk.ApplicationServicePrincipal{}, serviceIdentityError(identitysdk.ErrorClassBadRequest, "identity.application_service_verify_invalid", nil)
	}
	now := verifier.now().UTC()
	if now.IsZero() {
		return identitysdk.ApplicationServicePrincipal{}, serviceIdentityError(identitysdk.ErrorClassUnavailable, "identity.service_verifier_unavailable", nil)
	}
	principal, err := verifier.verifier.Verify(request.AccessToken, string(request.Audience), praxisserviceidentity.Grant{
		Resource: string(request.Grant.Resource),
		Action:   string(request.Grant.Action),
	}, now)
	if err != nil {
		return identitysdk.ApplicationServicePrincipal{}, serviceIdentityError(identitysdk.ErrorClassForbidden, "identity.service_token_invalid", nil)
	}
	tenantID := identitysdk.TenantID(principal.TenantID)
	applicationKey := identitysdk.ApplicationKey(principal.ApplicationKey)
	subjectID := identitysdk.SubjectID(principal.Subject)
	authorizationRevision := identitysdk.AuthorizationRevision(principal.AuthorizationRevision)
	if !tenantID.Valid() || !applicationKey.Valid() || !subjectID.Valid() || !authorizationRevision.Valid() ||
		principal.Subject != "service:"+principal.ApplicationKey || principal.Audience != string(request.Audience) ||
		strings.TrimSpace(principal.WorkloadKeyID) == "" || !principal.ExpiresAt.After(now) ||
		principal.ExpiresAt.After(now.Add(maximumConsoleServiceTokenLifetime)) {
		return identitysdk.ApplicationServicePrincipal{}, serviceIdentityError(identitysdk.ErrorClassForbidden, "identity.service_token_invalid", nil)
	}
	return identitysdk.ApplicationServicePrincipal{
		SubjectID: subjectID,
		Application: identitysdk.ApplicationRef{
			TenantID: tenantID, ApplicationKey: applicationKey,
		},
		Audience: request.Audience, CredentialID: principal.WorkloadKeyID,
		AuthorizationRevision: authorizationRevision, ExpiresAt: principal.ExpiresAt,
	}, nil
}

func serviceIdentityError(class identitysdk.ErrorClass, code string, cause error) error {
	return &identitysdk.Error{Class: class, Code: code, Cause: cause}
}

var _ identitysdk.ApplicationServiceTokenVerifier = (*consoleApplicationServiceVerifier)(nil)
