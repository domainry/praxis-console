package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/domainry/domainry-foundation/requestcontext"
	sdk "github.com/domainry/domainry-identity-sdk"
	app "github.com/domainry/domainry-runtime/runtime/application/workflow"
	d "github.com/domainry/domainry-runtime/runtime/domain/definition/model"
	principal "github.com/domainry/domainry-runtime/runtime/domain/principal/model"
	m "github.com/domainry/domainry-runtime/runtime/domain/workflow/model"
	policy "github.com/domainry/domainry-runtime/runtime/domain/workflow/policy"
	w "github.com/domainry/praxis-console/internal/domain/workflow"
	"github.com/domainry/praxis-console/internal/observability"
)

// Only the approval surface is exposed. Runtime owns graph validation,
// resolver evaluation, voting, routing, deadlines and dry runs.
func definition(def w.Definition) (d.WorkflowSchema, error) {
	var wf d.WorkflowSchema
	if json.Unmarshal(def.Graph, &wf) != nil || wf.Graph == nil || wf.RunAs != "" || wf.Key == "" || !wf.Enabled || wf.TriggerContract == nil || wf.TriggerContract.ObjectKey != def.Source {
		return wf, w.Invalid
	}
	if (def.Source == "" && wf.TriggerContract.Type != "manual") || (def.Source != "" && wf.TriggerContract.Type != "record_created") {
		return wf, w.Invalid
	}
	g := wf.Graph
	if len(g.Nodes) > 100 || len(g.Edges) > 200 {
		return wf, w.Invalid
	}
	out := map[string][]string{}
	incoming := map[string]bool{}
	for _, e := range g.Edges {
		if e.Branch == "" && e.Label != "" {
			return wf, w.Invalid
		}
		// Runtime fan-out waits for all open branches, but it has no join node.
		if incoming[e.Target] || e.Source != strings.TrimSpace(e.Source) || e.Target != strings.TrimSpace(e.Target) {
			return wf, errors.New("并行分支请分别结束，不能重复汇入同一节点")
		}
		incoming[e.Target] = true
		out[e.Source] = append(out[e.Source], e.Branch)
	}
	approvals := 0
	for _, n := range g.Nodes {
		if n.ID != strings.TrimSpace(n.ID) || n.Name == "" {
			return wf, w.Invalid
		}
		switch n.Type {
		case "trigger":
			for _, b := range out[n.ID] {
				if b != "" && b != "success" {
					return wf, w.Invalid
				}
			}
		case "condition":
			if !slices.Contains(out[n.ID], "true") || !slices.Contains(out[n.ID], "false") {
				return wf, errors.New("条件节点需要连接是、否两个分支")
			}
		case "approval":
			approvals++
			if n.Contract == nil || n.Contract.Approval == nil {
				return wf, w.Invalid
			}
			a := n.Contract.Approval
			if (a.EmptyAssigneePolicy != "" && a.EmptyAssigneePolicy != "fail") || a.Route != nil || a.DueSeconds < 0 || a.DueSeconds > 31536000 || a.EscalationSeconds < 0 || a.EscalationSeconds > 31536000 || a.ReminderActionKey != "" {
				return wf, w.Invalid
			}
			if a.EscalationSeconds > 0 || len(a.EscalationResolvers) > 0 {
				if a.DueSeconds <= 0 || a.EscalationSeconds <= 0 || len(a.EscalationResolvers) != 1 || a.EscalationResolvers[0].Type != "role" || a.EscalationResolvers[0].RoleKey == "" {
					return wf, errors.New("请设置处理时限、升级等待时长和升级角色")
				}
			}
			// The console's implicit rejection endpoint is an explicit terminal in Graph V2.
			if len(out[n.ID]) > 0 {
				if len(out[n.ID]) != 1 || out[n.ID][0] != "approved" {
					return wf, w.Invalid
				}
				id := "rejected_" + n.ID
				g.Nodes = append(g.Nodes, d.WorkflowGraphNode{ID: id, Name: "驳回结束", Type: "condition", Contract: &d.WorkflowNodeContract{Condition: &d.WorkflowConditionContract{Type: "always"}}})
				g.Edges = append(g.Edges, d.WorkflowGraphEdge{ID: id, Source: n.ID, Target: id, Branch: "rejected"})
			}
		case "cc":
			if len(out[n.ID]) > 0 {
				return wf, errors.New("抄送请放在分支末尾")
			}
			if n.Contract == nil || n.Contract.CC == nil {
				return wf, w.Invalid
			}
			n.Contract.CC.NotificationActionKey = "console.cc"
		default:
			return wf, errors.New("此审批入口仅支持触发、条件、审批和抄送节点")
		}
	}
	if approvals == 0 {
		return wf, errors.New("请添加审批节点")
	}
	return wf, policy.WorkflowValidateGraph(g)
}
func actor(t, id string) principal.Principal {
	return principal.Principal{Principal: sdk.Principal{Known: true, TenantID: t, UserID: id}}
}
func variables(id, title, reason, source, user string, value int64) map[string]any {
	return map[string]any{"record_id": id, "title": title, "reason": reason, "object_key": source, "employee_user": user, "initiating_user_id": user, "value": float64(value)}
}
func (s *Store) dependencies(ps *processStore) app.WorkflowDependencies {
	directory := s.Directory
	if directory == nil {
		directory = &approverDirectory{}
	}
	return app.WorkflowDependencies{Processes: ps, Identity: directory, ApprovalDeadlineTimers: ps, Workers: deadlineEvents{state: ps},
		InvokeAction: func(ctx context.Context, i app.WorkflowBusinessActionInvocation) (app.WorkflowBusinessActionInvocationResult, error) {
			// Runtime writes cc_notified with the resolved recipients. The console
			// inbox is materialized from that event in the same revision below.
			if i.ActionKey != "console.cc" {
				return app.WorkflowBusinessActionInvocationResult{}, w.Forbidden
			}
			return app.WorkflowBusinessActionInvocationResult{Status: "success", InvocationID: i.IdempotencyKey}, nil
		},
	}
}
func (s *Store) Simulate(ctx context.Context, t string, a w.Actor, c w.Command) ([]m.WorkflowSimulationNode, error) {
	if !a.Admin {
		return nil, w.Forbidden
	}
	wf, err := definition(c.Definition)
	if err != nil {
		return nil, err
	}
	var v int64
	if c.Value != nil {
		v = *c.Value
	}
	return app.NewWorkflowProcessEngine(s.dependencies(&processStore{})).Simulate(requestcontext.WithTenantID(ctx, t), wf, variables("", c.Title, c.Reason, c.Definition.Source, a.ID, v), actor(t, a.ID))
}
func (s *Store) start(ctx context.Context, t string, f w.Flow, id string, a w.Actor, c w.Command) (*w.Run, error) {
	r, err := f.Start(id, a, c)
	if err != nil {
		return nil, err
	}
	wf, err := definition(*f.Live)
	if err != nil {
		return nil, err
	}
	wf.PublishedVersion = f.Version
	wf.DefinitionVersionID = fmt.Sprintf("%s:%d", f.ID, f.Version)
	ps := &processStore{}
	_, err = app.NewWorkflowProcessEngine(s.dependencies(ps)).Start(requestcontext.WithTenantID(ctx, t), wf, variables(id, r.Title, r.Reason, r.Snapshot.Source, a.ID, r.Value), actor(t, a.ID))
	if err != nil {
		errCode := err.Error()
		if strings.Contains(ps.Process.ErrorCode, "assignee_not_found") {
			errCode = "assignee_not_found"
		}
		observability.LogBizEvent(ctx, nil, slog.LevelError, "praxis-console", "console.workflow.start_failed", map[string]any{
			"tenant_id":   t,
			"user_id":     a.ID,
			"flow_id":     f.ID,
			"run_id":      id,
			"stage":       "engine_start",
			"error_code":  errCode,
		})
		if strings.Contains(ps.Process.ErrorCode, "assignee_not_found") {
			return nil, w.MissingManager
		}
		return nil, err
	}
	if ps.Process.Status != "waiting" {
		observability.LogBizEvent(ctx, nil, slog.LevelWarn, "praxis-console", "console.workflow.start_rejected", map[string]any{
			"tenant_id":      t,
			"user_id":        a.ID,
			"flow_id":        f.ID,
			"run_id":         id,
			"process_status": ps.Process.Status,
		})
		return nil, errors.New("申请必须进入人工审批节点")
	}
	observability.LogBizEvent(ctx, nil, slog.LevelInfo, "praxis-console", "console.workflow.started", map[string]any{
		"tenant_id": t,
		"user_id":   a.ID,
		"flow_id":   f.ID,
		"run_id":    id,
		"version":   f.Version,
	})
	return r, ps.project(r, 0)
}
func (s *Store) decide(ctx context.Context, t string, r *w.Run, a w.Actor, c w.Command) error {
	if r.Revision != c.Revision || r.State != "pending" {
		return w.Conflict
	}
	if len([]rune(c.Comment)) > 1000 {
		return w.Invalid
	}
	if c.Action == "cancel" {
		if r.Business != nil || a.ID != r.Applicant {
			return w.Forbidden
		}
		r.State = "cancelled"
		r.OpenTasks = nil
		r.Record(a, c)
		return nil
	}
	if !r.CanReview(a) {
		return w.Forbidden
	}
	if c.Action == "reject" && strings.TrimSpace(c.Comment) == "" {
		return w.Invalid
	}
	if c.TaskID == "" {
		count := 0
		for _, task := range r.OpenTasks {
			if task.User == a.ID {
				count++
			}
		}
		if count != 1 {
			return w.Invalid
		}
	}
	var ps processStore
	if json.Unmarshal(r.Runtime, &ps) != nil || ps.Process.TenantID != t {
		return w.Invalid
	}
	for _, task := range r.OpenTasks {
		if task.User != a.ID || c.TaskID != "" && task.ID != c.TaskID {
			continue
		}
		r.Current = task.Step
		decision := "approved"
		if c.Action == "reject" {
			decision = "rejected"
		}
		offset := len(ps.Events)
		_, err := app.NewWorkflowProcessEngine(s.dependencies(&ps)).DecideTask(requestcontext.WithTenantID(ctx, t), task.ID, m.WorkflowTaskDecisionRequest{Decision: decision, Comment: c.Comment}, actor(t, a.ID))
		if err != nil {
			observability.LogBizEvent(ctx, nil, slog.LevelError, "praxis-console", "console.workflow.decide_failed", map[string]any{
				"tenant_id":  t,
				"user_id":    a.ID,
				"run_id":     r.ID,
				"task_id":    task.ID,
				"decision":   decision,
				"error_code": err.Error(),
			})
			return err
		}
		r.Record(a, c)
		projErr := ps.project(r, offset)
		if projErr == nil {
			observability.LogBizEvent(ctx, nil, slog.LevelInfo, "praxis-console", "console.workflow.decided", map[string]any{
				"tenant_id": t,
				"user_id":   a.ID,
				"run_id":    r.ID,
				"task_id":   task.ID,
				"decision":  decision,
				"state":     r.State,
			})
		}
		return projErr
	}
	return w.Forbidden
}
func millis(v string) int64 {
	at, err := time.Parse(time.RFC3339Nano, v)
	if err != nil {
		return 0
	}
	return at.UnixMilli()
}
func (ps *processStore) project(r *w.Run, offset int) error {
	r.OpenTasks = nil
	switch ps.Process.Status {
	case "waiting":
		r.State = "pending"
	case "completed":
		r.State = "approved"
	case "rejected":
		r.State = "rejected"
	default:
		return w.Invalid
	}
	index := map[string]int{}
	for i, n := range r.Snapshot.Steps {
		index[n.NodeID] = i
	}
	for _, n := range ps.Nodes {
		if n.NodeType == "trigger" {
			continue
		}
		if _, ok := index[n.NodeID]; ok {
			continue
		}
		node, _ := policy.WorkflowGraphNode(ps.Process.DefinitionSnapshot.Graph, n.NodeID)
		st := w.Step{NodeID: n.NodeID, Name: node.Name, Kind: n.NodeType, Members: []w.Target{}}
		if n.NodeType == "approval" {
			st.Mode = node.Contract.Approval.Mode
		}
		index[n.NodeID] = len(r.Snapshot.Steps)
		r.Snapshot.Steps = append(r.Snapshot.Steps, st)
	}
	for i := range r.Snapshot.Steps {
		if r.Snapshot.Steps[i].Kind == "approval" {
			r.Snapshot.Steps[i].Members = []w.Target{}
		}
	}
	for _, x := range ps.Tasks {
		i := index[x.NodeID]
		st := &r.Snapshot.Steps[i]
		name := x.AssigneeName
		if name == "" {
			name = x.AssigneeUserID
		}
		st.Members = append(st.Members, w.Target{ID: x.AssigneeUserID, Name: name})
		if x.Status == "rejected" {
			r.State = "rejected"
		}
		if x.Status == "open" && x.AssigneeUserID != r.Applicant {
			r.OpenTasks = append(r.OpenTasks, w.Task{ID: x.TaskID, User: x.AssigneeUserID, Step: i, Due: millis(x.DueAt)})
		}
		if (x.Status == "open" || x.Status == "pending") && x.AssigneeUserID == r.Applicant && st.Mode != "any" {
			return w.SelfApproval
		}
	}
	if r.State == "pending" {
		for _, id := range ps.Process.CurrentNodeIDs {
			if !slices.ContainsFunc(r.OpenTasks, func(x w.Task) bool { return x.Step == index[id] }) {
				return w.SelfApproval
			}
		}
		if len(r.OpenTasks) == 0 {
			return w.Invalid
		}
		r.Current = r.OpenTasks[0].Step
	} else {
		r.OpenTasks = nil
	}
	for _, ev := range ps.Events[offset:] {
		i, ok := index[ev.NodeID]
		if !ok {
			continue
		}
		st := &r.Snapshot.Steps[i]
		event := w.Event{Step: i, Name: "Runtime", At: millis(ev.CreatedAt)}
		switch ev.Event {
		case "task_escalated":
			event.Action = "escalate"
			event.Comment = fmt.Sprint(ev.Metadata["previous_assignee_user_id"], " → ", ev.Metadata["assignee_user_id"])
		case "cc_notified":
			event.Action = "cc"
			b, _ := json.Marshal(ev.Metadata["recipients"])
			var ids []string
			_ = json.Unmarshal(b, &ids)
			for _, id := range ids {
				st.Members = append(st.Members, w.Target{ID: id, Name: id})
			}
		case "node_completed":
			if st.Kind != "condition" {
				continue
			}
			event.Action = "branch"
			for _, n := range ps.Nodes {
				if n.NodeID == ev.NodeID {
					event.Comment = fmt.Sprint(n.Output["matched"])
				}
			}
		default:
			continue
		}
		r.Events = append(r.Events, event)
	}
	var err error
	r.Runtime, err = json.Marshal(ps)
	return err
}
func (s *Store) deadlines(ctx context.Context, t string, now time.Time) {
	rows, err := s.db.QueryContext(ctx, `SELECT body FROM workflow_entries WHERE tenant=? AND kind='run' AND json_extract(CAST(body AS TEXT),'$.State')='pending' AND json_array_length(CAST(body AS TEXT),'$.Runtime.Timers')>0`, t)
	if err != nil {
		log.Printf("workflow timers: %v", err)
		return
	}
	var runs []w.Run
	for rows.Next() {
		var b []byte
		var r w.Run
		if rows.Scan(&b) == nil && json.Unmarshal(b, &r) == nil {
			runs = append(runs, r)
		}
	}
	rows.Close()
	ctx = requestcontext.WithTenantID(ctx, t)
	for _, r := range runs {
		var ps processStore
		if json.Unmarshal(r.Runtime, &ps) != nil || ps.Process.TenantID != t {
			continue
		}
		service := app.NewWorkflowApplicationService(s.dependencies(&ps))
		offset := len(ps.Events)
		var keep []app.WorkflowApprovalDeadlineTimerRequest
		for _, q := range ps.Timers {
			task, ok, _ := ps.GetTask(ctx, t, q.TaskID)
			if !ok || task.Status != "open" && task.Status != "pending" {
				continue
			}
			if q.DueAt.After(now) || task.Status == "pending" {
				keep = append(keep, q)
				continue
			}
			if err = service.ProcessApprovalDeadlineTimer(ctx, t, q.TaskID, q.Phase, actor(t, "workflow")); err != nil {
				log.Printf("workflow timer %s: %v", q.TaskID, err)
				keep = append(keep, q)
			}
		}
		if len(keep) == len(ps.Timers) {
			continue
		}
		ps.Timers = keep
		if err = ps.project(&r, offset); err == nil {
			err = s.update(ctx, t, r, "deadline")
		}
		if err != nil && !errors.Is(err, w.Conflict) {
			log.Printf("workflow deadline: %v", err)
		}
	}
}
