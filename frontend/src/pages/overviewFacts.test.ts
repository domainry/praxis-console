import { it, expect, vi } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { onboarding, useOverviewFacts } from "./overviewFacts";
import type { IdentitySession } from "../auth-client";
import type { AuthorizedModuleRoute } from "../modules/useSourceModules";
import { sourceModuleRequest } from "../modules/transport";
vi.mock("../modules/transport", () => ({ sourceModuleRequest: vi.fn() }));

it("derives progress from active revisions, scoped rules, live bindings and delivered invitations", async () => {
  let active = true;
  const read = async (_: string, __: string, path: string) => {
    const url = new URL(path, "https://test");
    const page = (...items: unknown[]) => ({ items, total: items.length });
    switch (url.pathname.split("/").at(-1)) {
      case "connections":
        return page({
          connection_key: "a",
          connection_revision: active ? "2" : "1",
          status: "active",
        });
      case "routes":
        return url.searchParams.get("cursor")
          ? page({
              status: "published",
              connection_key: "a",
              connection_revision: "2",
              pricing_revision: "p",
            })
          : { items: [{ status: "disabled" }], next_cursor: "more" };
      case "pricing-revisions":
        return page({ pricing_revision: "p", status: "published" });
      case "repository-bindings":
        return page({ connection_id: "git", active: true });
      case "git-connections":
        return page({ connection_id: "git", active });
      case "policy-releases":
        return page({
          active: true,
          rollout_percentage: 100,
          definition: { role_key: "dev" },
        });
      case "detector-releases":
        return page({
          active: true,
          rollout_percentage: 100,
          definition: {
            role_key: active ? "dev" : "ops",
            rules: [{ mode: "enforce", sample_percentage: 100 }],
          },
        });
      case "invitation-progress":
        return { invited: active };
      default:
        throw Error(path);
    }
  };
  for (active of [true, false]) {
    for (const check of Object.values(onboarding))
      expect(await check(read)).toBe(active);
  }
});
it("refreshes and never presents missing permissions or an outage as incomplete", async () => {
  const routes = new Map([
    [
      "/members",
      { module: { owner_service: "praxis-identity" } } as AuthorizedModuleRoute,
    ],
  ]);
  const session = {} as IdentitySession;
  vi.mocked(sourceModuleRequest)
    .mockResolvedValueOnce(Response.json({ invited: true }))
    .mockResolvedValueOnce(Response.json({ invited: false }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  const { result, unmount } = renderHook(() =>
    useOverviewFacts({ session, routes }, true),
  );
  await waitFor(() => expect(result.current.facts.members).toBe(true));
  expect(result.current.facts["models/connections"]).toBe("denied");
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.facts.members).toBe(false));
  act(() => result.current.reload());
  await waitFor(() => expect(result.current.facts.members).toBe("unavailable"));
  unmount();
});
import { tasks } from "./overviewFacts";
it("uses filtered totals instead of page length and distinguishes failures from zero", async () => {
  for (const [key, check] of Object.entries(tasks)) {
    if (key === "alerts") continue;
    expect(
      await check(async (_route, _owner, path) => {
        expect(path).toContain("status=");
        return { items: [{}], total: 131 };
      }),
    ).toBe(131);
    await expect(check(async () => ({ items: [] }))).rejects.toThrow();
  }
  const feed = (availability: string) => async () => ({
    alerts: {
      availability,
      items: ["active", "suppressed", "unprocessed"].map((state) => ({
        state,
      })),
    },
  });
  expect(await tasks.alerts(feed("available"))).toBe(2);
  await expect(tasks.alerts(feed("unavailable"))).rejects.toThrow();
});

it("includes pending versions in the plugin badge exactly once", async () => {
  const { pluginPending } = await import("./overviewFacts");
  expect(
    await pluginPending(async (_route, _owner, path) => {
      const status = new URL(path, "http://test").searchParams.get("status")!;
      const total = (
        {
          pending: 0,
          analyzed: 3,
          pending_analysis: 1,
          analysis_failed: 2,
        } as Record<string, number>
      )[status];
      return { items: total ? [{}] : null, total };
    }),
  ).toBe(6);
});
