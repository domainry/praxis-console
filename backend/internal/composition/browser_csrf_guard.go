package composition

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net/http"
	"net/url"
	"os"
	"strings"

	identitysdk "github.com/domainry/domainry-identity-sdk"
	identityhttpapi "github.com/domainry/domainry-identity-sdk/httpapi"
)

const (
	csrfCookieName = "praxis_console_csrf"
	csrfHeaderName = "X-CSRF-Token"
)

type browserCSRFGuardedAdapter struct {
	identityhttpapi.Adapter
	handler http.Handler
}

func wrapBrowserGatewayWithCSRF(adapter identityhttpapi.Adapter, auth identitysdk.Authentication, secure bool, trustedOrigins []string) identityhttpapi.Adapter {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		panic(err)
	}
	return &browserCSRFGuardedAdapter{
		Adapter: adapter,
		handler: newBrowserCSRFMiddleware(loginProbe(adapter.Handler(), auth), key, secure, trustedOrigins),
	}
}

func (a *browserCSRFGuardedAdapter) Handler() http.Handler {
	return a.handler
}

func consoleTrustedOriginsFromEnvironment() []string {
	raw := strings.TrimSpace(os.Getenv("PRAXIS_CONSOLE_TRUSTED_ORIGINS"))
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	origins := make([]string, 0, len(parts))
	for _, part := range parts {
		if normalized, ok := normalizeOriginValue(part); ok {
			origins = append(origins, normalized)
		}
	}
	return origins
}

func newBrowserCSRFMiddleware(next http.Handler, hmacKey []byte, secure bool, trustedOrigins []string) http.Handler {
	allowed := make(map[string]struct{}, len(trustedOrigins))
	for _, origin := range trustedOrigins {
		if normalized, ok := normalizeOriginValue(origin); ok {
			allowed[normalized] = struct{}{}
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if isUnsafeHTTPMethod(r.Method) {
			if !requestOriginTrusted(r, allowed) {
				if assertionPost(w, r) {
					isolated := r.Clone(r.Context())
					isolated.Header.Del("Cookie")
					next.ServeHTTP(w, isolated)
					return
				}
				writeCSRFSecurityError(w, http.StatusForbidden, "auth.origin_rejected", "untrusted request origin")
				return
			}
			sessionCookieValue := activeBrowserSessionCookie(r)
			if sessionCookieValue != "" && requiresCSRFValidation(r.URL.Path) {
				cookieToken := readCookieValue(r, csrfCookieName)
				headerToken := strings.TrimSpace(r.Header.Get(csrfHeaderName))
				if !validateBoundCSRFToken(hmacKey, sessionCookieValue, cookieToken, headerToken) {
					// A restart can invalidate the signature while Identity still owns a live session.
					// Reject this request. Only a same-origin browser presenting the matching
					// cookie/header pair may obtain a fresh challenge for a separate refresh.
					if r.Method == http.MethodPost && normalizeAuthSubpath(r.URL.Path) == "/refresh" &&
						r.Header.Get("Sec-Fetch-Site") == "same-origin" && r.Header.Get("Origin") != "" &&
						cookieToken != "" && subtle.ConstantTimeCompare([]byte(cookieToken), []byte(headerToken)) == 1 {
						w.Header().Set("Cache-Control", "no-store")
						setBoundCSRFToken(w, hmacKey, sessionCookieValue, secure)
					}
					writeCSRFSecurityError(w, http.StatusForbidden, "auth.csrf_invalid", "invalid or missing csrf token")
					return
				}
			}
		}

		recorder := &csrfResponseWriter{
			ResponseWriter: w,
			request:        r,
			hmacKey:        hmacKey,
			secure:         secure,
		}
		next.ServeHTTP(recorder, r)
		if !recorder.wroteHeader {
			recorder.finalize(http.StatusOK)
		}
	})
}

type csrfResponseWriter struct {
	http.ResponseWriter
	request     *http.Request
	hmacKey     []byte
	secure      bool
	wroteHeader bool
}

func (w *csrfResponseWriter) WriteHeader(statusCode int) {
	if !w.wroteHeader {
		w.finalize(statusCode)
		w.wroteHeader = true
	}
	w.ResponseWriter.WriteHeader(statusCode)
}

func (w *csrfResponseWriter) Write(payload []byte) (int, error) {
	if !w.wroteHeader {
		w.WriteHeader(http.StatusOK)
	}
	return w.ResponseWriter.Write(payload)
}

func (w *csrfResponseWriter) finalize(statusCode int) {
	path := normalizeAuthSubpath(w.request.URL.Path)
	if path == "/logout" && statusCode >= 200 && statusCode < 300 {
		http.SetCookie(w.ResponseWriter, &http.Cookie{
			Name:     csrfCookieName,
			Value:    "",
			Path:     "/",
			MaxAge:   -1,
			Secure:   w.secure,
			HttpOnly: false,
			SameSite: http.SameSiteLaxMode,
		})
		return
	}
	if statusCode < 200 || statusCode >= 300 || !rotatesCSRFToken(path) {
		return
	}
	binding := responseSessionCookie(w.Header())
	if binding == "" {
		binding = activeBrowserSessionCookie(w.request)
	}
	if binding == "" {
		return
	}
	setBoundCSRFToken(w.ResponseWriter, w.hmacKey, binding, w.secure)
}

func setBoundCSRFToken(w http.ResponseWriter, key []byte, binding string, secure bool) {
	token := issueBoundCSRFToken(key, binding)
	w.Header().Set(csrfHeaderName, token)
	http.SetCookie(w, &http.Cookie{
		Name:     csrfCookieName,
		Value:    token,
		Path:     "/",
		Secure:   secure,
		HttpOnly: false,
		SameSite: http.SameSiteLaxMode,
	})
}

func isUnsafeHTTPMethod(method string) bool {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodOptions, http.MethodTrace:
		return false
	default:
		return true
	}
}

func normalizeAuthSubpath(path string) string {
	trimmed := strings.TrimSuffix(strings.TrimSpace(path), "/")
	for _, prefix := range []string{"/api/auth", "/browser/auth", "/auth"} {
		if strings.HasPrefix(trimmed, prefix+"/") {
			return strings.TrimPrefix(trimmed, prefix)
		}
		if trimmed == prefix {
			return "/"
		}
	}
	return trimmed
}

func requiresCSRFValidation(path string) bool {
	switch normalizeAuthSubpath(path) {
	case "/refresh",
		"/logout",
		"/session/tenant",
		"/change-password",
		"/challenges",
		"/challenges/verify":
		return true
	default:
		return false
	}
}

func rotatesCSRFToken(path string) bool {
	subpath := normalizeAuthSubpath(path)
	switch subpath {
	case "/login",
		"/change-password",
		"/refresh",
		"/session/tenant",
		"/code/exchange",
		"/challenges/verify":
		return true
	}
	return strings.HasPrefix(subpath, "/providers/") && strings.HasSuffix(subpath, "/verify")
}

func requestOriginTrusted(r *http.Request, allowed map[string]struct{}) bool {
	origins := r.Header.Values("Origin")
	if len(origins) > 1 {
		return false
	}
	if len(origins) == 1 {
		origin, ok := normalizeOriginValue(origins[0])
		if !ok {
			return false
		}
		return originMatchesRequestOrAllowed(r, origin, allowed)
	}
	referers := r.Header.Values("Referer")
	if len(referers) > 1 {
		return false
	}
	if len(referers) == 1 && strings.TrimSpace(referers[0]) != "" {
		parsed, err := url.Parse(strings.TrimSpace(referers[0]))
		if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
			return false
		}
		origin, ok := normalizeOriginValue(parsed.Scheme + "://" + parsed.Host)
		if !ok {
			return false
		}
		return originMatchesRequestOrAllowed(r, origin, allowed)
	}
	return true
}

func originMatchesRequestOrAllowed(r *http.Request, origin string, allowed map[string]struct{}) bool {
	if _, ok := allowed[origin]; ok {
		return true
	}
	expected := requestSelfOrigin(r)
	return expected != "" && origin == expected
}

func requestSelfOrigin(r *http.Request) string {
	host := strings.TrimSpace(r.Header.Get("X-Forwarded-Host"))
	if host == "" {
		host = strings.TrimSpace(r.Host)
	}
	if host == "" || strings.Contains(host, ",") {
		return ""
	}
	scheme := strings.ToLower(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")))
	if scheme != "http" && scheme != "https" {
		if r.TLS != nil {
			scheme = "https"
		} else {
			scheme = "http"
		}
	}
	origin, ok := normalizeOriginValue(scheme + "://" + host)
	if !ok {
		return ""
	}
	return origin
}

func normalizeOriginValue(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.EqualFold(trimmed, "null") {
		return "", false
	}
	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" || parsed.User != nil ||
		(parsed.Scheme != "http" && parsed.Scheme != "https") ||
		parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return "", false
	}
	return strings.ToLower(parsed.Scheme) + "://" + strings.ToLower(parsed.Host), true
}

func activeBrowserSessionCookie(r *http.Request) string {
	if value := readCookieValue(r, "praxis_console_identity_refresh"); value != "" {
		return "refresh:" + value
	}
	if value := readCookieValue(r, "praxis_console_identity_tenant_selection"); value != "" {
		return "tenant:" + value
	}
	return ""
}

func responseSessionCookie(headers http.Header) string {
	for _, raw := range headers.Values("Set-Cookie") {
		name, value, ok := parseSetCookiePair(raw)
		if !ok || value == "" {
			continue
		}
		switch name {
		case "praxis_console_identity_refresh":
			return "refresh:" + value
		case "praxis_console_identity_tenant_selection":
			return "tenant:" + value
		}
	}
	return ""
}

func parseSetCookiePair(raw string) (string, string, bool) {
	first := strings.SplitN(raw, ";", 2)[0]
	parts := strings.SplitN(first, "=", 2)
	if len(parts) != 2 {
		return "", "", false
	}
	return strings.TrimSpace(parts[0]), strings.TrimSpace(parts[1]), true
}

func readCookieValue(r *http.Request, name string) string {
	cookie, err := r.Cookie(name)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(cookie.Value)
}

func issueBoundCSRFToken(key []byte, sessionBinding string) string {
	nonce := make([]byte, 16)
	if _, err := rand.Read(nonce); err != nil {
		panic(err)
	}
	nonceHex := hex.EncodeToString(nonce)
	sig := signCSRFToken(key, nonceHex, sessionBinding)
	return "v1." + nonceHex + "." + sig
}

func validateBoundCSRFToken(key []byte, sessionBinding, cookieToken, headerToken string) bool {
	if cookieToken == "" || headerToken == "" {
		return false
	}
	if subtle.ConstantTimeCompare([]byte(cookieToken), []byte(headerToken)) != 1 {
		return false
	}
	parts := strings.Split(headerToken, ".")
	if len(parts) != 3 || parts[0] != "v1" || len(parts[1]) != 32 || len(parts[2]) != 64 {
		return false
	}
	expected := signCSRFToken(key, parts[1], sessionBinding)
	return subtle.ConstantTimeCompare([]byte(parts[2]), []byte(expected)) == 1
}

func signCSRFToken(key []byte, nonceHex, sessionBinding string) string {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(nonceHex))
	mac.Write([]byte("|"))
	sum := sha256.Sum256([]byte(sessionBinding))
	mac.Write(sum[:])
	return hex.EncodeToString(mac.Sum(nil))
}

func writeCSRFSecurityError(w http.ResponseWriter, status int, code, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_, _ = w.Write([]byte(`{"code":"` + code + `","message":"` + message + `"}`))
}
