import { useEffect, useState } from "react";
import type { IdentitySession } from "../auth-client";
import { sourceModuleRequest, workflowRequest } from "../modules/transport";
import type { AuthorizedModuleRoute } from "../modules/useSourceModules";

export type OverviewContext = {
  session?: IdentitySession;
  routes?: Map<string, AuthorizedModuleRoute>;
};
type RecordData = Record<string, unknown>;
type Reader = (
  route: string,
  owner: string,
  path: string,
) => Promise<RecordData>;
type Check = (read: Reader) => Promise<boolean | number>;
export type Fact = boolean | number | "denied" | "unavailable";
const denied = Symbol();
function assert(condition: unknown): asserts condition {
  if (!condition) throw Error();
}
function rows(page: RecordData): RecordData[] {
  assert(
    Array.isArray(page.items) &&
      page.items.every((i) => i && typeof i === "object"),
  );
  return page.items;
}

async function modelRows(read: Reader, area: string, resource = area) {
  const result: RecordData[] = [];
  const seen = new Set<string>();
  let path = "/api/model-management/v1/" + resource + "?limit=100";
  for (;;) {
    const data = await read("/models/" + area, "praxis-llm-gateway", path);
    result.push(...rows(data));
    if (data.next_cursor === undefined) return result;
    assert(
      typeof data.next_cursor === "string" &&
        data.next_cursor &&
        !seen.has(data.next_cursor),
    );
    seen.add(data.next_cursor);
    path =
      path.split("&")[0] + "&cursor=" + encodeURIComponent(data.next_cursor);
  }
}

async function models(read: Reader) {
  const [routes, pricing, connections] = await Promise.all([
    modelRows(read, "routes"),
    modelRows(read, "pricing", "pricing-revisions"),
    modelRows(read, "connections"),
  ]);
  const active = (t: RecordData) => {
    assert(
      typeof t.pricing_revision === "string" &&
        typeof t.connection_key === "string" &&
        typeof t.connection_revision === "string",
    );
    return (
      pricing.some(
        (p) =>
          p.status === "published" && p.pricing_revision === t.pricing_revision,
      ) &&
      connections.some(
        (c) =>
          c.status === "active" &&
          c.connection_key === t.connection_key &&
          c.connection_revision === t.connection_revision,
      )
    );
  };
  return routes.some((r) => {
    assert(r.status === "published" || r.status === "disabled");
    if (r.status === "disabled") return false;
    const policy = r.routing_policy as
      { strategy?: string; targets?: RecordData[] } | undefined;
    if (policy?.targets?.length && policy.strategy !== "primary")
      return policy.targets.some(active);
    return active(r);
  });
}
async function pages(
  read: Reader,
  route: string,
  owner: string,
  path: string,
  control = false,
) {
  const all: RecordData[] = [];
  for (let page = 1; ; page++) {
    const data = await read(
      route,
      owner,
      path +
        "?page=" +
        page +
        (control
          ? "&page_size=100&sort=updated_at&direction=desc&active=true"
          : "&limit=100"),
    );
    const items = rows(data);
    assert(
      typeof data.total === "number" &&
        Number.isSafeInteger(data.total) &&
        data.total >= 0,
    );
    all.push(...items);
    if (all.length >= data.total) return all;
    assert(items.length);
  }
}
async function repositories(read: Reader) {
  const list = (resource: string) =>
    pages(
      read,
      "/code/repositories",
      "praxis-control",
      "/api/control-management/v1/" + resource,
      true,
    );
  const [bindings, connections] = await Promise.all([
    list("repository-bindings"),
    list("git-connections"),
  ]);
  return bindings.some(
    (b) =>
      b.active === true &&
      typeof b.connection_id === "string" &&
      connections.some(
        (c) => c.active === true && c.connection_id === b.connection_id,
      ),
  );
}
async function guard(read: Reader) {
  const releases = async (name: string) => {
    const list = await pages(
      read,
      name === "policy" ? "/guard/policies" : "/guard/detectors",
      "praxis-llm-guard",
      "/api/guard-management/v1/" + name + "-releases",
    );
    return list
      .filter((p) => p.active === true && Number(p.rollout_percentage) > 0)
      .map((p) => p.definition as RecordData);
  };
  const [policies, detectors] = await Promise.all([
    releases("policy"),
    releases("detector"),
  ]);
  const now = Date.now();
  return detectors.some(
    (d) =>
      Array.isArray(d.rules) &&
      d.rules.some(
        (r) =>
          r.mode === "enforce" &&
          r.sample_percentage > 0 &&
          (!r.starts_at || r.starts_at <= now) &&
          (!r.ends_at || r.ends_at > now),
      ) &&
      policies.some((p) =>
        ["organization_id", "role_key", "source"].every(
          (k) => !p[k] || !d[k] || d[k] === p[k],
        ),
      ),
  );
}
async function members(read: Reader) {
  const data = await read(
    "/members",
    "praxis-identity",
    "/api/identity-management/v1/members/invitation-progress",
  );
  assert(typeof data.invited === "boolean");
  return data.invited;
}
export const onboarding: Record<string, Check> = {
  "models/connections": models,
  "code/repositories": repositories,
  "guard/policies": guard,
  members,
};
function reader(
  session: IdentitySession,
  routes: Map<string, AuthorizedModuleRoute>,
  signal: AbortSignal,
): Reader {
  return async (route, owner, path) => {
    const binding = routes.get(route);
    if (!binding || binding.module.owner_service !== owner) throw denied;
    const response = await sourceModuleRequest(
      session,
      binding.module,
      {
        audience: owner,
        path,
        init: { method: "GET", headers: { Accept: "application/json" } },
      },
      signal,
    );
    if (response.status === 403) throw denied;
    assert(response.ok);
    return response.json();
  };
}
export function useOverviewFacts(
  { session, routes }: OverviewContext,
  ready: boolean,
  page?: string,
) {
  const [step, updateStep] = useState<{ page: string; value: Fact }>();
  useEffect(() => {
    if (
      !ready ||
      !session ||
      !routes ||
      !page ||
      !Object.hasOwn(onboarding, page)
    )
      return;
    const ctrl = new AbortController();
    updateStep(undefined);
    onboarding[page](reader(session, routes, ctrl.signal))
      .then((value) => {
        if (!ctrl.signal.aborted) updateStep({ page, value });
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [session, routes, ready, page]);
  const navigation = page !== undefined;
  const [facts, set] = useState<Record<string, Fact>>({});
  const [attempt, refresh] = useState(0);
  useEffect(() => {
    if (!ready || !routes || !session) return;
    const ctrl = new AbortController();
    const read = reader(session, routes, ctrl.signal);
    const checks: Record<string, Check> = !navigation
      ? { ...onboarding, ...tasks }
      : {
          requests: pluginPending,
          security: tasks.security,
          access: tasks.access,
          quota: tasks.quota,
        };
    if (navigation && routes.size) {
      checks.workflow = async () =>
        (await workflowRequest<{ pending: number }>(session, undefined, ctrl.signal, true)).pending;
    }
    let busy = false;
    async function poll() {
      if (busy || ctrl.signal.aborted || document.hidden) return;
      busy = true;
      await Promise.all(
        Object.entries(checks).map(async ([key, check]) => {
          let value: Fact;
          try {
            value = await check(read);
          } catch (error) {
            value = error === denied ? "denied" : "unavailable";
          }
          if (!ctrl.signal.aborted) set((old) => ({ ...old, [key]: value }));
        }),
      );
      busy = false;
    }
    set({});
    void poll();
    const changed = () => void poll();
    window.addEventListener("praxis-project-updated", changed);
    const timer = setInterval(poll, 60000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.removeEventListener("praxis-project-updated", changed);
      ctrl.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [session, routes, ready, attempt, navigation]);
  return {
    facts:
      step && step.page === page
        ? { ...facts, [step.page]: step.value }
        : facts,
    reload: () => refresh((n) => n + 1),
  };
}

function count(route: string, owner: string, path: string): Check {
  return async (read) => {
    const page = await read("/" + route, "praxis-" + owner, "/api/" + path);
    const total = page.total;
    if (total === 0 && page.items === null) return 0;
    assert(
      typeof total === "number" &&
        Number.isSafeInteger(total) &&
        total >= rows(page).length,
    );
    return total;
  };
}
export const tasks: Record<string, Check> = {
  requests: count(
    "plugins",
    "plugins",
    "plugins-management/v1/requests?status=pending&page=1&page_size=1",
  ),
  failures: count(
    "plugins",
    "plugins",
    "plugins-management/v1/packages/versions?status=analysis_failed&page=1&page_size=1",
  ),
  quota: count(
    "usage/policies",
    "llm-usage",
    "usage-management/v1/topup-requests?status=pending&page=1&page_size=1&scope=tenant",
  ),
  security: count(
    "guard/reviews",
    "llm-guard",
    "guard-management/v1/security-findings?status=pending&page=1&limit=1",
  ),
  access: count(
    "access-policies",
    "identity",
    "identity-management/v1/access-policy/reviews?status=open",
  ),
  alerts: async (read) => {
    const feed = (
      await read(
        "/monitoring/alerts",
        "praxis-monitoring",
        "/api/monitoring-management/v1/overview",
      )
    ).alerts as RecordData;
    assert(feed.availability === "available");
    const items = rows(feed);
    assert(
      items.every((i) =>
        ["active", "suppressed", "unprocessed"].includes(String(i.state)),
      ),
    );
    return items.filter((i) => i.state !== "suppressed").length;
  },
};

// Same queue as the plugin management page: access requests and version reviews.
export async function pluginPending(read: Reader) {
  const versions = ["pending_analysis", "analyzed", "analysis_failed"].map(
    (status) =>
      count(
        "plugins",
        "plugins",
        "plugins-management/v1/packages/versions?status=" +
          status +
          "&page=1&page_size=1",
      ),
  );
  const totals = await Promise.all(
    [tasks.requests, ...versions].map((check) => check(read)),
  );
  return totals.reduce<number>((sum, n) => sum + Number(n), 0);
}
