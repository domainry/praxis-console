package workflow

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	w "github.com/domainry/praxis-console/internal/domain/workflow"
)

// A connector owns only its own namespace. Neither the destination nor the
// subject of a grant is taken from the browser.
type Connector struct{ Name, URL, Key string }
type message struct {
	Flow                                                     string
	Version                                                  int
	Tenant, Source, ID, Reviewer, Decision, Note, Nonce, Run string
	At, Revision                                             int64
	Tools                                                    []string
	Confirmed                                                bool
}
type batch struct {
	Users       []struct{ ID, Name, Manager string }
	Roles       []struct{ ID, Key string }
	Assignments []struct{ User, Role string }
	Sources     []w.Source
	Items       []w.Business
	Applied     bool
}

func mac(key string, parts ...[]byte) string {
	h := hmac.New(sha256.New, []byte(key))
	for _, p := range parts {
		h.Write(p)
	}
	return hex.EncodeToString(h.Sum(nil))
}
func (c Connector) call(ctx context.Context, q message) (batch, error) {
	var result batch
	if len(c.Key) < 32 || c.Name == "" || strings.Contains(c.Name, ".") {
		return result, w.Invalid
	}
	q.Nonce = newID()
	q.At = time.Now().Unix()
	raw, _ := json.Marshal(q)
	req, e := http.NewRequestWithContext(ctx, "POST", c.URL+"/internal/workflow/v1", bytes.NewReader(raw))
	if e != nil {
		return result, e
	}
	req.Header.Set("X-Workflow-MAC", mac(c.Key, raw))
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 4 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return result, e
	}
	defer res.Body.Close()
	body, e := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	if e != nil || res.StatusCode != 200 || !hmac.Equal([]byte(res.Header.Get("X-Workflow-MAC")), []byte(mac(c.Key, []byte(q.Nonce), body))) {
		return result, Unavailable
	}
	e = json.Unmarshal(body, &result)
	return result, e
}
func Connectors() []Connector {
	var cs []Connector
	if json.Unmarshal([]byte(os.Getenv("PRAXIS_WORKFLOW_SOURCES")), &cs) != nil {
		return nil
	}
	return cs
}
func runID(b w.Business) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(b.Source+"\x00"+b.ID)))
}

// Select the route effective at submission, or the first published route
// after an unbound interval. Never rewrite a running instance.
func (s *Store) bind(ctx context.Context, t string, b w.Business) error {
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	id := runID(b)
	var exists int
	if e = tx.QueryRowContext(ctx, "SELECT count(*) FROM workflow_entries WHERE tenant=? AND kind='run' AND id=?", t, id).Scan(&exists); e != nil || exists != 0 {
		return e
	}
	rows, e := tx.QueryContext(ctx, "SELECT body FROM workflow_changes WHERE tenant=? AND kind='flow' AND action IN ('publish','enable','disable') ORDER BY rowid", t)
	if e != nil {
		return e
	}
	defer rows.Close()
	var f w.Flow
	for rows.Next() {
		var raw []byte
		var v w.Flow
		if e = rows.Scan(&raw); e != nil {
			return e
		}
		if e = json.Unmarshal(raw, &v); e != nil {
			return e
		}
		if f.ID != "" && v.Updated > b.Created {
			break
		}
		if v.ID == f.ID {
			f = w.Flow{}
		}
		if v.Enabled && v.Live != nil && v.Live.Source == b.Source {
			f = v
		}
	}
	if e = rows.Err(); e != nil {
		return e
	}
	rows.Close()
	if f.ID == "" {
		return w.Conflict
	}
	a := w.Actor{ID: b.Applicant, Name: b.ApplicantName, Manager: b.Manager}
	if a.Name == "" {
		a.Name = a.ID
	}
	cmd := w.Command{Action: "submit", Title: b.Title, Reason: b.Reason, Revision: f.Revision, Value: &b.Value}
	r, e := s.start(ctx, t, f, id, a, cmd)
	// A blocked request may use a corrected definition before any vote exists.
	if errors.Is(e, w.SelfApproval) || errors.Is(e, w.MissingManager) {
		var raw []byte
		if tx.QueryRowContext(ctx, `SELECT body FROM workflow_entries WHERE tenant=? AND kind='flow' AND json_extract(CAST(body AS TEXT),'$.Enabled')=1 AND json_extract(CAST(body AS TEXT),'$.Live.Source')=?`, t, b.Source).Scan(&raw) == nil && json.Unmarshal(raw, &f) == nil {
			cmd.Revision = f.Revision
			r, e = s.start(ctx, t, f, id, a, cmd)
		}
	}
	if e != nil {
		return e
	}
	r.Business = &b
	if b.Created > 0 {
		r.Created = b.Created
	}
	_, e = persist(ctx, tx, t, "run", id, 1, r, a, cmd)
	return e
}

func (s *Store) update(ctx context.Context, t string, r w.Run, action string) error {
	tx, e := s.db.BeginTx(ctx, nil)
	if e != nil {
		return e
	}
	defer tx.Rollback()
	r.Revision++
	_, e = persist(ctx, tx, t, "run", r.ID, r.Revision, r, w.Actor{ID: "workflow"}, w.Command{Action: action})
	return e
}
func (s *Store) dispatch(ctx context.Context, t string, r w.Run, c Connector) error {
	var last w.Event
	for i := len(r.Events) - 1; i >= 0; i-- {
		event := r.Events[i]
		if event.Action == "approve" || event.Action == "reject" {
			last = event
			break
		}
	}
	if last.User == "" {
		return w.Invalid
	}
	b := r.Business
	result, e := c.call(ctx, message{Tenant: t, Source: b.Source, ID: b.ID, Reviewer: last.User, Run: r.ID, Flow: r.FlowID, Version: r.Version, Decision: r.State, Note: last.Comment, Tools: r.Tools, Confirmed: r.Confirmed, Revision: b.Revision})
	r.Execution = "failed"
	if e == nil && result.Applied {
		r.Execution = "succeeded"
	}
	if err := s.update(ctx, t, r, r.Execution); err != nil {
		return err
	}
	if r.Execution == "failed" {
		return Unavailable
	}
	return nil
}
func (s *Store) Deliver(ctx context.Context, t, id string, a w.Actor, retry bool) error {
	var raw []byte
	var r w.Run
	if e := s.db.QueryRowContext(ctx, "SELECT body FROM workflow_entries WHERE tenant=? AND kind='run' AND id=?", t, id).Scan(&raw); e != nil || json.Unmarshal(raw, &r) != nil {
		return w.Conflict
	}
	if retry && (!a.Admin || r.Execution != "failed" && r.Execution != "queued") {
		return w.Forbidden
	}
	if r.Business == nil || r.State == "pending" || r.Execution == "succeeded" {
		return nil
	}
	for _, c := range Connectors() {
		if strings.HasPrefix(r.Business.Source, c.Name+".") {
			return s.dispatch(ctx, t, r, c)
		}
	}
	return Unavailable
}

func (s *Store) Sync(ctx context.Context, t string) ([]w.Source, []string) {
	lock := &s.syncLocks[int(sha256.Sum256([]byte(t))[0])%len(s.syncLocks)]
	lock.Lock()
	defer lock.Unlock()
	var sources []w.Source
	var warnings []string
	cs := Connectors()
	if len(cs) == 0 {
		warnings = append(warnings, "尚未连接业务服务")
	}
	type snapshot struct {
		data batch
		err  error
	}
	replies := make([]chan snapshot, len(cs))
	for i, c := range cs {
		replies[i] = make(chan snapshot, 1)
		go func() { data, err := c.call(ctx, message{Tenant: t}); replies[i] <- snapshot{data, err} }()
	}
	for i, c := range cs {
		result := <-replies[i]
		b, e := result.data, result.err
		if e != nil {
			warnings = append(warnings, c.Name+" 业务服务暂不可用")
			continue
		}
		byKey := map[string]*w.Source{}
		for i := range b.Sources {
			src := &b.Sources[i]
			if strings.HasPrefix(src.Key, c.Name+".") {
				byKey[src.Key] = src
			}
		}
		pending := map[string]bool{}
		for _, v := range b.Items {
			src := byKey[v.Source]
			if src == nil || v.ID == "" || v.Applicant == "" {
				continue
			}
			v.Result = src.Result
			pending[runID(v)] = true
			if e = s.bind(ctx, t, v); e != nil {
				src.Waiting++
				src.Issue = "请先发布流程"
				if e != w.Conflict {
					src.Issue = "请检查流程配置"
					if e == w.SelfApproval || e == w.MissingManager {
						src.Issue = e.Error()
					}
				}
			}
		}
		for _, src := range b.Sources {
			if byKey[src.Key] != nil {
				sources = append(sources, src)
			}
		}
		// Only reconcile withdrawals after a complete, authenticated snapshot.
		rows, err := s.db.QueryContext(ctx, `SELECT body FROM workflow_entries WHERE tenant=? AND kind='run' AND json_extract(CAST(body AS TEXT),'$.State')='pending'`, t)
		if err != nil {
			warnings = append(warnings, "撤回状态同步失败")
			continue
		}
		var withdrawn []w.Run
		for rows.Next() {
			var raw []byte
			var r w.Run
			if rows.Scan(&raw) == nil && json.Unmarshal(raw, &r) == nil && r.Business != nil && byKey[r.Business.Source] != nil && !pending[r.ID] {
				withdrawn = append(withdrawn, r)
			}
		}
		rows.Close()
		for _, r := range withdrawn {
			r.State = "cancelled"
			r.Events = append(r.Events, w.Event{Step: r.Current, Name: "业务服务", Action: "cancel", At: time.Now().UnixMilli()})
			if s.update(ctx, t, r, "cancel") != nil {
				warnings = append(warnings, "撤回状态同步失败")
			}
		}
	}
	return sources, warnings
}

// RunWorker discovers tenants with published routes from the persistent store.
// Owner queues remain durable across restarts even when nobody opens the inbox.
func (s *Store) RunWorker(ctx context.Context) {
	tick := time.NewTicker(30 * time.Second)
	defer tick.Stop()
	for {
		s.reconcile(ctx)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
func (s *Store) reconcile(ctx context.Context) {
	rows, e := s.db.QueryContext(ctx, `SELECT DISTINCT tenant FROM workflow_entries WHERE kind='flow'`)
	if e != nil {
		return
	}
	var tenants []string
	for rows.Next() {
		var t string
		if rows.Scan(&t) == nil {
			tenants = append(tenants, t)
		}
	}
	rows.Close()
	for _, t := range tenants {
		if ctx.Err() != nil {
			return
		}
		s.Sync(ctx, t)
		s.deadlines(ctx, t, time.Now())
		// Resume a committed outcome if the process stopped before recording delivery.
		rows, e = s.db.QueryContext(ctx, `SELECT body FROM workflow_entries WHERE tenant=? AND kind='run' AND json_extract(CAST(body AS TEXT),'$.Execution')='queued'`, t)
		if e != nil {
			continue
		}
		var backlog []string
		for rows.Next() {
			var raw []byte
			var r w.Run
			if rows.Scan(&raw) == nil && json.Unmarshal(raw, &r) == nil && len(r.Events) > 0 && r.Events[len(r.Events)-1].At < time.Now().Add(-time.Minute).UnixMilli() {
				backlog = append(backlog, r.ID)
			}
		}
		rows.Close()
		for _, id := range backlog {
			_ = s.Deliver(ctx, t, id, w.Actor{}, false)
		}
	}
}
