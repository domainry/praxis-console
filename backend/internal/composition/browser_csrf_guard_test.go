package composition

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestBrowserCSRFMiddlewareEnforcesOriginRefererAndRotatingSessionBoundCSRF(t *testing.T) {
	key := []byte("0123456789abcdef0123456789abcdef")
	refreshSeq := 0
	backend := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/auth/login":
			http.SetCookie(w, &http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-1", Path: "/api/auth", HttpOnly: true})
			w.WriteHeader(http.StatusOK)
		case "/api/auth/refresh":
			refreshSeq++
			http.SetCookie(w, &http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-2", Path: "/api/auth", HttpOnly: true})
			w.WriteHeader(http.StatusOK)
		case "/api/auth/session/tenant":
			http.SetCookie(w, &http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-tenant-2", Path: "/api/auth", HttpOnly: true})
			w.WriteHeader(http.StatusOK)
		case "/api/auth/challenges/verify":
			w.WriteHeader(http.StatusOK)
		case "/api/auth/logout":
			w.WriteHeader(http.StatusNoContent)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	handler := newBrowserCSRFMiddleware(backend, key, true, []string{"https://console.example.com"})

	// 1. Cross-origin login rejected
	badLogin := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/login", nil)
	badLogin.Header.Set("Origin", "https://evil.example.com")
	badLoginRec := httptest.NewRecorder()
	handler.ServeHTTP(badLoginRec, badLogin)
	if badLoginRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for untrusted Origin, got %d", badLoginRec.Code)
	}

	// 2. Null Origin rejected
	nullOrigin := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/login", nil)
	nullOrigin.Header.Set("Origin", "null")
	nullRec := httptest.NewRecorder()
	handler.ServeHTTP(nullRec, nullOrigin)
	if nullRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for null Origin, got %d", nullRec.Code)
	}

	// 3. Untrusted Referer rejected when Origin absent
	badRef := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/login", nil)
	badRef.Header.Set("Referer", "https://evil.example.com/phish")
	badRefRec := httptest.NewRecorder()
	handler.ServeHTTP(badRefRec, badRef)
	if badRefRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for untrusted Referer, got %d", badRefRec.Code)
	}

	// 4. Trusted login issues Secure SameSite=Lax CSRF cookie + header
	loginReq := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/login", nil)
	loginReq.Header.Set("Origin", "https://console.example.com")
	loginRec := httptest.NewRecorder()
	handler.ServeHTTP(loginRec, loginReq)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on login, got %d", loginRec.Code)
	}
	csrf1 := loginRec.Header().Get(csrfHeaderName)
	if csrf1 == "" {
		t.Fatal("expected X-CSRF-Token header after login")
	}
	var csrfCookie *http.Cookie
	for _, c := range loginRec.Result().Cookies() {
		if c.Name == csrfCookieName {
			csrfCookie = c
		}
	}
	if csrfCookie == nil || !csrfCookie.Secure || csrfCookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("unexpected CSRF cookie attributes: %+v", csrfCookie)
	}

	// 5. Cookie-based refresh without CSRF rejected
	noCSRF := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/refresh", nil)
	noCSRF.Header.Set("Origin", "https://console.example.com")
	noCSRF.AddCookie(&http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-1"})
	noCSRF.AddCookie(&http.Cookie{Name: csrfCookieName, Value: csrf1})
	noCSRFRec := httptest.NewRecorder()
	handler.ServeHTTP(noCSRFRec, noCSRF)
	if noCSRFRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when X-CSRF-Token missing, got %d", noCSRFRec.Code)
	}

	// 6. CSRF token from session-1 rejected when presented with session-other (session binding)
	wrongSession := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/refresh", nil)
	wrongSession.Header.Set("Origin", "https://console.example.com")
	wrongSession.Header.Set(csrfHeaderName, csrf1)
	wrongSession.AddCookie(&http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-other"})
	wrongSession.AddCookie(&http.Cookie{Name: csrfCookieName, Value: csrf1})
	wrongSessionRec := httptest.NewRecorder()
	handler.ServeHTTP(wrongSessionRec, wrongSession)
	if wrongSessionRec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for cross-session CSRF token, got %d", wrongSessionRec.Code)
	}

	// 7. Valid refresh succeeds and rotates CSRF token
	okRefresh := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/refresh", nil)
	okRefresh.Header.Set("Origin", "https://console.example.com")
	okRefresh.Header.Set(csrfHeaderName, csrf1)
	okRefresh.AddCookie(&http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-1"})
	okRefresh.AddCookie(&http.Cookie{Name: csrfCookieName, Value: csrf1})
	okRefreshRec := httptest.NewRecorder()
	handler.ServeHTTP(okRefreshRec, okRefresh)
	if okRefreshRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on valid refresh, got %d", okRefreshRec.Code)
	}
	csrf2 := okRefreshRec.Header().Get(csrfHeaderName)
	if csrf2 == "" || csrf2 == csrf1 {
		t.Fatalf("expected rotated CSRF token on refresh, got %q", csrf2)
	}

	// 8. Tenant switch rotates CSRF token
	switchReq := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/session/tenant", nil)
	switchReq.Header.Set("Origin", "https://console.example.com")
	switchReq.Header.Set(csrfHeaderName, csrf2)
	switchReq.AddCookie(&http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-2"})
	switchReq.AddCookie(&http.Cookie{Name: csrfCookieName, Value: csrf2})
	switchRec := httptest.NewRecorder()
	handler.ServeHTTP(switchRec, switchReq)
	if switchRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on tenant switch, got %d", switchRec.Code)
	}
	csrf3 := switchRec.Header().Get(csrfHeaderName)
	if csrf3 == "" || csrf3 == csrf2 {
		t.Fatalf("expected rotated CSRF token on tenant switch, got %q", csrf3)
	}

	// 9. Assurance verification rotates CSRF token
	assuranceReq := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/challenges/verify", nil)
	assuranceReq.Header.Set("Origin", "https://console.example.com")
	assuranceReq.Header.Set(csrfHeaderName, csrf3)
	assuranceReq.AddCookie(&http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-tenant-2"})
	assuranceReq.AddCookie(&http.Cookie{Name: csrfCookieName, Value: csrf3})
	assuranceRec := httptest.NewRecorder()
	handler.ServeHTTP(assuranceRec, assuranceReq)
	if assuranceRec.Code != http.StatusOK {
		t.Fatalf("expected 200 on assurance verify, got %d", assuranceRec.Code)
	}
	csrf4 := assuranceRec.Header().Get(csrfHeaderName)
	if csrf4 == "" || csrf4 == csrf3 {
		t.Fatalf("expected rotated CSRF token on assurance verify, got %q", csrf4)
	}

	// 10. Logout clears CSRF cookie
	logoutReq := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/logout", nil)
	logoutReq.Header.Set("Origin", "https://console.example.com")
	logoutReq.Header.Set(csrfHeaderName, csrf4)
	logoutReq.AddCookie(&http.Cookie{Name: "praxis_console_identity_refresh", Value: "refresh-session-tenant-2"})
	logoutReq.AddCookie(&http.Cookie{Name: csrfCookieName, Value: csrf4})
	logoutRec := httptest.NewRecorder()
	handler.ServeHTTP(logoutRec, logoutReq)
	if logoutRec.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on logout, got %d", logoutRec.Code)
	}
}

func TestRefreshAfterConsoleRestart(t *testing.T) {
	oldKey := []byte("previous process key")
	key := []byte("current process key")
	stale := issueBoundCSRFToken(oldKey, "refresh:live")
	calls := 0
	handler := newBrowserCSRFMiddleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		w.WriteHeader(http.StatusOK)
	}), key, true, nil)
	send := func(path, site, token, header string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(http.MethodPost, "https://console.example.com/api/auth/"+path, nil)
		r.Header.Set("Origin", "https://console.example.com")
		r.Header.Set("Sec-Fetch-Site", site)
		r.AddCookie(&http.Cookie{Name: "praxis_console_identity_refresh", Value: "live"})
		r.AddCookie(&http.Cookie{Name: csrfCookieName, Value: token})
		r.Header.Set(csrfHeaderName, header)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	for _, denied := range []*httptest.ResponseRecorder{
		send("refresh", "cross-site", stale, stale),
		send("refresh", "same-origin", stale, ""),
		send("refresh", "same-origin", stale, "other"),
		send("logout", "same-origin", stale, stale),
	} {
		if denied.Code != http.StatusForbidden || len(denied.Result().Cookies()) != 0 {
			t.Fatal("invalid request received a replacement cookie or was accepted")
		}
	}
	rejected := send("refresh", "same-origin", stale, stale)
	cookies := rejected.Result().Cookies()
	if rejected.Code != http.StatusForbidden || calls != 0 || len(cookies) != 1 || cookies[0].Name != csrfCookieName {
		t.Fatal("stale refresh must not reach Identity and should issue a new CSRF challenge")
	}
	fresh := cookies[0].Value
	if validateBoundCSRFToken(key, "refresh:other", fresh, fresh) {
		t.Fatal("replacement must remain session-bound")
	}
	if send("refresh", "same-origin", fresh, fresh).Code != http.StatusOK || calls != 1 {
		t.Fatal("fresh challenge did not allow one normal refresh")
	}
}
