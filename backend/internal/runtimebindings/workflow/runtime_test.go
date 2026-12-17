package workflow

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	sdk "github.com/domainry/domainry-identity-sdk"
	w "github.com/domainry/praxis-console/internal/domain/workflow"
)

type directory struct{ sdk.Projection }

func (directory) FindUser(ctx context.Context, q sdk.UserLookup) (sdk.User, bool, error) {
	return sdk.User{UserID: string(q.UserID), ManagerUserID: "manager", Status: sdk.UserStatusActive}, true, nil
}
func (directory) ListUsers(context.Context, sdk.ProjectionQuery) ([]sdk.User, error) {
	return []sdk.User{{UserID: "a", Status: sdk.UserStatusActive}}, nil
}
func (directory) ListRoles(context.Context, sdk.ProjectionQuery) ([]sdk.Role, error) {
	return []sdk.Role{{Key: "finance", RoleID: "r"}}, nil
}
func (directory) ListUserRoleAssignments(context.Context, sdk.UserRoleAssignmentQuery) ([]sdk.UserRoleAssignment, error) {
	return []sdk.UserRoleAssignment{{UserID: "a", RoleID: "r"}}, nil
}

func TestRuntimeParallelEscalationAndSimulation(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "runs.sqlite")
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	db.Directory = directory{}
	admin := w.Actor{ID: "admin", Admin: true}
	author := w.Actor{ID: "author"}
	apply := func(a w.Actor, c w.Command) string {
		t.Helper()
		id, e := db.Apply(ctx, "org", a, c)
		if e != nil {
			t.Fatal(e)
		}
		return id
	}
	def := w.Definition{Name: "并行", Metric: "金额", Graph: []byte(`{"key":"parallel","enabled":true,"trigger_contract":{"type":"manual"},"graph":{"version":2,"nodes":[
 {"id":"start","type":"trigger","name":"提交"},
 {"id":"check","type":"condition","name":"金额","contract":{"condition":{"type":"field_equals","field":"value","value":10}}},
 {"id":"one","type":"approval","name":"部门","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["b"]}],"due_seconds":60,"escalation_seconds":60,"escalation_resolvers":[{"type":"role","role_key":"finance"}]}}},
 {"id":"two","type":"approval","name":"复核","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["c"]}]}}},
 {"id":"three","type":"approval","name":"其他","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["d"]}]}}}],
 "edges":[{"source":"start","target":"check"},{"source":"start","target":"two"},{"source":"check","target":"one","branch":"true"},{"source":"check","target":"three","branch":"false"}]}}`)}
	val := int64(10)
	for _, target := range []string{"one", "three"} {
		result, e := db.Simulate(ctx, "org", admin, w.Command{Definition: def, Value: &val})
		if e != nil || len(result) != 4 || result[3].NodeID != target {
			t.Fatal(result, e)
		}
		val++
	}
	v, _ := db.List(ctx, "org", admin)
	if len(v.Items)+len(v.Flows) != 0 {
		t.Fatal("simulation persisted")
	}
	val = 10
	flow := apply(admin, w.Command{Action: "publish", Definition: def})
	id := apply(author, w.Command{Action: "start", ID: flow, Revision: 1, Title: "申请", Reason: "测试", Value: &val})
	count := func(user string, want int) {
		t.Helper()
		n, e := db.Pending(ctx, "org", w.Actor{ID: user})
		if e != nil || n != want {
			t.Fatalf("%s: %d %v", user, n, e)
		}
	}
	count("b", 1)
	count("c", 1)
	count("d", 0)
	db.Close()
	db, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.Directory = directory{}
	db.deadlines(ctx, "org", time.Now())
	count("b", 1)
	db.deadlines(ctx, "org", time.Now().Add(3*time.Minute))
	db.deadlines(ctx, "org", time.Now().Add(time.Hour))
	count("b", 0)
	count("a", 1)
	count("c", 1)
	apply(w.Actor{ID: "c"}, w.Command{Action: "approve", ID: id, Revision: 2})
	count("a", 1)
	apply(w.Actor{ID: "a"}, w.Command{Action: "approve", ID: id, Revision: 3})
	v, _ = db.List(ctx, "org", admin)
	if v.Items[0].State != "approved" || v.Items[0].Revision != 4 {
		t.Fatal(v.Items[0].State)
	}
}

func TestOneApproverParallelTaskSelection(t *testing.T) {
	ctx := context.Background()
	db, e := Open(":memory:")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	db.Directory = directory{}
	graph := []byte(`{"key":"parallel","enabled":true,"trigger_contract":{"type":"manual"},"graph":{"version":2,"nodes":[
 {"id":"start","type":"trigger","name":"提交"},
 {"id":"a","type":"approval","name":"复核","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["bob"]}]}}},
 {"id":"b","type":"approval","name":"审批","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["bob"]}]}}}],
 "edges":[{"source":"start","target":"a"},{"source":"start","target":"b"}]}}`)
	admin, author, bob := w.Actor{ID: "admin", Admin: true}, w.Actor{ID: "alice"}, w.Actor{ID: "bob"}
	flow, e := db.Apply(ctx, "tenant", admin, w.Command{Action: "publish", Definition: w.Definition{Name: "测试", Graph: graph}})
	if e != nil {
		t.Fatal(e)
	}
	id, e := db.Apply(ctx, "tenant", author, w.Command{Action: "start", Revision: 1, ID: flow, Title: "测试", Reason: "验证"})
	if e != nil {
		t.Fatal(e)
	}
	view, e := db.List(ctx, "tenant", bob)
	if e != nil || len(view.Items) != 1 || len(view.Items[0].OpenTasks) != 2 {
		t.Fatal(e)
	}
	tasks := view.Items[0].OpenTasks
	if _, e = db.Apply(ctx, "tenant", bob, w.Command{Action: "approve", ID: id, Revision: 1}); e != w.Invalid {
		t.Fatal("ambiguous task", e)
	}
	c := w.Command{Action: "approve", ID: id, TaskID: tasks[1].ID, Revision: 1}
	if _, e = db.Apply(ctx, "tenant", bob, c); e != nil {
		t.Fatal(e)
	}
	view, _ = db.List(ctx, "tenant", bob)
	if len(view.Items[0].OpenTasks) != 1 || view.Items[0].OpenTasks[0].ID != tasks[0].ID || !view.Items[0].CanReview || !view.Items[0].Reviewed {
		t.Fatal("wrong task")
	}
	c.Revision = 2
	if _, e = db.Apply(ctx, "tenant", bob, c); e != w.Forbidden {
		t.Fatal(e)
	}
	c.Action = "reject"
	c.Comment = "驳回"
	c.TaskID = tasks[0].ID
	if _, e = db.Apply(ctx, "tenant", bob, c); e != nil {
		t.Fatal(e)
	}
	view, _ = db.List(ctx, "tenant", bob)
	if view.Items[0].State != "rejected" || view.Items[0].CanReview {
		t.Fatal(view.Items[0].State)
	}
}
