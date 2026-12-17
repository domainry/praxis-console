package workflow

import (
	"context"
	"slices"

	app "github.com/domainry/domainry-runtime/runtime/application/workflow"
	contract "github.com/domainry/domainry-runtime/runtime/domain/workflow/contract"
	m "github.com/domainry/domainry-runtime/runtime/domain/workflow/model"
	w "github.com/domainry/praxis-console/internal/domain/workflow"
)

// One Runtime process per tenant-scoped console run. All mutations are private
// to a single SQLite transaction until the run revision is committed.
type processStore struct {
	Process m.WorkflowProcessInstance
	Nodes   []m.WorkflowNodeInstance
	Tasks   []m.WorkflowTask
	Events  []m.WorkflowProcessEvent
	Timers  []app.WorkflowApprovalDeadlineTimerRequest
}

var _ contract.WorkflowProcessStore = (*processStore)(nil)

func (s *processStore) InsertProcess(ctx context.Context, t string, p m.WorkflowProcessInstance) error {
	s.Process = p
	return nil
}
func (s *processStore) UpdateProcess(ctx context.Context, t string, p m.WorkflowProcessInstance) error {
	s.Process = p
	return nil
}
func (s *processStore) GetProcess(ctx context.Context, t, id string) (m.WorkflowProcessInstance, bool, error) {
	return s.Process, s.Process.TenantID == t && s.Process.ProcessID == id, nil
}
func (s *processStore) ListProcesses(context.Context, string, m.WorkflowProcessFilter) ([]m.WorkflowProcessInstance, error) {
	return nil, w.Invalid
}
func (s *processStore) InsertNode(ctx context.Context, t string, n m.WorkflowNodeInstance) error {
	s.Nodes = append(s.Nodes, n)
	return nil
}
func (s *processStore) UpdateNode(ctx context.Context, t string, n m.WorkflowNodeInstance) error {
	for i, x := range s.Nodes {
		if x.NodeInstanceID == n.NodeInstanceID {
			s.Nodes[i] = n
			return nil
		}
	}
	return w.Conflict
}
func (s *processStore) ListNodes(ctx context.Context, t, id string) ([]m.WorkflowNodeInstance, error) {
	return slices.Clone(s.Nodes), nil
}
func (s *processStore) InsertTask(ctx context.Context, t string, x m.WorkflowTask) error {
	x.TenantID = t
	s.Tasks = append(s.Tasks, x)
	return nil
}
func (s *processStore) UpdateTask(ctx context.Context, t string, x m.WorkflowTask) error {
	for i, k := range s.Tasks {
		if k.TaskID == x.TaskID {
			s.Tasks[i] = x
			return nil
		}
	}
	return w.Conflict
}
func (s *processStore) GetTask(ctx context.Context, t, id string) (m.WorkflowTask, bool, error) {
	for _, x := range s.Tasks {
		if x.TaskID == id && x.TenantID == t {
			return x, true, nil
		}
	}
	return m.WorkflowTask{}, false, nil
}
func (s *processStore) ListTasks(ctx context.Context, t, p, user, status string, limit int) ([]m.WorkflowTask, error) {
	var out []m.WorkflowTask
	for _, x := range s.Tasks {
		if x.TenantID == t && (p == "" || p == x.ProcessID) && (user == "" || user == x.AssigneeUserID) && (status == "" || status == x.Status) {
			out = append(out, x)
			if len(out) == limit {
				break
			}
		}
	}
	return out, nil
}
func (s *processStore) DecideTask(ctx context.Context, t, id, user, decision, comment, now string) (m.WorkflowTask, bool, error) {
	x, ok, _ := s.GetTask(ctx, t, id)
	if !ok || x.Status != "open" || x.AssigneeUserID != user {
		return m.WorkflowTask{}, false, nil
	}
	x.Status, x.Decision, x.Comment, x.CompletedBy, x.CompletedAt, x.UpdatedAt = decision, decision, comment, user, now, now
	return x, true, s.UpdateTask(ctx, t, x)
}
func (s *processStore) InsertEvent(ctx context.Context, t string, e m.WorkflowProcessEvent) error {
	s.Events = append(s.Events, e)
	return nil
}
func (s *processStore) ListEvents(ctx context.Context, t, id string, limit int) ([]m.WorkflowProcessEvent, error) {
	return slices.Clone(s.Events), nil
}
func (s *processStore) ScheduleWorkflowApprovalDeadlineTimer(ctx context.Context, q app.WorkflowApprovalDeadlineTimerRequest) (string, error) {
	s.Timers = append(s.Timers, q)
	return q.TaskID + ":" + q.Phase, nil
}

// Only ProcessApprovalDeadlineTimer uses this worker port, for its event write.
type deadlineEvents struct {
	contract.WorkflowWorkerStore
	state *processStore
}

func (d deadlineEvents) InsertProcessEvent(ctx context.Context, t string, e m.WorkflowProcessEvent) error {
	return d.state.InsertEvent(ctx, t, e)
}
