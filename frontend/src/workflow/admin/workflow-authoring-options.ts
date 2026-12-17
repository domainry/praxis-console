import { authoringEnumValues, authoringParameter, type RuntimeAuthoringCapabilityContract } from './api'

export class WorkflowAuthoringOptions {
  readonly contract: RuntimeAuthoringCapabilityContract
  readonly nodeTypes: string[]
  readonly triggerTypes: string[]
  readonly conditionTypes: string[]
  readonly resolverTypes: string[]
  readonly approvalModes: string[]
  readonly resolverModes: string[]
  readonly emptyAssigneePolicies: string[]
  readonly actionErrorPolicies: string[]

  constructor(contract: RuntimeAuthoringCapabilityContract) {
    this.contract = contract
    this.nodeTypes = this.values('workflow.graph_v2', 'node_type')
    this.triggerTypes = this.values('workflow.trigger_contract', 'type')
    this.conditionTypes = this.values('workflow.condition_contract', 'type')
    this.resolverTypes = this.values('workflow.assignee_resolver', 'type')
    this.approvalModes = this.values('workflow.node.approval', 'mode')
    this.resolverModes = this.values('workflow.node.approval', 'resolver_mode')
    this.emptyAssigneePolicies = this.values('workflow.node.approval', 'empty_assignee_policy')
    this.actionErrorPolicies = this.values('workflow.node.action', 'on_error')
  }

  defaultValue(capabilityKey: string, parameterKey: string, fallback: string) {
    const value = authoringParameter(this.contract, capabilityKey, parameterKey)?.default
    return typeof value === 'string' && value ? value : fallback
  }

  compatibilityGaps(developedNodeTypes: readonly string[], developedResolverTypes: readonly string[] = []) {
    const developed = new Set(developedNodeTypes)
    const gaps = this.nodeTypes.filter((type) => !developed.has(type)).map((type) => `node_type:${type}`)
    const resolverSupport = new Set(developedResolverTypes)
    gaps.push(...this.resolverTypes.filter((type) => developedResolverTypes.length > 0 && !resolverSupport.has(type)).map((type) => `resolver_type:${type}`))
    for (const [key, values] of Object.entries({
      trigger_type: this.triggerTypes,
      condition_type: this.conditionTypes,
      resolver_type: this.resolverTypes,
      approval_mode: this.approvalModes,
      resolver_mode: this.resolverModes,
      empty_assignee_policy: this.emptyAssigneePolicies,
      action_error_policy: this.actionErrorPolicies,
    })) if (!values.length) gaps.push(key)
    return gaps
  }

  private values(capabilityKey: string, parameterKey: string) {
    return authoringEnumValues(this.contract, capabilityKey, parameterKey)
  }
}
