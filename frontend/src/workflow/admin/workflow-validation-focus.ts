import type { Edge } from '@xyflow/react'
import type { WorkflowValidationIssue } from './api'
import type { WorkflowCanvasNode } from './workflow-designer-canvas'

export class WorkflowDesignerValidationError extends Error {
  constructor(readonly issue: WorkflowValidationIssue) {
    super(issue.message || issue.code)
    this.name = 'WorkflowDesignerValidationError'
  }
}

export function workflowValidationIssue(error: unknown) {
  return error instanceof WorkflowDesignerValidationError ? error.issue : undefined
}

export function workflowValidationNodeID(issue: WorkflowValidationIssue, nodes: WorkflowCanvasNode[], edges: Edge[]) {
  if (issue.node_id && nodes.some((node) => node.id === issue.node_id)) return issue.node_id
  const pathNodeID = issue.field_path.match(/^graph\.nodes\[([^\]]+)\]/)?.[1]
  if (pathNodeID && nodes.some((node) => node.id === pathNodeID)) return pathNodeID
  const edgeID = issue.edge_id ?? issue.field_path.match(/^graph\.edges\[([^\]]+)\]/)?.[1]
  const edge = edges.find((candidate) => candidate.id === edgeID)
  if (edge && nodes.some((node) => node.id === edge.source)) return edge.source
  if (issue.field_path.startsWith('trigger')) return nodes.find((node) => node.data.kind === 'trigger')?.id
  return undefined
}
