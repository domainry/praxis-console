import { Plus, Trash2 } from 'lucide-react'
import { Button, Field, FieldGroup, FieldLabel, Input, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from './ui'
import type { RuntimeObjectField } from './api'
import type { OrgUser, Role } from './api'
import { useI18n } from './i18n'

type ResolverConfig = { type: string; priority: number; user_ids: string[]; role_key: string; field: string; user_field: string }

const emptyResolver = (priority: number, resolverTypes: string[]): ResolverConfig => ({ type: resolverTypes.includes('manager_of') ? 'manager_of' : resolverTypes[0] ?? '', priority, user_ids: [], role_key: '', field: '', user_field: '' })

export function WorkflowAssigneeFields({ config, fields, users, roles, resolverTypes, advanced = false, onChange }: {
  config: Record<string, unknown>; fields: RuntimeObjectField[]; users: OrgUser[]; roles: Role[]; resolverTypes: string[]; advanced?: boolean; onChange: (patch: Record<string, unknown>) => void
}) {
  const { t } = useI18n()
  const resolvers = (Array.isArray(config.resolvers) ? config.resolvers : [emptyResolver(1, resolverTypes)]) as ResolverConfig[]
  const update = (index: number, patch: Partial<ResolverConfig>) => onChange({ resolvers: resolvers.map((resolver, current) => current === index ? { ...resolver, ...patch } : resolver) })
  return <FieldGroup>
    {resolvers.map((resolver, index) => <div key={`${index}-${resolver.type}`} className='space-y-3 rounded-md border p-3'>
      <div className='flex items-center justify-between gap-2'><FieldLabel>#{index + 1}</FieldLabel>{resolvers.length > 1 ? <Button type='button' variant='ghost' size='icon' aria-label={t('workflow.designer.resolver.remove')} onClick={() => onChange({ resolvers: resolvers.filter((_, current) => current !== index) })}><Trash2 className='size-4' /></Button> : null}</div>
      {advanced ? <Field><FieldLabel>{t('workflow.designer.resolver.priority')}</FieldLabel><Input type='number' min={1} value={resolver.priority || index + 1} onChange={(event) => update(index, { priority: Number(event.target.value) || index + 1 })} /></Field> : null}
      <Field><FieldLabel>{t('workflow.designer.assigneeStrategy')}</FieldLabel><Select value={resolver.type} onValueChange={(type) => update(index, { ...emptyResolver(resolver.priority || index + 1, resolverTypes), type, user_field: "employee_user" })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>
        {resolverTypes.map((type) => <SelectItem key={type} value={type}>{type === 'manager_of' || type === 'manager' ? t('workflow.designer.resolver.managerOf') : type === 'initiator_manager' ? t('workflow.designer.resolver.initiatorManager') : type === 'record_field' ? t('workflow.designer.resolver.recordField') : type === 'role' ? t('workflow.designer.resolver.role') : type === 'users' ? t('workflow.designer.resolver.users') : type}</SelectItem>)}
      </SelectGroup></SelectContent></Select></Field>
      {resolver.type === 'manager_of' || resolver.type === 'manager' ? <WorkflowFieldSelect label={t('workflow.designer.resolver.userField')} value={resolver.user_field} fields={fields} onChange={(user_field) => update(index, { user_field })} /> : null}
      {resolver.type === 'record_field' ? <WorkflowFieldSelect label={t('workflow.designer.resolver.recordField')} value={resolver.field} fields={fields} onChange={(field) => update(index, { field })} /> : null}
      {resolver.type === 'role' ? <Field><FieldLabel>{t('workflow.designer.resolver.role')}</FieldLabel><Select value={resolver.role_key} onValueChange={(role_key) => update(index, { role_key })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>{roles.map((role) => <SelectItem key={role.id} value={role.code}>{role.name}</SelectItem>)}</SelectGroup></SelectContent></Select></Field> : null}
      {resolver.type === 'users' ? <Field><FieldLabel>{t('workflow.designer.resolver.users')}</FieldLabel><Select value={resolver.user_ids?.[0] || ''} onValueChange={(userID) => update(index, { user_ids: [userID] })}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>{users.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}</SelectGroup></SelectContent></Select></Field> : null}
    </div>)}
    {advanced ? <Button type='button' variant='outline' onClick={() => onChange({ resolvers: [...resolvers, emptyResolver(resolvers.length + 1, resolverTypes)] })}><Plus className='mr-2 size-4' />{t('workflow.designer.resolver.add')}</Button> : null}
  </FieldGroup>
}

function WorkflowFieldSelect({ label, value, fields, onChange }: { label: string; value: string; fields: RuntimeObjectField[]; onChange: (value: string) => void }) {
  return <Field><FieldLabel>{label}</FieldLabel><Select value={value} onValueChange={onChange}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>{fields.filter((field) => field.type === 'user' || field.type === 'text').map((field) => <SelectItem key={field.key} value={field.key}>{field.label || field.name || field.key}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>
}
