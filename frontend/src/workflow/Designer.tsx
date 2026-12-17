import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  Input,
  Button,
  Label,
} from "./admin/ui";
import { useState } from "react";
import { WorkflowDesignerDialog } from "./admin/workflow-designer-dialog";
import { DEVELOPED_WORKFLOW_NODE_TYPES } from "./admin/workflow-node-toolbox";
import type {
  RuntimeAuthoringCapabilityContract,
  RuntimeWorkflow,
} from "./admin/api";
import { type Flow, type Source, type Target, type Definition } from "./model";

// Plane's authoring options describe the editor vocabulary. Publication is
// limited to definitions the console can execute without dropping semantics.
const fields: Record<string, Record<string, string[]>> = {
  "workflow.graph_v2": {
    node_type: DEVELOPED_WORKFLOW_NODE_TYPES.filter(
      (n) => n !== "action" && n !== "agent_task",
    ),
  },
  "workflow.trigger_contract": {
    type: ["manual", "record_created"],
  },
  "workflow.condition_contract": {
    type: ["always", "field_equals", "field_changed", "expression"],
  },
  "workflow.assignee_resolver": {
    type: ["initiator_manager", "role", "users", "manager_of", "record_field"],
  },
  "workflow.node.approval": {
    mode: ["any", "all", "sequential"],
    resolver_mode: ["first_match", "union"],
    empty_assignee_policy: ["fail"],
  },
  "workflow.node.action": { on_error: ["fail", "continue", "error_branch"] },
};
const contract: RuntimeAuthoringCapabilityContract = {
  contract_version: "plane-admin",
  runtime_version: "",
  contract_hash: "",
  instance: {
    object_keys: [],
    action_keys: [],
    workflow_keys: [],
    report_keys: [],
    connector_operations: [],
  },
  domains: [
    {
      key: "workflow",
      capabilities: Object.entries(fields).map(([key, params]) => ({
        key,
        status: "supported",
        lifecycle: "draft",
        parameters: Object.entries(params).map(([key, values]) => ({
          key,
          type: "string",
          enum: values,
          default: values[0],
        })),
      })),
    },
  ],
};
export function initialWorkflow(source?: Source): RuntimeWorkflow {
  const trigger = {
    type: source ? "record_created" : "manual",
    object_key: source?.Key ?? "",
  };
  return {
    key: "workflow_" + Date.now(),
    name: source?.Name ?? "未命名流程",
    enabled: true,
    trigger,
    trigger_contract: trigger,
    condition: {},
    action: { type: "workflow_graph", graph_version: 2 },
    graph: {
      version: 2,
      nodes: [
        { id: "trigger", type: "trigger", name: "触发" },
        {
          id: "approval",
          type: "approval",
          name: "审批",
          contract: {
            approval: {
              mode: "any",
              resolvers: [{ type: "initiator_manager" }],
            },
          },
        },
      ],
      edges: [{ id: "start", source: "trigger", target: "approval" }],
    },
  };
}
export type PreviewNode = {
  node_id: string;
  node_type: string;
  outcome?: string;
  resolved_assignees?: string[];
};
export function definitionFor(
  w: RuntimeWorkflow,
  sources: Source[],
  description = "",
): Definition {
  const key = w.trigger_contract?.object_key ?? "";
  const source = sources.find((s) => s.Key === key);
  const amount = w.graph?.nodes.some(
    (n) => n.contract?.condition?.field === "value",
  );
  return {
    Name: w.name,
    Source: key,
    Metric: source?.Metric || (!key && amount ? "申请数值" : ""),
    Description: description,
    Graph: w,
    Steps: [],
  };
}
export function Designer({
  flow,
  sources,
  history,
  initial,
  people,
  roles,
  close,
  commit,
  simulate,
  taken,
}: {
  flow?: Flow;
  sources: Source[];
  history: Flow[];
  initial: string;
  people: Target[];
  roles: Target[];
  close: () => void;
  simulate: (cmd: object) => Promise<PreviewNode[]>;
  commit: (cmd: object) => Promise<void>;
  taken: string[];
}) {
  const [version, setVersion] = useState("current");
  const [saving, setSaving] = useState(false);
  const d = flow?.Draft ?? flow?.Live;
  const [start] = useState(() =>
    initialWorkflow(sources.find((s) => s.Key === initial)),
  );
  const save = async (w: RuntimeWorkflow, reason: string, publish: boolean) => {
    const key = w.trigger_contract?.object_key ?? "";
    const src = sources.find((s) => s.Key === key);
    if (publish && key && (!src || taken.includes(key)))
      throw new Error("业务来源不可用或已有启用流程");
    const def = definitionFor(w, sources, d?.Description);
    if (publish && w.trigger_contract?.type === "record_created" && !key)
      throw new Error("请选择触发流程的业务对象");
    if (publish) {
      for (const n of w.graph?.nodes ?? []) {
        const a = n.contract?.approval;
        if (
          n.type === "condition" &&
          w.graph?.edges.filter((e) => e.source === n.id).length !== 2
        )
          throw new Error(n.name + "：请连接是、否两个分支");
        if (
          a &&
          (a.escalation_seconds || a.escalation_resolvers?.length) &&
          !(
            a.due_seconds &&
            a.escalation_seconds &&
            a.escalation_resolvers?.length
          )
        )
          throw new Error(n.name + "：请设置处理时限、升级等待时间和升级角色");
      }
    }
    if (publish && !w.enabled) throw new Error("请先打开启用开关");
    setSaving(true);
    try {
      await commit({
        Action: publish ? "publish" : "save",
        ID: flow?.ID ?? "",
        Revision: flow?.Revision ?? 0,
        Definition: def,
        Reason: reason,
      });
    } finally {
      setSaving(false);
    }
  };
  const [preview, setPreview] = useState<RuntimeWorkflow>();
  const [result, setResult] = useState<PreviewNode[]>([]);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("0");
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  return (
    <>
      <WorkflowDesignerDialog
        key={version}
        workflow={
          version === "current"
            ? d?.Graph
            : history.find((f) => String(f.Version) === version)?.Live?.Graph
        }
        initialWorkflow={start}
        schema={{
          objects: sources.map((s) => ({
            key: s.Key,
            name: s.Name,
            fields: [
              {
                key: "employee_user",
                name: "申请人",
                label: "申请人",
                type: "user",
              },
              ...(s.Metric
                ? [
                    {
                      key: "value",
                      name: s.Metric,
                      label: s.Metric,
                      type: "number",
                    },
                  ]
                : []),
            ],
          })),
          agents: [],
          agent_tasks: [],
          agent_service_principals: [],
          actions: [],
        }}
        users={people.map((p) => ({ id: p.ID, name: p.Name }))}
        roles={roles.map((r) => ({ id: r.ID, code: r.ID, name: r.Name }))}
        authoringContract={contract}
        allowAdvanced
        saving={saving}
        canEnable
        versionOptions={[
          {
            id: "current",
            label: "当前配置",
            status: d === flow?.Live ? "published" : "draft",
          },
          ...history
            .filter((f) => f.Live?.Graph)
            .map((f) => ({
              id: String(f.Version),
              label: "版本 " + f.Version,
              status: "published" as const,
            })),
        ]}
        readOnly={version !== "current"}
        selectedVersionID={version}
        onVersionChange={setVersion}
        onSimulate={async (w, reason) => {
          setPreview(w);
          setResult([]);
          setProblem("");
          setNote(reason);
        }}
        onClose={close}
        onSave={(w, r) => save(w, r, false)}
        onSaveAndEnable={(w, r) => save(w, r, true)}
      />
      {preview && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !saving) setPreview(undefined);
          }}
        >
          <DialogContent className="max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>模拟审批流程</DialogTitle>
              <DialogDescription>
                以当前账号作为申请人，按测试数据解析路径和审批人。不会创建申请或待办。
              </DialogDescription>
            </DialogHeader>
            <form
              className="grid gap-3"
              onChange={() => setResult([])}
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                setProblem("");
                setResult([]);
                try {
                  setResult(
                    await simulate({
                      Action: "simulate",
                      Definition: definitionFor(preview, sources),
                      Title: title,
                      Reason: reason,
                      Value: Number(amount),
                      Comment: note,
                    }),
                  );
                } catch (e) {
                  setProblem(e instanceof Error ? e.message : "模拟失败");
                } finally {
                  setSaving(false);
                }
              }}
            >
              <Label htmlFor="sim-title">申请标题</Label>
              <Input
                id="sim-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <Label htmlFor="sim-reason">申请说明</Label>
              <Input
                id="sim-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Label htmlFor="sim-amount">
                {definitionFor(preview, sources).Metric || "申请数值"}
              </Label>
              <Input
                id="sim-amount"
                type="number"
                min={0}
                max={Number.MAX_SAFE_INTEGER}
                step={1}
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Button disabled={saving}>
                {saving ? "模拟中…" : "运行模拟"}
              </Button>
            </form>
            {problem && (
              <p role="alert" className="text-destructive">
                {problem}
              </p>
            )}
            {result.length > 0 && (
              <div aria-live="polite">
                <p className="mb-2 text-sm text-muted-foreground">
                  命中路径 · 审批节点展示候选人，模拟包含通过和驳回两种结果。
                </p>
                {result.map((n) => (
                  <p key={n.node_id} className="border-t py-2 text-sm">
                    <strong>
                      {preview.graph?.nodes.find((x) => x.id === n.node_id)
                        ?.name ?? "驳回结束"}
                    </strong>
                    　
                    {n.node_type === "approval" || n.node_type === "cc"
                      ? n.resolved_assignees
                          ?.map(
                            (id) => people.find((p) => p.ID === id)?.Name ?? id,
                          )
                          .join("、") || "未找到审批人"
                      : n.outcome === "true"
                        ? "是"
                        : n.outcome === "false"
                          ? "否"
                          : "已匹配"}
                  </p>
                ))}
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
