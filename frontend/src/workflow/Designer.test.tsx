import { render } from "@testing-library/react";
import { WorkflowAssigneeFields } from "./admin/workflow-assignee-fields";
import { expect, it } from "vitest";
import { initialWorkflow, definitionFor } from "./Designer";
import {
  workflowCanvasFromDefinition,
  workflowDefinitionFromCanvas,
} from "./admin/workflow-designer-contract";

it("keeps Plane's graph, position, and role through a draft round trip", () => {
  const w = initialWorkflow();
  const n = w.graph!.nodes[1];
  n.position = { x: 525, y: 207 };
  w.graph!.nodes[0].position = { x: 3, y: 12 };
  n.contract!.approval!.resolvers = [{ type: "role", role_key: "hr" }];
  const canvas = workflowCanvasFromDefinition(w);
  const saved = workflowDefinitionFromCanvas({ ...w, ...canvas });
  expect(saved.graph?.nodes[1].position).toEqual(n.position);
  expect(saved.graph?.nodes[1].contract?.approval?.resolvers[0].role_key).toBe(
    "hr",
  );
});
it("publishes the actual graph with parallel edges and deadlines", () => {
  const w = initialWorkflow();
  const graph = w.graph!;
  graph.nodes[1].contract!.approval!.escalation_seconds = 3600;
  graph.nodes.push({ ...graph.nodes[1], id: "second" });
  graph.edges.push({ id: "other", source: "trigger", target: "second" });
  const def = definitionFor(w, []);
  expect(def.Graph).toEqual(w);
  expect(def.Steps).toEqual([]);
});

it("shows the person picker before any reviewer has been selected", () => {
  const form = render(
    <WorkflowAssigneeFields
      config={{ resolvers: [{ type: "users" }] }}
      fields={[]}
      users={[]}
      roles={[]}
      resolverTypes={["initiator_manager", "users"]}
      onChange={() => {}}
    />,
  );
  expect(form.getAllByRole("combobox")).toHaveLength(2);
});
