// Package workflow implements the tenant approval inbox. Definitions are
// snapshotted at submission. The acting identity is never part of a command.
package workflow

import (
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
)

type Actor struct {
	ID, Name, Manager string
	Roles             []string
	Admin             bool
}
type Target struct{ ID, Name string }
type Source struct {
	Key, Name, Metric, Result string
	Waiting                   int
	Issue                     string
}
type Business struct {
	Result                                                               string
	Source, ID, Applicant, ApplicantName, Manager, Title, Reason, Period string
	Created, Value, Revision                                             int64
	Details, Tools                                                       []string
	RequiresTools                                                        bool
}

// Step is a read-only projection of a node already visited by Runtime.
type Step struct {
	NodeID, Kind, Name, Mode string
	Members                  []Target
}
type Definition struct {
	Graph                             json.RawMessage `json:",omitempty"`
	Name, Description, Metric, Source string
	Steps                             []Step
}
type Flow struct {
	ID                string
	Revision, Version int
	Draft             *Definition
	Live              *Definition
	Enabled           bool
	Editor            string
	Updated           int64
}
type Event struct {
	Step                        int
	Action, User, Name, Comment string
	At                          int64
}
type Task struct {
	ID, User string
	Step     int
	Due      int64
}
type Run struct {
	Runtime   json.RawMessage `json:",omitempty"`
	OpenTasks []Task

	Business                                                   *Business
	Execution                                                  string
	Tools                                                      []string
	Confirmed                                                  bool
	ID, FlowID, Title, Reason, Applicant, ApplicantName, State string
	Version, Revision, Current                                 int
	Value                                                      int64
	Snapshot                                                   Definition
	Events                                                     []Event
	Created                                                    int64
}
type Command struct {
	TaskID                             string
	Tools                              []string
	Confirmed                          bool
	Action, ID, Title, Reason, Comment string
	Revision                           int
	Definition                         Definition
	Value                              *int64
}

var (
	MissingManager = errors.New("请先配置有效的直属上级")
	SelfApproval   = errors.New("申请人与审批人冲突，请联系管理员调整节点")
	Conflict       = errors.New("记录已更新，请刷新后重试")
	Forbidden      = errors.New("无权处理该事项")
	Invalid        = errors.New("请检查输入内容")
)

func valid(s string, n int) bool { return strings.TrimSpace(s) != "" && len([]rune(s)) <= n }
func (d Definition) Validate(publish bool) error {
	if !valid(d.Name, 60) || len([]rune(d.Description)) > 500 || len([]rune(d.Metric)) > 30 {
		return Invalid
	}
	if !publish {
		return nil
	}
	if len(d.Graph) == 0 {
		return Invalid
	}
	return nil
}
func (f *Flow) Edit(a Actor, c Command) error {
	if !a.Admin {
		return Forbidden
	}
	if c.Revision != f.Revision {
		return Conflict
	}
	switch c.Action {
	case "save", "publish":
		d := c.Definition
		d.Name = strings.TrimSpace(d.Name)
		if err := d.Validate(c.Action == "publish"); err != nil {
			return err
		}
		f.Draft = &d
		if c.Action == "publish" {
			f.Live = &d
			f.Draft = nil
			f.Enabled = true
			f.Version++
		}
	case "disable", "enable":
		if f.Live == nil {
			return Invalid
		}
		f.Enabled = c.Action == "enable"
	default:
		return Invalid
	}
	f.Revision++
	f.Editor = a.Name
	f.Updated = time.Now().UnixMilli()
	return nil
}
func (s Step) Matches(a Actor) bool {
	return slices.ContainsFunc(s.Members, func(t Target) bool { return t.ID == a.ID })
}
func (r Run) Reviewed(id string) bool {
	return slices.ContainsFunc(r.Events, func(e Event) bool { return e.User == id && (e.Action == "approve" || e.Action == "reject") })
}
func (r Run) CanReview(a Actor) bool {
	return r.State == "pending" && a.ID != r.Applicant && slices.ContainsFunc(r.OpenTasks, func(t Task) bool { return t.User == a.ID })
}
func (r *Run) record(a Actor, action, comment string) {
	r.Events = append(r.Events, Event{r.Current, action, a.ID, a.Name, comment, time.Now().UnixMilli()})
}
func (f Flow) Start(id string, a Actor, c Command) (*Run, error) {
	if !f.Enabled || f.Live == nil || c.Revision != f.Revision {
		return nil, Conflict
	}
	if f.Live.Source == "" && (!valid(c.Title, 120) || !valid(c.Reason, 2000)) {
		return nil, errors.New("请填写申请标题和说明")
	}
	r := &Run{ID: id, FlowID: f.ID, Title: c.Title, Reason: c.Reason, Applicant: a.ID, ApplicantName: a.Name, State: "pending", Version: f.Version, Revision: 1, Snapshot: *f.Live, Created: time.Now().UnixMilli(), Current: -1}
	if f.Live.Metric != "" {
		if c.Value == nil || *c.Value < 0 || *c.Value > 9007199254740991 {
			return nil, errors.New("请填写非负整数")
		}
		r.Value = *c.Value
	}
	r.record(a, "submit", "")
	return r, nil
}
func (r *Run) Record(a Actor, c Command) {
	r.record(a, c.Action, c.Comment)
	r.Revision++
}
func (r Run) Copied(a Actor) bool {
	return slices.ContainsFunc(r.Events, func(e Event) bool { return e.Action == "cc" && r.Snapshot.Steps[e.Step].Matches(a) })
}
func (r Run) Due() int64 {
	var due int64
	for _, t := range r.OpenTasks {
		if t.Due > 0 && (due == 0 || due > t.Due) {
			due = t.Due
		}
	}
	return due
}
