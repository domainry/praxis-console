package workflow

import (
	"context"
	"errors"
	"path/filepath"
	"sync"
	"testing"

	w "github.com/domainry/praxis-console/internal/domain/workflow"
)

func TestWorkflowLifecycle(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "approval.db")
	db, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	db.Directory = directory{}
	owner := w.Actor{ID: "admin", Admin: true}
	author := w.Actor{ID: "author"}
	first := w.Actor{ID: "a"}
	second := w.Actor{ID: "b"}
	finance := w.Actor{ID: "c", Roles: []string{"finance"}}
	def := w.Definition{Name: "差旅", Metric: "金额", Graph: []byte(`{"key":"test","name":"test","enabled":true,"trigger_contract":{"type":"manual","object_key":""},"graph":{"version":2,"nodes":[{"id":"start","type":"trigger","name":"开始"},{"id":"checkers","type":"approval","name":"checkers","contract":{"approval":{"mode":"all","resolvers":[{"type":"users","user_ids":["a","b"]}]}}},{"id":"check","type":"condition","name":"金额","contract":{"condition":{"type":"field_equals","field":"value","value":501}}},{"id":"finance","type":"approval","name":"finance","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["c"]}]}}},{"id":"cc","type":"cc","name":"抄送","contract":{"cc":{"resolvers":[{"type":"users","user_ids":["copy"]}]}}}],"edges":[{"id":"0","source":"start","target":"checkers","branch":""},{"id":"1","source":"checkers","target":"check","branch":"approved"},{"id":"2","source":"check","target":"finance","branch":"true"},{"id":"3","source":"check","target":"cc","branch":"false"}]}}`)}
	apply := func(a w.Actor, c w.Command) string {
		t.Helper()
		id, e := db.Apply(ctx, "a", a, c)
		if e != nil {
			t.Fatal(e)
		}
		return id
	}
	view := func(a w.Actor) View {
		t.Helper()
		v, e := db.List(ctx, "a", a)
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	pub := w.Command{Action: "publish", Definition: def}
	if _, e := db.Apply(ctx, "a", author, pub); !errors.Is(e, w.Forbidden) {
		t.Fatal(e)
	}
	id := apply(owner, w.Command{Action: "save", Definition: def})
	if len(view(author).Flows) > 0 {
		t.Fatal("unpublished flow visible")
	}
	pub.Revision = 1
	pub.ID = id
	apply(owner, pub)
	start := func(n int64) string {
		return apply(author, w.Command{Action: "start", ID: id, Revision: 2, Title: "差旅", Reason: "出差", Value: &n})
	}
	short := start(500)
	long := start(501)
	withdrawn := start(10)
	denied := start(99)
	apply(author, w.Command{Action: "cancel", ID: withdrawn, Revision: 1})
	apply(first, w.Command{Action: "reject", ID: denied, Revision: 1, Comment: "凭证缺失"})
	if len(view(finance).Items) != 0 || len(view(first).Items) != 3 {
		t.Fatal("wrong visibility")
	}
	if v, e := db.List(ctx, "other", owner); e != nil || len(v.Items)+len(v.Flows) != 0 {
		t.Fatal("tenant leak")
	}
	pub.Revision = 2
	pub.Definition.Graph = []byte(`{"key":"test","name":"test","enabled":true,"trigger_contract":{"type":"manual","object_key":""},"graph":{"version":2,"nodes":[{"id":"start","type":"trigger","name":"开始"},{"id":"a","type":"approval","name":"a","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["a"]}]}}}],"edges":[{"id":"0","source":"start","target":"a","branch":""}]}}`)
	apply(owner, pub)
	apply(owner, w.Command{ID: id, Action: "disable", Revision: 3})
	if len(view(author).Flows) > 0 {
		t.Fatal("disabled flow visible")
	}
	db.Close()
	db, err = Open(path)
	db.Directory = directory{}
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, key := range []string{short, long} {
		cmd := w.Command{Action: "approve", ID: key, Revision: 1}
		for _, a := range []w.Actor{owner, author, finance} {
			if _, e := db.Apply(ctx, "a", a, cmd); !errors.Is(e, w.Forbidden) {
				t.Fatal(e)
			}
		}
		var wg sync.WaitGroup
		for range 2 {
			wg.Go(func() {
				_, e := db.Apply(ctx, "a", first, cmd)
				if e != nil && !errors.Is(e, w.Conflict) {
					t.Error(e)
				}
			})
		}
		wg.Wait()
		cmd.Revision = 2
		if _, e := db.Apply(ctx, "a", first, cmd); !errors.Is(e, w.Forbidden) {
			t.Fatal("duplicate vote")
		}
		apply(second, cmd)
	}
	if n, err := db.Pending(ctx, "a", finance); err != nil || n != 1 {
		t.Fatalf("count=%d err=%v", n, err)
	}
	v := view(finance)
	if len(v.Items) != 1 || v.Items[0].ID != long || v.Items[0].Snapshot.Steps[v.Items[0].Current].NodeID != "finance" || v.Items[0].Version != 1 {
		t.Fatalf("snapshot: %+v", v)
	}
	apply(finance, w.Command{ID: long, Action: "approve", Revision: 3})
	for _, item := range view(owner).Items {
		if item.State != map[string]string{short: "approved", long: "approved", withdrawn: "cancelled", denied: "rejected"}[item.ID] {
			t.Fatal(item)
		}
		if item.ID == short && item.Events[3].Action != "branch" {
			t.Fatal(item)
		}
	}
}

func TestPlaneGraphDraft(t *testing.T) {
	ctx := context.Background()
	db, err := Open(filepath.Join(t.TempDir(), "workflow.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	actor := w.Actor{ID: "owner", Admin: true}
	const graph = `{"key":"review","graph":{"version":2,"nodes":[{"id":"start","type":"trigger"},{"id":"audit","type":"approval","position":{"x":510,"y":241},"contract":{"approval":{"escalation_seconds":3600,"escalation_resolvers":[{"type":"role","role_key":"finance"}]}}}],"edges":[{"source":"start","target":"audit"}]}}`
	def := w.Definition{Name: "费用审批", Graph: []byte(graph), Steps: []w.Step{}}
	_, err = db.Apply(ctx, "a", actor, w.Command{Action: "save", Definition: def})
	if err != nil {
		t.Fatal(err)
	}
	v, err := db.List(ctx, "a", actor)
	if err != nil || len(v.Flows) != 1 || v.Flows[0].Draft == nil || string(v.Flows[0].Draft.Graph) != graph || v.Flows[0].Enabled {
		t.Fatalf("draft mismatch: %+v, %v", v, err)
	}
}
