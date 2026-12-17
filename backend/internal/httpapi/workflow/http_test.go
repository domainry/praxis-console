package workflow

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"testing"

	sdk "github.com/domainry/domainry-identity-sdk"
	w "github.com/domainry/praxis-console/internal/domain/workflow"
	store "github.com/domainry/praxis-console/internal/runtimebindings/workflow"
)

type testDirectory struct{ sdk.Projection }

func (testDirectory) FindUser(ctx context.Context, q sdk.UserLookup) (sdk.User, bool, error) {
	return sdk.User{UserID: string(q.UserID), Status: sdk.UserStatusActive}, true, nil
}
func TestAuthenticatedFlow(t *testing.T) {
	t.Setenv("PRAXIS_WORKFLOW_DB", filepath.Join(t.TempDir(), "workflow.sqlite"))
	handler := New(testDirectory{})
	call := func(user, role string, c *w.Command, status int) []byte {
		t.Helper()
		method := "GET"
		if c != nil {
			method = "POST"
		}
		b, _ := json.Marshal(c)
		req := httptest.NewRequest(method, "/api/console/workflows", bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", "Bearer test")
		principal := sdk.Principal{Known: true, TenantID: "one", UserID: user, Roles: []sdk.Role{{Key: role}}}
		req = req.WithContext(sdk.WithRequestIdentity(req.Context(), sdk.RequestIdentity{Principal: principal}))
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != status {
			t.Fatalf("%s %d %s", user, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	id := func(b []byte) string {
		t.Helper()
		var v struct{ ID string }
		if err := json.Unmarshal(b, &v); err != nil || v.ID == "" {
			t.Fatal(string(b))
		}
		return v.ID
	}
	admin := "praxis_tenant_administrator"
	publish := w.Command{Action: "publish", Definition: w.Definition{Name: "合同用印", Graph: []byte(`{"key":"test","name":"test","enabled":true,"trigger_contract":{"type":"manual","object_key":""},"graph":{"version":2,"nodes":[{"id":"start","type":"trigger","name":"开始"},{"id":"bob","type":"approval","name":"bob","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["bob"]}]}}},{"id":"legal","type":"approval","name":"legal","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["c"]}]}}}],"edges":[{"id":"0","source":"start","target":"bob","branch":""},{"id":"1","source":"bob","target":"legal","branch":"approved"}]}}`)}}
	call("bob", "legal", &publish, 403)
	flow := id(call("admin", admin, &publish, 200))
	start := w.Command{ID: flow, Revision: 1, Action: "start", Title: "采购合同", Reason: "交付盖章"}
	call("bob", "legal", &start, 412)
	run := id(call("ann", "legal", &start, 200))
	approve := w.Command{ID: run, Revision: 1, Action: "approve", Comment: "同意"}
	call("c", "legal", &approve, 403)
	call("bob", "dept", &approve, 200)
	approve.Revision++
	call("ann", "legal", &approve, 403)
	call("c", "legal", &approve, 200)
	call("bob", "dept", &approve, 409)
	for _, actor := range []string{"ann", "bob", "c", "other"} {
		var view store.View
		if err := json.Unmarshal(call(actor, "dept", nil, 200), &view); err != nil {
			t.Fatal(err)
		}
		if actor == "other" {
			if len(view.Items) != 0 {
				t.Fatal("unauthorized read")
			}
			continue
		}
		if len(view.Items) != 1 || view.Items[0].State != "approved" || len(view.Items[0].Events) != 3 {
			t.Fatal(view)
		}
	}
}
