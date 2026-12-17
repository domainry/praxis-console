import { active, type Plan, type Repo } from "./projectDelivery";

export function workAccess(plan: Plan, user: string) {
  const effective = new Map<string, Repo>();
  const catalog = new Map<string, Repo>();
  const packages = new Set(
    plan.Seats.filter((s) => s.User === user && active(s.Until)).map(
      (s) => s.Package,
    ),
  );
  const direct = new Map<string, string>();
  for (const t of plan.Requests) {
    if (t.User !== user || t.State !== "approved" || !active(t.Until)) continue;
    if (t.Package) packages.add(t.Package);
    if (t.Repo && direct.get(t.Repo) !== "read_write")
      direct.set(t.Repo, t.Access);
  }
  function add(map: Map<string, Repo>, r: Repo) {
    if (map.get(r.ID)?.Access !== "read_write") map.set(r.ID, r);
  }
  for (const pkg of plan.Packages) {
    for (const r of pkg.Repos) {
      add(catalog, r);
      if (!packages.has(pkg.Name)) continue;
      add(effective, r);
    }
  }
  for (const [id, access] of direct) {
    const r = catalog.get(id);
    if (!r) continue;
    const grant = {
      ...r,
      Access:
        access === "read_write" && r.Access === "read_write"
          ? "read_write"
          : "read_only",
    };
    add(effective, grant);
  }
  return { catalog, effective };
}
