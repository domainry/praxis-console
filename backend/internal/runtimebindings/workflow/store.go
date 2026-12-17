package workflow

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	sdk "github.com/domainry/domainry-identity-sdk"
	"log"
	"slices"
	"strings"
	"sync"
	"time"

	w "github.com/domainry/praxis-console/internal/domain/workflow"
	_ "modernc.org/sqlite"
)

type Store struct {
	Directory sdk.Projection
	db        *sql.DB
	syncLocks [32]sync.Mutex
}
type Item struct {
	w.Run
	CanReview, Reviewed, Copied bool
	Due                         int64
}
type View struct {
	Sources  []w.Source
	Warnings []string
	History  map[string][]w.Flow
	Admin    bool
	Flows    []w.Flow
	Items    []Item
}

var Unavailable = errors.New("流程存储暂不可用，请稍后重试")

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`
 PRAGMA busy_timeout=5000;
 PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS workflow_entries(
 tenant TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,
 body BLOB NOT NULL,PRIMARY KEY(tenant,kind,id));
 CREATE TABLE IF NOT EXISTS workflow_changes(
 tenant TEXT NOT NULL,kind TEXT NOT NULL,id TEXT NOT NULL,revision INTEGER NOT NULL,
 actor TEXT NOT NULL,action TEXT NOT NULL,at_ms INTEGER NOT NULL,body BLOB NOT NULL,
 PRIMARY KEY(tenant,kind,id,revision));`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}
func (s *Store) Close() error { return s.db.Close() }
func failure(err error) error { log.Printf("workflow database: %v", err); return Unavailable }
func (s *Store) List(ctx context.Context, tenant string, a w.Actor) (View, error) {
	v := View{Admin: a.Admin, Flows: []w.Flow{}, Items: []Item{}}
	rows, err := s.db.QueryContext(ctx, "SELECT kind,body FROM workflow_entries WHERE tenant=? ORDER BY rowid DESC", tenant)
	if err != nil {
		return v, failure(err)
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var b []byte
		if err = rows.Scan(&kind, &b); err != nil {
			return v, failure(err)
		}
		if kind == "flow" {
			var f w.Flow
			if err = json.Unmarshal(b, &f); err != nil {
				return v, failure(err)
			}
			if !a.Admin {
				if !f.Enabled {
					continue
				}
				f.Draft = nil
				f.Live.Steps = nil
				f.Live.Graph = nil
				f.Editor = ""
			}
			v.Flows = append(v.Flows, f)
		} else {
			var r w.Run
			if err = json.Unmarshal(b, &r); err != nil {
				return v, failure(err)
			}
			can, done := r.CanReview(a), r.Reviewed(a.ID)
			if a.Admin || can || done || r.Applicant == a.ID || r.Copied(a) {
				r.Snapshot.Graph = nil
				r.Runtime = nil
				if r.State != "pending" {
					r.OpenTasks = nil
				}
				for _, task := range r.OpenTasks {
					if task.User == a.ID {
						r.Current = task.Step
						break
					}
				}

				v.Items = append(v.Items, Item{r, can, done, r.Copied(a), r.Due()})
			}
		}
	}
	if err = rows.Err(); err != nil {
		return v, failure(err)
	}
	if a.Admin {
		v.History = map[string][]w.Flow{}
		hist, e := s.db.QueryContext(ctx, "SELECT body FROM workflow_changes WHERE tenant=? AND kind='flow' AND action='publish' ORDER BY rowid DESC", tenant)
		if e != nil {
			return v, failure(e)
		}
		defer hist.Close()
		for hist.Next() {
			var f w.Flow
			var raw []byte
			if e = hist.Scan(&raw); e != nil {
				return v, failure(e)
			}
			if e = json.Unmarshal(raw, &f); e != nil {
				return v, failure(e)
			}
			v.History[f.ID] = append(v.History[f.ID], f)
		}
		if e = hist.Err(); e != nil {
			return v, failure(e)
		}
	}
	return v, nil
}

// Pending avoids loading completed instances and form data into the shell.
func (s *Store) Pending(ctx context.Context, tenant string, a w.Actor) (int, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT body FROM workflow_entries
 WHERE tenant=? AND kind='run' AND json_extract(CAST(body AS TEXT),'$.State')='pending'`, tenant)
	if err != nil {
		return 0, failure(err)
	}
	defer rows.Close()
	n := 0
	for rows.Next() {
		var b []byte
		if err = rows.Scan(&b); err != nil {
			return 0, failure(err)
		}
		var r w.Run
		if err = json.Unmarshal(b, &r); err != nil {
			return 0, failure(err)
		}
		if r.CanReview(a) {
			n++
		}
	}
	if err = rows.Err(); err != nil {
		return 0, failure(err)
	}
	return n, nil
}

func newID() string { var b [16]byte; rand.Read(b[:]); return hex.EncodeToString(b[:]) }
func load(ctx context.Context, tx *sql.Tx, tenant, kind, id string, dst any) error {
	var b []byte
	err := tx.QueryRowContext(ctx, "SELECT body FROM workflow_entries WHERE tenant=? AND kind=? AND id=?", tenant, kind, id).Scan(&b)
	if errors.Is(err, sql.ErrNoRows) {
		return w.Conflict
	}
	if err != nil {
		return failure(err)
	}
	if err = json.Unmarshal(b, dst); err != nil {
		return failure(err)
	}
	return nil
}
func (s *Store) Apply(ctx context.Context, tenant string, a w.Actor, c w.Command) (string, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return "", failure(err)
	}
	defer tx.Rollback()
	id, kind, revision := c.ID, "run", 0
	var value any
	switch c.Action {
	case "save", "publish", "enable", "disable":
		if !a.Admin {
			return "", w.Forbidden
		}
		kind = "flow"
		var f w.Flow
		if id == "" {
			id = newID()
			f.ID = id
		} else if err = load(ctx, tx, tenant, kind, id, &f); err != nil {
			return "", err
		}
		if c.Action == "publish" {
			if _, err = definition(c.Definition); err != nil {
				return "", err
			}
		}
		c.Definition.Steps = []w.Step{}
		if err = f.Edit(a, c); err != nil {
			return "", err
		}
		if f.Enabled && f.Live.Source != "" {
			var count int
			err = tx.QueryRowContext(ctx, `SELECT count(*) FROM workflow_entries WHERE tenant=? AND kind='flow' AND id<>? AND json_extract(CAST(body AS TEXT),'$.Enabled')=1 AND json_extract(CAST(body AS TEXT),'$.Live.Source')=?`, tenant, id, f.Live.Source).Scan(&count)
			if err != nil {
				return "", failure(err)
			}
			if count != 0 {
				return "", w.Conflict
			}
		}
		revision, value = f.Revision, f
	case "start":
		var f w.Flow
		if err = load(ctx, tx, tenant, "flow", id, &f); err != nil {
			return "", err
		}
		if f.Live != nil && f.Live.Source != "" {
			return "", w.Forbidden
		}
		id = newID()
		run, e := s.start(ctx, tenant, f, id, a, c)
		if e != nil {
			return "", e
		}
		revision, value = run.Revision, run
	case "approve", "reject", "cancel":
		var run w.Run
		if err = load(ctx, tx, tenant, kind, id, &run); err != nil {
			return "", err
		}
		if err = s.decide(ctx, tenant, &run, a, c); err != nil {
			return "", err
		}
		if run.Business != nil {
			if c.Action == "approve" {
				if run.Business.RequiresTools {
					if len(c.Tools) == 0 || len(c.Tools) > 100 {
						return "", w.Invalid
					}
					for _, tool := range c.Tools {
						if strings.TrimSpace(tool) == "" || strings.TrimSpace(tool) == "*" || len(tool) > 200 || len(run.Tools) > 0 && !slices.Contains(run.Tools, tool) {
							return "", w.Invalid
						}
					}
					run.Tools = c.Tools
				}
				if p := run.Business.Period; p != "" && p != time.Now().UTC().Format("2006-01") && !c.Confirmed {
					return "", w.Invalid
				}
				run.Confirmed = c.Confirmed
			}
			if run.State != "pending" {
				run.Execution = "queued"
			}
		}
		revision, value = run.Revision, run
	default:
		return "", w.Invalid
	}
	return persist(ctx, tx, tenant, kind, id, revision, value, a, c)
}
func persist(ctx context.Context, tx *sql.Tx, tenant, kind, id string, revision int, value any, a w.Actor, c w.Command) (string, error) {
	b, err := json.Marshal(value)
	if err != nil {
		return "", w.Invalid
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO workflow_entries(tenant,kind,id,revision,body) VALUES(?,?,?,?,?)
 ON CONFLICT(tenant,kind,id) DO UPDATE SET revision=excluded.revision,body=excluded.body
 WHERE workflow_entries.revision=excluded.revision-1`, tenant, kind, id, revision, b)
	if err != nil {
		return "", failure(err)
	}
	if n, _ := res.RowsAffected(); n != 1 {
		return "", w.Conflict
	}
	// Persist the actor and immutable published version in the same transaction.
	if kind == "run" {
		b, err = json.Marshal(struct{ Comment string }{c.Comment})
		if err != nil {
			return "", w.Invalid
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO workflow_changes VALUES(?,?,?,?,?,?,?,?)", tenant, kind, id, revision, a.ID, c.Action, time.Now().UnixMilli(), b)
	if err != nil {
		return "", failure(fmt.Errorf("audit: %w", err))
	}
	if err = tx.Commit(); err != nil {
		return "", failure(err)
	}
	return id, nil
}
