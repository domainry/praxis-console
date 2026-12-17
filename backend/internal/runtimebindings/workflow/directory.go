package workflow

import (
	"context"
	"os"

	"github.com/domainry/domainry-foundation/requestcontext"
	sdk "github.com/domainry/domainry-identity-sdk"
)

// Keep a single tenant projection for one Runtime operation. Each decision,
// simulation and deadline gets a fresh projection.
type approverDirectory struct {
	sdk.Projection
	tenant      string
	users       map[string]sdk.User
	roles       []sdk.Role
	assignments []sdk.UserRoleAssignment
}

func (p *approverDirectory) load(ctx context.Context) error {
	t := requestcontext.TenantID(ctx)
	if t == "" || p.tenant != "" && p.tenant != t {
		return Unavailable
	}
	if p.users != nil {
		return nil
	}
	c := Connector{Name: "identity", Key: os.Getenv("PRAXIS_WORKFLOW_DIRECTORY_KEY"), URL: os.Getenv("IDENTITY_ENDPOINT")}
	data, err := c.call(ctx, message{Tenant: t})
	if err != nil {
		return err
	}
	p.tenant = t
	p.users = map[string]sdk.User{}
	for _, u := range data.Users {
		p.users[u.ID] = sdk.User{UserID: u.ID, ManagerUserID: u.Manager, Name: u.Name, Status: sdk.UserStatusActive}
	}
	for _, v := range data.Roles {
		p.roles = append(p.roles, sdk.Role{RoleID: v.ID, Key: v.Key})
	}
	for _, v := range data.Assignments {
		p.assignments = append(p.assignments, sdk.UserRoleAssignment{UserID: v.User, RoleID: v.Role})
	}
	return nil
}
func (p *approverDirectory) FindUser(ctx context.Context, q sdk.UserLookup) (sdk.User, bool, error) {
	if err := p.load(ctx); err != nil {
		return sdk.User{}, false, err
	}
	u, ok := p.users[string(q.UserID)]
	return u, ok, nil
}
func (p *approverDirectory) ListUsers(ctx context.Context, q sdk.ProjectionQuery) ([]sdk.User, error) {
	if err := p.load(ctx); err != nil {
		return nil, err
	}
	var out []sdk.User
	for _, u := range p.users {
		out = append(out, u)
	}
	return out, nil
}
func (p *approverDirectory) ListRoles(ctx context.Context, q sdk.ProjectionQuery) ([]sdk.Role, error) {
	if err := p.load(ctx); err != nil {
		return nil, err
	}
	return p.roles, nil
}
func (p *approverDirectory) ListUserRoleAssignments(ctx context.Context, q sdk.UserRoleAssignmentQuery) ([]sdk.UserRoleAssignment, error) {
	if err := p.load(ctx); err != nil {
		return nil, err
	}
	return p.assignments, nil
}
