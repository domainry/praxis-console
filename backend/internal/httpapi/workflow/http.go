package workflow

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"os"
	"sync"

	sdk "github.com/domainry/domainry-identity-sdk"
	w "github.com/domainry/praxis-console/internal/domain/workflow"
	store "github.com/domainry/praxis-console/internal/runtimebindings/workflow"
)

func New(directory ...sdk.Projection) http.Handler {
	var mu sync.Mutex
	var db *store.Store
	open := func() *store.Store {
		mu.Lock()
		defer mu.Unlock()
		if db == nil {
			path := os.Getenv("PRAXIS_WORKFLOW_DB")
			if path == "" {
				path = "data/workflows.sqlite"
			}
			var err error
			db, err = store.Open(path)
			if err != nil {
				log.Printf("workflow open: %v", err)
			} else if os.Getenv("PRAXIS_WORKFLOW_DIRECTORY_KEY") != "" || len(store.Connectors()) > 0 || len(directory) > 0 {
				if len(directory) > 0 {
					db.Directory = directory[0]
				}
				go db.RunWorker(context.Background())
			}
		}
		return db
	}
	if os.Getenv("PRAXIS_WORKFLOW_DIRECTORY_KEY") != "" || len(store.Connectors()) > 0 || len(directory) > 0 {
		open()
	}
	return http.HandlerFunc(func(out http.ResponseWriter, r *http.Request) {
		out.Header().Set("Content-Type", "application/json")
		out.Header().Set("Cache-Control", "no-store")
		out.Header().Set("X-Content-Type-Options", "nosniff")
		respond := func(status int, v any) { out.WriteHeader(status); _ = json.NewEncoder(out).Encode(v) }
		principal, ok := sdk.PrincipalFromContext(r.Context())
		if !ok || !principal.Known || principal.TenantID == "" || principal.UserID == "" || principal.Workload != nil || principal.MustChangePassword {
			respond(403, "请使用有效的企业成员账号")
			return
		}
		a := w.Actor{ID: principal.UserID, Name: principal.User.Name, Manager: principal.User.ManagerUserID, Admin: principal.HasPermission("workflow.definitions.manage")}
		if a.Name == "" {
			a.Name = a.ID
		}
		for _, role := range principal.Roles {
			a.Roles = append(a.Roles, role.Key)
			if role.Key == "praxis_tenant_administrator" {
				a.Admin = true
			}
		}
		current := open()
		if current == nil {
			respond(503, store.Unavailable.Error())
			return
		}
		if r.Method == "GET" {
			if r.URL.Query().Get("summary") == "pending" {
				n, err := current.Pending(r.Context(), principal.TenantID, a)
				if err != nil {
					respond(503, store.Unavailable.Error())
					return
				}
				respond(200, map[string]int{"pending": n})
				return
			}
			sources, warnings := current.Sync(r.Context(), principal.TenantID)
			view, err := current.List(r.Context(), principal.TenantID, a)
			if err != nil {
				respond(503, store.Unavailable.Error())
				return
			}
			if a.Admin {
				view.Sources = sources
			}
			view.Warnings = warnings
			respond(200, view)
			return
		}
		media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if r.Method != "POST" || media != "application/json" || r.Header.Get("Authorization") == "" {
			respond(400, "请求格式无效")
			return
		}
		var c w.Command
		dec := json.NewDecoder(http.MaxBytesReader(out, r.Body, 131072))
		dec.DisallowUnknownFields()
		if dec.Decode(&c) != nil || dec.Decode(new(any)) != io.EOF {
			respond(400, "请检查表单内容")
			return
		}
		if c.Action == "simulate" {
			if !a.Admin {
				respond(403, "无权操作")
				return
			}
			nodes, err := current.Simulate(r.Context(), principal.TenantID, a, c)
			if err != nil {
				respond(400, "请检查流程定义和审批人")
				return
			}
			respond(200, nodes)
			return
		}
		if c.Action == "publish" && c.Definition.Source != "" {
			if !a.Admin {
				respond(403, "无权操作")
				return
			}
			sources, _ := current.Sync(r.Context(), principal.TenantID)
			found := false
			for _, s := range sources {
				if s.Key == c.Definition.Source {
					found = true
					c.Definition.Metric = s.Metric
				}
			}
			if !found {
				respond(503, "业务服务未连接")
				return
			}
		}
		delivery := ""
		id := c.ID
		var err error
		if c.Action == "retry" {
			err = current.Deliver(r.Context(), principal.TenantID, id, a, true)
		} else {
			if c.Action == "approve" || c.Action == "reject" {
				current.Sync(r.Context(), principal.TenantID)
			}
			id, err = current.Apply(r.Context(), principal.TenantID, a, c)
			if err == nil && (c.Action == "approve" || c.Action == "reject") {
				if e := current.Deliver(r.Context(), principal.TenantID, id, a, false); e != nil {
					delivery = "审批意见已保存，业务执行尚未确认。请管理员在全部审批中查看并重试。"
				}
			}
		}
		if err != nil {
			status := 400
			switch {
			case errors.Is(err, w.MissingManager):
				status = 422
			case errors.Is(err, w.SelfApproval):
				status = 412
			case errors.Is(err, w.Forbidden):
				status = 403
			case errors.Is(err, w.Conflict):
				status = 409
			case errors.Is(err, store.Unavailable):
				status = 503
			}
			respond(status, err.Error())
			return
		}
		respond(200, map[string]string{"ID": id, "Warning": delivery})
	})
}
