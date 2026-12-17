import { describe, expect, it } from "vitest";
import type { ConsoleSourceModule } from "../modules/contracts";
import { workAreas } from "../modules/workAreas";
import { projectRoutes, workflowTitle } from "./projectRoutes";

const modules = [{ owner_service: "praxis-control" }] as ConsoleSourceModule[];
const developer = new Set(["code.workspaces.read"]);
const admin = new Set([
  ...developer,
  "code.repositories.read",
  "code.repository_bindings.manage",
  "code.repository_connections.manage",
]);
describe("project workflows", () => {
  it("keeps administrative pages out of personal navigation", () => {
    expect(projectRoutes([], admin)).toEqual([]);
    expect(projectRoutes(modules, new Set())).toEqual([]);
    expect(projectRoutes(modules, developer).map((r) => r.key)).toEqual([
      "code/environments",
      "work/repositories",
      "work/requests",
    ]);
    const routes = projectRoutes(modules, admin);
    const groups = workAreas(
      [
        {
          key: "identity",
          label: "",
          items: [...routes, { ...routes[0], key: "code/repositories" }],
        },
      ],
      "zh-CN",
    );
    expect(groups.map((g) => [g.key, ...g.items.map((i) => i.key)])).toEqual([
      ["development", "code/environments", "work/repositories", "work/requests"],
      ["engineering", "code/repositories"],
      ["resources", "operations/hosts", "operations/pool"],
    ]);
  });
  it("scopes actions to their source page", () => {
    expect(workflowTitle("/members", "exit")).toBe("办理离职");
    expect(workflowTitle("/organizations", "department")).toBe("部门授权");
    expect(workflowTitle("/code/repositories", "repository")).toBe("仓库权限");
    expect(workflowTitle("/code/repositories", "exit")).toBeUndefined();
    expect(workflowTitle("/members", "constructor")).toBeUndefined();
  });
});
