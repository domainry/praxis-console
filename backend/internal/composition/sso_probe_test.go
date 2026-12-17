package composition

import (
	"context"
	"errors"
	sdk "github.com/domainry/domainry-identity-sdk"
	"github.com/domainry/domainry-identity-sdk/browsergateway"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type probeAuth struct {
	sdk.Authentication
	permitted, failLogout bool
	exchanged, revoked    int
	tenant                string
}
type probeBinding struct {
	sdk.Binding
	auth *probeAuth
}
type probeCredentials struct{ sdk.CredentialManager }

func (b probeBinding) Authentication() sdk.Authentication { return b.auth }
func (probeBinding) Credentials() sdk.CredentialManager   { return probeCredentials{} }

const probeOrigin = "https://console.example.com"

func (a *probeAuth) CurrentSession(_ context.Context, r sdk.CurrentSessionRequest) (sdk.SessionView, error) {
	v := sdk.SessionView{TenantID: "tenant-primary"}
	if a.permitted && r.AccessToken == "admin" {
		v.Permissions = []string{"auth.providers.setup_check;scope"}
	}
	return v, nil
}
func (a *probeAuth) CompleteFederatedLogin(_ context.Context, r sdk.CompleteFederatedLoginRequest) (sdk.FederatedLoginCompletion, error) {
	state := r.Values["state"]
	if r.Provider == "saml" && r.Values["SAMLResponse"] == "assertion" {
		state = r.Values["RelayState"]
	}
	return sdk.FederatedLoginCompletion{ReturnURL: probeOrigin + "/auth/callback", State: state, AuthorizationCode: "one-time"}, nil
}
func (a *probeAuth) ExchangeAuthorizationCode(_ context.Context, r sdk.ExchangeAuthorizationCodeRequest) (sdk.AuthSession, error) {
	a.exchanged++
	var v sdk.AuthSession
	if r.Code != "one-time" || r.ApplicationKey != "praxis-console" || r.ReturnURL != probeOrigin+"/auth/callback" {
		return v, errors.New("invalid")
	}
	v.TenantID = a.tenant
	v.User.UserID = "mapped"
	v.RefreshToken = "secret-refresh"
	v.AccessToken = "secret-access"
	return v, nil
}
func (a *probeAuth) LogoutSession(_ context.Context, r sdk.LogoutRequest) error {
	if r.RefreshToken == "secret-refresh" && string(r.TenantID) == a.tenant {
		a.revoked++
	}
	if a.failLogout {
		return errors.New("failure")
	}
	return nil
}
func TestSSOProbe(t *testing.T) {
	a := &probeAuth{permitted: true, tenant: "tenant-primary"}
	gateway, err := browsergateway.New(probeBinding{auth: a}, identityBrowserGatewayConfig())
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/auth/providers/{provider}/callback", gateway.ProviderCallback)
	mux.HandleFunc("/api/auth/code/exchange", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) })
	handler := newBrowserCSRFMiddleware(loginProbe(mux, a), []byte("key"), true, []string{probeOrigin})
	send := func(r *http.Request) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	const form = "RelayState=state&SAMLResponse=assertion"
	for _, body := range []string{"", form, form + "&RelayState=bad", form + "&extra=1"} {
		r := httptest.NewRequest("POST", probeOrigin+"/api/auth/providers/saml/callback", strings.NewReader(body))
		r.Header.Set("Origin", "https://idp.example.com")
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("Cookie", "praxis_console_identity_refresh=admin")
		if body == "" {
			r = httptest.NewRequest("GET", probeOrigin+"/api/auth/providers/oidc/callback?state=state&code=external", nil)
		}
		w := send(r)
		if body != "" && body != form {
			if w.Code != 403 {
				t.Fatal(w.Code)
			}
			continue
		}
		if w.Code != 303 || w.Header().Get("Location") != probeOrigin+"/auth/callback?code=one-time&state=state" {
			t.Fatal(w.Code, w.Header(), w.Body)
		}
	}
	for _, status := range []int{204, 403, 200, 422, 502} {
		a.permitted = status != 403
		a.failLogout = status == 502
		if status == 422 {
			a.tenant = "other-tenant"
		}
		r := httptest.NewRequest("POST", probeOrigin+"/api/auth/code/exchange", strings.NewReader(`{"code":"one-time","return_url":"https://console.example.com/auth/callback"}`))
		r.Header.Set("Origin", probeOrigin)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer admin")
		if status != 204 {
			r.Header.Set("X-Praxis-Login-Test", "1")
		}
		w := send(r)
		if w.Code != status || w.Header().Get("Set-Cookie") != "" || strings.Contains(w.Body.String(), "secret") || strings.Contains(w.Body.String(), "mapped") != (status == 200) {
			t.Fatal(status, w.Code, w.Header(), w.Body)
		}
	}
	if a.exchanged != 3 || a.revoked != 3 {
		t.Fatal(a)
	}
}
