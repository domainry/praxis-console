import { useRef, type ReactNode } from "react";
import dagre from "@dagrejs/dagre";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  type Connection,
  type Edge,
  type OnEdgesChange,
  type OnNodesChange,
  type ReactFlowInstance,
} from "@xyflow/react";
import { LayoutGrid, Maximize2, Plus } from "lucide-react";
import { Badge, Button, Label } from "./ui";
import { useI18n } from "./i18n";
import {
  workflowNodeTypes,
  type WorkflowCanvasNode,
} from "./workflow-canvas-node";

export {
  workflowNodeLabel,
  WORKFLOW_NODE_ICONS,
  type WorkflowCanvasNode,
  type WorkflowCanvasNodeData,
  type WorkflowNodeType,
} from "./workflow-canvas-node";

const WORKFLOW_NODE_WIDTH = 188;
const WORKFLOW_NODE_HEIGHT = 80;

export function layoutWorkflowGraph(
  nodes: WorkflowCanvasNode[],
  edges: Edge[],
): WorkflowCanvasNode[] {
  const graph = new dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: "LR",
    ranksep: 92,
    nodesep: 80,
    marginx: 28,
    marginy: 28,
  });
  nodes.forEach((node) =>
    graph.setNode(node.id, {
      width: WORKFLOW_NODE_WIDTH,
      height: WORKFLOW_NODE_HEIGHT,
    }),
  );
  const branchOrder = (edge: Edge) =>
    edge.data?.branch === "rejected" || edge.data?.branch === "false"
      ? 0
      : edge.data?.branch === "approved" || edge.data?.branch === "true"
        ? 1
        : 2;
  [...edges]
    .sort((left, right) => branchOrder(left) - branchOrder(right))
    .forEach((edge) => graph.setEdge(edge.source, edge.target));
  dagre.layout(graph);
  return nodes.map((node) => {
    const position = graph.node(node.id);
    return {
      ...node,
      type: "workflowNode",
      position: {
        x: position.x - WORKFLOW_NODE_WIDTH / 2,
        y: position.y - WORKFLOW_NODE_HEIGHT / 2,
      },
    };
  });
}

export function workflowCanvasEdge(edge: Edge): Edge {
  const branch =
    typeof edge.data?.branch === "string"
      ? edge.data.branch
      : typeof edge.label === "string"
        ? edge.label
        : "";
  const approved = branch === "approved" || branch === "true";
  const rejected = branch === "rejected" || branch === "false";
  const stroke = approved
    ? "#16a34a"
    : rejected
      ? "#dc2626"
      : "hsl(var(--muted-foreground))";
  return {
    ...edge,
    type: "smoothstep",
    label: branch || edge.label,
    labelStyle: {
      fontSize: 10,
      fontWeight: 700,
      fill: approved
        ? "#15803d"
        : rejected
          ? "#b91c1c"
          : "hsl(var(--foreground))",
    },
    labelBgStyle: {
      fill: "hsl(var(--popover))",
      fillOpacity: 1,
      stroke,
      strokeWidth: 0.7,
    },
    labelBgPadding: [7, 4],
    labelBgBorderRadius: 8,
    style: { strokeWidth: branch ? 2.2 : 1.8, stroke },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: stroke,
      width: 16,
      height: 16,
    },
  };
}

export function WorkflowDesignerField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

export function WorkflowDesignerCanvas({
  nodes,
  edges,
  onNodesChange,
  onSwitchBranch,
  onEdgesChange,
  onConnect,
  onSelectNode,
  onOrganize,
  onAddAction,
  onFlowReady,
  readOnly = false,
}: {
  nodes: WorkflowCanvasNode[];
  edges: Edge[];
  onNodesChange: OnNodesChange<WorkflowCanvasNode>;
  onSwitchBranch: (source: string) => void;
  onEdgesChange: OnEdgesChange<Edge>;
  onConnect: (connection: Connection) => void;
  onSelectNode: (nodeID: string) => void;
  onOrganize: () => void;
  onAddAction: () => void;
  onFlowReady?: (instance: ReactFlowInstance<WorkflowCanvasNode, Edge>) => void;
  readOnly?: boolean;
}) {
  const { t } = useI18n();
  const flowInstance = useRef<ReactFlowInstance<
    WorkflowCanvasNode,
    Edge
  > | null>(null);
  return (
    <main className="flex min-h-0 min-w-0 flex-col">
      <div className="flex items-center justify-between border-b bg-background px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="outline" className="font-mono">
            {t("workflow.designer.nodesCount", { count: nodes.length })}
          </Badge>
          <Badge variant="outline" className="font-mono">
            {t("workflow.designer.edgesCount", { count: edges.length })}
          </Badge>
          {readOnly ? (
            <Badge variant="secondary">
              {t("workflow.lifecycle.readOnlyPublished")}
            </Badge>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {!readOnly ? (
            <Button size="sm" variant="outline" onClick={onOrganize}>
              <LayoutGrid data-icon="inline-start" />
              {t("workflow.designer.organize")}
            </Button>
          ) : null}
          <Button
            size="icon-sm"
            variant="outline"
            aria-label={t("workflow.designer.fitView")}
            onClick={() =>
              void flowInstance.current?.fitView({
                padding: 0.18,
                duration: 220,
              })
            }
          >
            <Maximize2 />
          </Button>
          {!readOnly ? (
            <Button size="sm" variant="outline" onClick={onAddAction}>
              <Plus data-icon="inline-start" />
              {t("workflow.designer.node.approval")}
            </Button>
          ) : null}
        </div>
      </div>
      <div className="min-h-0 flex-1 p-3 flex flex-col gap-1">
        <p className="text-xs text-muted-foreground">
          从触发节点拖出多条线可并行审批。点击条件连线切换 true（是）/
          false（否），选中后按 Delete 删除。
        </p>
        <div className="min-h-0 flex-1 overflow-hidden rounded-md border bg-background shadow-xs">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={workflowNodeTypes}
            onInit={(instance) => {
              flowInstance.current = instance;
              onFlowReady?.(instance);
            }}
            onNodesChange={onNodesChange}
            onEdgeClick={
              readOnly ? undefined : (_, edge) => onSwitchBranch(edge.source)
            }
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={
              readOnly ? undefined : (_, node) => onSelectNode(node.id)
            }
            nodesDraggable={!readOnly}
            nodesConnectable={!readOnly}
            edgesReconnectable={!readOnly}
            elementsSelectable={!readOnly}
            deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
            fitView
            fitViewOptions={{ padding: 0.18, minZoom: 0.45, maxZoom: 1 }}
            minZoom={0.3}
            maxZoom={1.5}
            defaultEdgeOptions={{ type: "smoothstep" }}
          >
            <Background gap={20} size={1} color="hsl(var(--border))" />
            <MiniMap
              pannable
              zoomable
              nodeStrokeWidth={3}
              className="!h-24 !w-36 !rounded-lg !border !bg-background/95 !shadow-sm"
            />
            <Controls />
          </ReactFlow>
        </div>
      </div>
    </main>
  );
}
