package consolemonitoring

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	identitysdk "github.com/domainry/domainry-identity-sdk"
	"github.com/domainry/domainry-monitoring-sdk/contract"
	monitoringdomain "github.com/domainry/praxis-console/internal/domain/consolemonitoring"
	monitoringapplication "github.com/domainry/praxis-console/internal/runtimebindings/consolemonitoring"
)

func TestSnapshotUsesVerifiedPrincipalTenantAndDoesNotLeakOtherTenant(t *testing.T) {
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	recorder := monitoringapplication.NewRecorder()
	if err := recorder.Record("tenant-a", "browser-a", monitoringdomain.Event{Kind: monitoringdomain.EventModuleCatalog, Outcome: monitoringdomain.OutcomeSucceeded, ObservedAt: now}); err != nil {
		t.Fatal(err)
	}
	if err := recorder.Record("tenant-b-secret", "browser-b-secret", monitoringdomain.Event{Kind: monitoringdomain.EventModuleCatalog, Outcome: monitoringdomain.OutcomeFailed, ObservedAt: now}); err != nil {
		t.Fatal(err)
	}
	adapter, err := NewAdapter(recorder)
	if err != nil {
		t.Fatal(err)
	}
	adapter.now = func() time.Time { return now }
	request := signedRequest(t, SnapshotPath, "tenant-a", monitoringSnapshotPermission, now.Add(5*time.Minute))
	response := httptest.NewRecorder()
	adapter.ServeHTTP(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
	}
	var snapshot contract.ObservationEnvelope
	if err := json.Unmarshal(response.Body.Bytes(), &snapshot); err != nil {
		t.Fatal(err)
	}
	if err := snapshot.Validate(); err != nil {
		t.Fatal(err)
	}
	input := snapshot.Owners[0].SLOInputs[2]
	if input.Good == nil || *input.Good != 1 || input.Bad == nil || *input.Bad != 0 || strings.Contains(response.Body.String(), "tenant-b-secret") {
		t.Fatalf("snapshot=%s", response.Body.String())
	}
}

func TestMetricsPublishesInstallationAggregateWithoutTenantLabels(t *testing.T) {
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	recorder := monitoringapplication.NewRecorder()
	for _, observation := range []struct {
		tenant  string
		outcome monitoringdomain.Outcome
	}{
		{tenant: "tenant-a-private", outcome: monitoringdomain.OutcomeSucceeded},
		{tenant: "tenant-b-private", outcome: monitoringdomain.OutcomeFailed},
	} {
		if err := recorder.Record(observation.tenant, "browser-private", monitoringdomain.Event{Kind: monitoringdomain.EventModuleCatalog, Outcome: observation.outcome, ObservedAt: now}); err != nil {
			t.Fatal(err)
		}
	}
	adapter, err := NewAdapter(recorder)
	if err != nil {
		t.Fatal(err)
	}
	adapter.now = func() time.Time { return now }
	request := signedMetricsRequest(t, MetricsPath, "operations-tenant", monitoringMetricsPermission, now.Add(5*time.Minute))
	request.Header.Set("Accept", "application/openmetrics-text")
	response := httptest.NewRecorder()
	adapter.ServeHTTP(response, request)
	if response.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
	}
	body := response.Body.String()
	for _, expected := range []string{
		`domainry_owner_slo_total{owner="console",key="module_catalog"} 2`,
		`domainry_owner_slo_good{owner="console",key="module_catalog"} 1`,
		`domainry_owner_slo_bad{owner="console",key="module_catalog"} 1`,
	} {
		if !strings.Contains(body, expected) {
			t.Fatalf("missing %q in metrics: %s", expected, body)
		}
	}
	for _, forbidden := range []string{"tenant-a-private", "tenant-b-private", "operations-tenant", "browser-private", "tenant_id", "user_id"} {
		if strings.Contains(body, forbidden) {
			t.Fatalf("metrics leaked %q: %s", forbidden, body)
		}
	}
}

func TestMonitoringRejectsWrongCallerLongTokenAndBrowserContext(t *testing.T) {
	now := time.Date(2026, 12, 11, 8, 0, 0, 0, time.UTC)
	adapter, err := NewAdapter(monitoringapplication.NewRecorder())
	if err != nil {
		t.Fatal(err)
	}
	adapter.now = func() time.Time { return now }
	for _, test := range []struct {
		name    string
		request *http.Request
		status  int
	}{
		{name: "wrong caller", request: signedRequestFor(t, SnapshotPath, "tenant-a", "service:other", monitoringSnapshotPermission, now.Add(5*time.Minute)), status: http.StatusForbidden},
		{name: "scraper cannot read snapshot", request: signedRequestFor(t, SnapshotPath, "tenant-a", monitoringMetricsCaller, monitoringSnapshotPermission, now.Add(5*time.Minute)), status: http.StatusForbidden},
		{name: "collector cannot scrape metrics", request: signedRequestFor(t, MetricsPath, "tenant-a", monitoringSnapshotCaller, monitoringMetricsPermission, now.Add(5*time.Minute)), status: http.StatusForbidden},
		{name: "long token", request: signedRequest(t, SnapshotPath, "tenant-a", monitoringSnapshotPermission, now.Add(10*time.Minute)), status: http.StatusForbidden},
		{name: "browser origin", request: withHeader(signedRequest(t, SnapshotPath, "tenant-a", monitoringSnapshotPermission, now.Add(5*time.Minute)), "Origin", "https://console.example"), status: http.StatusBadRequest},
		{name: "caller tenant", request: withHeader(signedRequest(t, SnapshotPath, "tenant-a", monitoringSnapshotPermission, now.Add(5*time.Minute)), "X-Tenant-ID", "tenant-b"), status: http.StatusBadRequest},
	} {
		t.Run(test.name, func(t *testing.T) {
			response := httptest.NewRecorder()
			adapter.ServeHTTP(response, test.request)
			if response.Code != test.status {
				t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
			}
		})
	}
}

func signedRequest(t *testing.T, path, tenantID, permission string, expiresAt time.Time) *http.Request {
	t.Helper()
	return signedRequestFor(t, path, tenantID, monitoringSnapshotCaller, permission, expiresAt)
}

func signedMetricsRequest(t *testing.T, path, tenantID, permission string, expiresAt time.Time) *http.Request {
	t.Helper()
	return signedRequestFor(t, path, tenantID, monitoringMetricsCaller, permission, expiresAt)
}

func signedRequestFor(t *testing.T, path, tenantID, caller, permission string, expiresAt time.Time) *http.Request {
	t.Helper()
	separator := strings.LastIndexByte(permission, '.')
	resource, action := identitysdk.ResourceType(permission[:separator]), identitysdk.Action(permission[separator+1:])
	bundle := identitysdk.AccessBundle{
		ContractVersion: identitysdk.CurrentPolicyBundleVersion, AuthorizationRevision: "revision-1", ExpiresAt: expiresAt,
		Subject:        identitysdk.Subject{TenantID: identitysdk.TenantID(tenantID), SubjectID: identitysdk.SubjectID(caller)},
		FunctionGrants: []identitysdk.FunctionGrant{{Resource: resource, Action: action, Effect: identitysdk.EffectAllow}},
		DataPolicies:   []identitysdk.DataPolicy{{Key: "signed:" + permission, Resource: resource, Action: action, Effect: identitysdk.EffectAllow, DataScopes: []identitysdk.DataScope{identitysdk.DataScopeAll}}},
		FieldPolicies:  []identitysdk.FieldPolicy{{Resource: resource, Field: "*", Read: true, Write: true, Export: true}},
	}
	principal := identitysdk.Principal{
		ContractVersion: identitysdk.PrincipalContextContractVersion, Known: true, TenantID: tenantID, UserID: caller,
		AuthorizationRevision: "revision-1", Permissions: []string{permission}, AccessBundle: &bundle,
	}
	request := httptest.NewRequest(http.MethodGet, path, nil)
	request.Header.Set("Accept", "application/json")
	return request.WithContext(identitysdk.WithRequestIdentity(request.Context(), identitysdk.RequestIdentity{Principal: principal}))
}

func withHeader(request *http.Request, name, value string) *http.Request {
	request.Header.Set(name, value)
	return request
}
