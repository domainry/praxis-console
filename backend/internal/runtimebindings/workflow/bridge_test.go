package workflow

import (
	"context"
	"encoding/json"
	w "github.com/domainry/praxis-console/internal/domain/workflow"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestBusinessRoute(t *testing.T) {
	ctx := context.Background()
	db, e := Open(":memory:")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	const tenant = "tenant"
	key := strings.Repeat("x", 32)
	src := w.Source{Key: "owner.travel", Name: "差旅", Metric: "金额"}
	b := w.Business{Source: src.Key, ID: "request", Title: "异地培训", Applicant: "applicant", Manager: "manager", Value: 10, Created: 1, Period: "2001-01", RequiresTools: true}
	var attempt atomic.Int32
	var withdrawn atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(out http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var q message
		if r.Header.Get("X-Workflow-MAC") != mac(key, raw) || json.Unmarshal(raw, &q) != nil || q.Tenant != tenant {
			t.Error("signature or tenant")
			out.WriteHeader(403)
			return
		}
		resp := batch{Sources: []w.Source{src}}
		if q.ID == "" {
			if !withdrawn.Load() {
				resp.Items = []w.Business{b}
			}
		} else {
			if q.ID != b.ID || q.Decision != "approved" || q.Reviewer != "a" || q.Note != "ok" || !q.Confirmed || len(q.Tools) != 1 || q.Version != 1 || q.Flow == "" {
				t.Errorf("incorrect final decision %+v", q)
			}
			if attempt.Add(1) == 1 {
				out.WriteHeader(503)
				return
			}
			resp.Applied = true
		}
		body, _ := json.Marshal(resp)
		out.Header().Set("X-Workflow-MAC", mac(key, []byte(q.Nonce), body))
		out.Write(body)
	}))
	defer server.Close()
	conf, _ := json.Marshal([]Connector{{"owner", server.URL, key}})
	t.Setenv("PRAXIS_WORKFLOW_SOURCES", string(conf))
	admin := w.Actor{ID: "admin", Admin: true}
	manager := w.Actor{ID: "manager"}
	finance := w.Actor{ID: "a", Roles: []string{"finance"}}
	if ss, _ := db.Sync(ctx, tenant); len(ss) != 1 || ss[0].Waiting != 1 {
		t.Fatal(ss)
	}
	db.Directory = directory{}
	d := w.Definition{Name: "费用", Source: src.Key, Metric: src.Metric, Graph: []byte(`{"key":"test","name":"test","enabled":true,"trigger_contract":{"type":"record_created","object_key":"owner.travel"},"graph":{"version":2,"nodes":[{"id":"start","type":"trigger","name":"开始"},{"id":"manager","type":"approval","name":"manager","contract":{"approval":{"mode":"any","resolvers":[{"type":"initiator_manager"}],"due_seconds":7200}}},{"id":"finance","type":"approval","name":"finance","contract":{"approval":{"mode":"any","resolvers":[{"type":"role","role_key":"finance"}]}}},{"id":"cc","type":"cc","name":"抄送","contract":{"cc":{"resolvers":[{"type":"users","user_ids":["copy"]}]}}}],"edges":[{"id":"0","source":"start","target":"manager","branch":""},{"id":"1","source":"manager","target":"finance","branch":"approved"},{"id":"2","source":"finance","target":"cc","branch":"approved"}]}}`)}
	pub := w.Command{Action: "publish", Definition: d}
	flow, e := db.Apply(ctx, tenant, admin, pub)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = db.Apply(ctx, tenant, admin, pub); e != w.Conflict {
		t.Fatal("duplicate binding", e)
	}
	if _, e = db.Apply(ctx, tenant, admin, w.Command{Action: "start", ID: flow, Revision: 1}); e != w.Forbidden {
		t.Fatal("manual bypass", e)
	}
	for i := 0; i < 2; i++ {
		db.Sync(ctx, tenant)
	}
	view, e := db.List(ctx, tenant, manager)
	if e != nil || len(view.Items) != 1 || view.Items[0].Due == 0 {
		t.Fatal(view, e)
	}
	id := view.Items[0].ID
	pub.ID = flow
	pub.Revision = 1
	pub.Definition.Graph = []byte(`{"key":"test","name":"test","enabled":true,"trigger_contract":{"type":"record_created","object_key":"owner.travel"},"graph":{"version":2,"nodes":[{"id":"start","type":"trigger","name":"开始"},{"id":"manager","type":"approval","name":"manager","contract":{"approval":{"mode":"any","resolvers":[{"type":"users","user_ids":["manager"]}]}}}],"edges":[{"id":"0","source":"start","target":"manager","branch":""}]}}`)
	if _, e = db.Apply(ctx, tenant, admin, pub); e != nil {
		t.Fatal(e)
	}
	vote := w.Command{Action: "approve", ID: id, Revision: 1, Tools: []string{"read"}}
	if _, e = db.Apply(ctx, tenant, finance, vote); e != w.Forbidden {
		t.Fatal("out of turn")
	}
	if _, e = db.Apply(ctx, tenant, manager, vote); e != w.Invalid {
		t.Fatal("missing period confirmation")
	}
	vote.Confirmed = true
	if _, e = db.Apply(ctx, tenant, manager, vote); e != nil {
		t.Fatal(e)
	}
	if e = db.Deliver(ctx, tenant, id, manager, false); e != nil || attempt.Load() != 0 {
		t.Fatal("premature grant")
	}
	vote.Revision++
	vote.Comment = "ok"
	vote.Tools = []string{"write"}
	if _, e = db.Apply(ctx, tenant, finance, vote); e != w.Invalid {
		t.Fatal("scope expansion")
	}
	vote.Tools = []string{"read"}
	if _, e = db.Apply(ctx, tenant, finance, vote); e != nil {
		t.Fatal(e)
	}
	if e = db.Deliver(ctx, tenant, id, finance, false); e != Unavailable {
		t.Fatal(e)
	}
	if e = db.Deliver(ctx, tenant, id, finance, true); e != w.Forbidden {
		t.Fatal(e)
	}
	if e = db.Deliver(ctx, tenant, id, admin, true); e != nil {
		t.Fatal(e)
	}
	view, e = db.List(ctx, tenant, w.Actor{ID: "copy"})
	if e != nil || len(view.Items) != 1 || !view.Items[0].Copied || view.Items[0].Execution != "succeeded" || attempt.Load() != 2 {
		t.Fatal(view, e)
	}
	b2 := b
	b2.ID = "withdrawn"
	if e = db.bind(ctx, tenant, b2); e != nil {
		t.Fatal(e)
	}
	withdrawn.Store(true)
	db.Sync(ctx, tenant)
	if count, e := db.Pending(ctx, tenant, manager); e != nil || count != 0 {
		t.Fatal("withdrawal", count, e)
	}
}
