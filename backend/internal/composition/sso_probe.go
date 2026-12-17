package composition

import (
	"context"
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/domainry/domainry-foundation/httpresponse"
	sdk "github.com/domainry/domainry-identity-sdk"
)

var providerCallbackPath = regexp.MustCompile(`^/providers/[a-z][a-z0-9_-]{1,63}/callback$`)

// SAML browser POSTs originate at the IdP, not at the console. Accept only
// the assertion form, without ambient credentials. Identity still verifies
// the assertion, audience, signature and one-time RelayState.
func assertionPost(w http.ResponseWriter, r *http.Request) bool {
	if r.Method != "POST" || strings.TrimSpace(r.URL.Path) != r.URL.Path || strings.HasSuffix(r.URL.Path, "/") || !providerCallbackPath.MatchString(normalizeAuthSubpath(r.URL.Path)) || r.URL.RawPath != "" || r.URL.RawQuery != "" || r.URL.ForceQuery || len(r.Header.Values("Authorization")) > 0 || len(r.Header.Values("Content-Type")) != 1 {
		return false
	}
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/x-www-form-urlencoded" {
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	if r.ParseForm() != nil || len(r.PostForm) != 2 {
		return false
	}
	for _, key := range []string{"SAMLResponse", "RelayState"} {
		if len(r.PostForm[key]) != 1 || strings.TrimSpace(r.PostForm.Get(key)) == "" {
			return false
		}
	}
	return true
}

func loginProbe(next http.Handler, auth sdk.Authentication) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if normalizeAuthSubpath(r.URL.Path) != "/code/exchange" || r.Header.Get("X-Praxis-Login-Test") == "" {
			next.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		fail := func(status int, code string) {
			httpresponse.WriteError(w, r, httpresponse.Failure{Status: status, Code: code, Message: code})
		}
		if r.Method != "POST" || r.Header.Get("X-Praxis-Login-Test") != "1" || len(r.Header.Values("Authorization")) != 1 || r.Header.Get("Content-Type") != "application/json" || len(r.Header.Values("Cookie")) != 0 || r.URL.RawQuery != "" || r.ContentLength > 8192 {
			fail(400, "sso.invalid_probe")
			return
		}
		bearer, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		origin, valid := normalizeOriginValue(r.Header.Get("Origin"))
		if !ok || bearer == "" || !valid {
			fail(403, "sso.probe_denied")
			return
		}
		var in struct {
			Code   string `json:"code"`
			Return string `json:"return_url"`
		}
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&in) != nil || decoder.Decode(new(any)) != io.EOF || in.Return != origin+"/auth/callback" || len(in.Code) == 0 || len(in.Code) > 2048 || strings.ContainsAny(in.Code, " \r\n\t") {
			fail(400, "sso.invalid_probe")
			return
		}
		admin, err := auth.CurrentSession(r.Context(), sdk.CurrentSessionRequest{AccessToken: bearer})
		allowed := false
		for _, p := range admin.Permissions {
			key, _, _ := strings.Cut(p, ";")
			if key == "auth.providers.setup_check" {
				allowed = true
			}
		}
		if err != nil || !allowed || admin.MustChangePassword || !admin.TenantID.Valid() {
			fail(403, "sso.probe_denied")
			return
		}
		// Keep this exchange server-side. No session credentials reach the opener,
		// browser cookie jar or remote Identity module.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), 15*time.Second)
		defer cancel()
		const app = "praxis-console"
		session, err := auth.ExchangeAuthorizationCode(ctx, sdk.ExchangeAuthorizationCodeRequest{ApplicationKey: app, Code: in.Code, ReturnURL: in.Return})
		if err != nil {
			fail(422, "sso.exchange_failed")
			return
		}
		cleanup, release := context.WithTimeout(context.WithoutCancel(r.Context()), 8*time.Second)
		defer release()
		if session.RefreshToken == "" || auth.LogoutSession(cleanup, sdk.LogoutRequest{ApplicationKey: app, TenantID: sdk.TenantID(session.TenantID), RefreshToken: session.RefreshToken}) != nil {
			fail(502, "sso.cleanup_failed")
			return
		}
		if session.TenantID != string(admin.TenantID) || session.User.UserID == "" || session.AccessToken == "" {
			fail(422, "sso.mapping_failed")
			return
		}
		httpresponse.WriteJSON(w, 200, map[string]string{"user_id": session.User.UserID, "email": session.User.Email, "role": session.DefaultRole})
	})
}
