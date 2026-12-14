package consolemonitoring

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	identitysdk "github.com/domainry/domainry-identity-sdk"
	monitoringdomain "github.com/domainry/praxis-console/internal/domain/consolemonitoring"
	monitoringbinding "github.com/domainry/praxis-console/internal/runtimebindings/consolemonitoring"
)

func TestObservationEndpointUsesPrincipalScopeAndClosedPayload(t *testing.T) {
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	recorder := monitoringbinding.NewRecorder()
	handler := &ObservationHandler{recorder: recorder, now: func() time.Time { return now }}
	request := observationHTTP.request(t, `{"contract_version":"praxis-console-observation-event-v1","kind":"module_asset_load","outcome":"failed"}`)
	response := httptest.NewRecorder()
	handler.RecordObservation(response, request)
	if response.Code != http.StatusNoContent {
		t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
	}
	facts := recorder.Snapshot("tenant-a", now).Outcome(monitoringdomain.EventModuleAssetLoad)
	if facts.Good != 0 || facts.Bad != 1 || recorder.Snapshot("tenant-b", now).Outcome(monitoringdomain.EventModuleAssetLoad).Total() != 0 {
		t.Fatalf("facts=%+v", facts)
	}
}

func TestObservationEndpointRejectsInjectedDetailsAndCallerScope(t *testing.T) {
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	handler := &ObservationHandler{recorder: monitoringbinding.NewRecorder(), now: func() time.Time { return now }}
	for _, test := range []struct {
		name   string
		body   string
		header string
	}{
		{name: "raw error", body: `{"contract_version":"praxis-console-observation-event-v1","kind":"module_asset_load","outcome":"failed","error":"token=secret"}`},
		{name: "module url", body: `{"contract_version":"praxis-console-observation-event-v1","kind":"module_asset_load","outcome":"failed","url":"https://evil.example/module.js"}`},
		{name: "caller tenant", body: `{"contract_version":"praxis-console-observation-event-v1","kind":"module_asset_load","outcome":"failed"}`, header: "X-Tenant-ID"},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := observationHTTP.request(t, test.body)
			if test.header != "" {
				request.Header.Set(test.header, "tenant-b")
			}
			response := httptest.NewRecorder()
			handler.RecordObservation(response, request)
			if response.Code != http.StatusBadRequest || strings.Contains(response.Body.String(), "token=secret") {
				t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
			}
		})
	}
}

type observationRequestFactory struct{}

var observationHTTP observationRequestFactory

func (observationRequestFactory) request(t *testing.T, body string) *http.Request {
	t.Helper()
	request := httptest.NewRequest(http.MethodPost, "https://console.example/api/console/observations", strings.NewReader(body))
	request.Host = "console.example"
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "https://console.example")
	principal := identitysdk.Principal{
		ContractVersion: identitysdk.PrincipalContextContractVersion, Known: true,
		TenantID: "tenant-a", UserID: "user-a", AuthorizationRevision: "revision-1",
		User: identitysdk.User{UserID: "user-a"},
	}
	return request.WithContext(identitysdk.WithRequestIdentity(request.Context(), identitysdk.RequestIdentity{Principal: principal}))
}
