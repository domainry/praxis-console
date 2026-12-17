package composition

import (
	"context"
	"errors"
	"net/http"
	"os"
	"strings"

	auditmodule "github.com/domainry/domainry-audit/module"
	identitysdk "github.com/domainry/domainry-identity-sdk"
	identitybrowser "github.com/domainry/domainry-identity-sdk/browsergateway"
	identityhttpapi "github.com/domainry/domainry-identity-sdk/httpapi"
	identityremote "github.com/domainry/domainry-identity-sdk/remote"
	lifecyclemodule "github.com/domainry/domainry-lifecycle/module"
	metadatamodule "github.com/domainry/domainry-metadata/module"
	"github.com/domainry/domainry-runtime/pkg/runtimehost"
)

func installOwnerModules(options *runtimehost.Options) error {
	identityConfig, err := identityRemoteConfigFromEnvironment()
	if err != nil {
		return err
	}
	serviceVerifier, err := consoleApplicationServiceVerifierFromEnvironment()
	if err != nil {
		return err
	}
	options.IdentityFactory = newConsoleIdentityFactory(identityConfig, serviceVerifier)
	options.IdentityBrowserGatewayFactory = func(binding identitysdk.Binding) (identityhttpapi.Adapter, error) {
		adapter, err := identitybrowser.NewAdapter(binding, identityBrowserGatewayConfig())
		if err != nil {
			return nil, err
		}
		return wrapBrowserGatewayWithCSRF(adapter, binding.Authentication(), consoleProduction(), consoleTrustedOriginsFromEnvironment()), nil
	}
	options.AuditFactory = auditmodule.NewFactory(auditmodule.Options{})
	options.MetadataFactory = metadatamodule.NewFactory()
	options.LifecycleFactory = lifecyclemodule.NewFactory(lifecyclemodule.OptionsFromEnvironment())
	return nil
}

type consoleIdentityCapabilities interface {
	identitysdk.Binding
	identitysdk.GlobalApplicationBinding
	identitysdk.BrowserSingleSignOn
	identitysdk.ChallengeAuthenticationBinding
	identitysdk.ActionAssuranceBinding
	identitysdk.ExternalAccountBinding
	identitysdk.ProjectRoleCatalogPublisher
}

type consoleIdentityFactory struct {
	delegate        *identityremote.Factory
	serviceVerifier identitysdk.ApplicationServiceTokenVerifier
}

func newConsoleIdentityFactory(config identityremote.Config, serviceVerifier identitysdk.ApplicationServiceTokenVerifier) *consoleIdentityFactory {
	return &consoleIdentityFactory{delegate: identityremote.NewFactory(config), serviceVerifier: serviceVerifier}
}

func (factory *consoleIdentityFactory) Open(ctx context.Context, application identitysdk.ApplicationRef) (identitysdk.Binding, error) {
	if factory == nil || factory.delegate == nil || factory.serviceVerifier == nil {
		return nil, errors.New("Console Identity factory is unavailable")
	}
	binding, err := factory.delegate.Open(ctx, application)
	return factory.wrapBinding(ctx, binding, err)
}

func (factory *consoleIdentityFactory) OpenExternalWithDatabase(ctx context.Context, application identitysdk.ApplicationRef, database identitysdk.DatabaseHandle) (identitysdk.Binding, error) {
	if factory == nil || factory.delegate == nil || factory.serviceVerifier == nil {
		return nil, errors.New("Console Identity factory is unavailable")
	}
	binding, err := factory.delegate.OpenExternalWithDatabase(ctx, application, database)
	return factory.wrapBinding(ctx, binding, err)
}

func (factory *consoleIdentityFactory) wrapBinding(ctx context.Context, binding identitysdk.Binding, err error) (identitysdk.Binding, error) {
	if err != nil {
		return nil, err
	}
	capabilities, ok := binding.(consoleIdentityCapabilities)
	if !ok {
		_ = binding.Close(context.WithoutCancel(ctx))
		return nil, errors.New("Console Identity binding is missing required capabilities")
	}
	return &consoleIdentityBinding{consoleIdentityCapabilities: capabilities, serviceVerifier: factory.serviceVerifier}, nil
}

func (factory *consoleIdentityFactory) GlobalApplicationBinding() bool {
	return factory != nil && factory.delegate != nil && factory.delegate.GlobalApplicationBinding()
}

type consoleIdentityBinding struct {
	consoleIdentityCapabilities
	serviceVerifier identitysdk.ApplicationServiceTokenVerifier
}

func (binding *consoleIdentityBinding) Descriptor() identitysdk.Descriptor {
	descriptor := binding.consoleIdentityCapabilities.Descriptor()
	capabilities := make([]string, 0, len(descriptor.Capabilities))
	for _, capability := range descriptor.Capabilities {
		if capability != "workflow_workload_identity" {
			capabilities = append(capabilities, capability)
		}
	}
	descriptor.Capabilities = capabilities
	return descriptor
}

func (binding *consoleIdentityBinding) ApplicationServiceVerifier() identitysdk.ApplicationServiceTokenVerifier {
	if binding == nil {
		return nil
	}
	return binding.serviceVerifier
}

var _ identitysdk.Factory = (*consoleIdentityFactory)(nil)
var _ identitysdk.ExternalDatabaseFactory = (*consoleIdentityFactory)(nil)
var _ identitysdk.GlobalApplicationFactory = (*consoleIdentityFactory)(nil)
var _ identitysdk.Binding = (*consoleIdentityBinding)(nil)
var _ identitysdk.GlobalApplicationBinding = (*consoleIdentityBinding)(nil)
var _ identitysdk.BrowserSingleSignOn = (*consoleIdentityBinding)(nil)
var _ identitysdk.ChallengeAuthenticationBinding = (*consoleIdentityBinding)(nil)
var _ identitysdk.ActionAssuranceBinding = (*consoleIdentityBinding)(nil)
var _ identitysdk.ExternalAccountBinding = (*consoleIdentityBinding)(nil)
var _ identitysdk.ProjectRoleCatalogPublisher = (*consoleIdentityBinding)(nil)
var _ identitysdk.ApplicationServiceVerificationBinding = (*consoleIdentityBinding)(nil)

func identityBrowserGatewayConfig() identitybrowser.Config {
	return identitybrowser.Config{
		AllowGlobalApplication: true,
		ApplicationKey:         "praxis-console",
		Cookie: identitybrowser.CookieConfig{
			Name: "praxis_console_identity_refresh", Path: "/api/auth", Secure: consoleProduction(), SameSite: http.SameSiteLaxMode,
		},
		TenantSelectionCookie: identitybrowser.CookieConfig{
			Name: "praxis_console_identity_tenant_selection", Path: "/api/auth", Secure: consoleProduction(), SameSite: http.SameSiteLaxMode,
		},
	}
}

func identityRemoteConfigFromEnvironment() (identityremote.Config, error) {
	return validateConsoleIdentityConfig(identityremote.ConfigFromEnvironment())
}

func validateConsoleIdentityConfig(config identityremote.Config) (identityremote.Config, error) {
	if strings.TrimSpace(config.TenantID) != "" {
		return identityremote.Config{}, errors.New("Console Identity binding must be installation-global")
	}
	if strings.TrimSpace(config.ServiceAccessToken) != "" || strings.TrimSpace(config.ApplicationServiceVerifierAccessToken) != "" {
		return identityremote.Config{}, errors.New("Console Identity binding must not contain a service credential")
	}
	return config, nil
}

func consoleProduction() bool {
	environment := strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV")))
	return environment == "production" || environment == "prod"
}
