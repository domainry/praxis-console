import { DateField } from "../components/DateField";
import { ConfirmButton } from "../components/ConfirmButton";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { Checkbox } from "../components/ui/checkbox";
import { ChoiceInput } from "../components/ResourceChoice";
import { useState } from "react";
import {
  active,
  type Change,
  type Plan,
  type Person,
  type Org,
  type Repo,
} from "./projectDelivery";
import { hostStatus } from "./ProjectHosts";

export function RepositoryAccess({
  plan,
  people,
  orgs,
  repos,
  entry,
  target,
  users,
  save,
}: {
  plan: Plan;
  people: Person[];
  orgs: Org[];
  repos: Repo[];
  entry: string;
  target?: string;
  users?: string[];
  save: (changes: Change[]) => Promise<boolean>;
}) {
  const fixed = entry === "仓库权限",
    department = entry === "部门授权",
    batch = entry === "批量分配";
  const [org, byDepartment] = useState(department);
  const [subject, choose] = useState(fixed ? "" : (target ?? ""));
  const [members, pick] = useState(users ?? []);
  const [ids, select] = useState<string[]>(fixed && target ? [target] : []);
  const [write, allow] = useState(false);
  const [until, expires] = useState("");
  const [reason, why] = useState("");
  const [filter, search] = useState("");
  const targets = batch
    ? people.filter((p) => members.includes(p.user_id)).map((p) => p.user_id)
    : subject
      ? [subject]
      : [];
  const selected = repos.filter((r) => ids.includes(r.ID));
  const writable =
    selected.length > 0 && selected.every((r) => r.Access === "read_write");
  const subjectName = (id: string, isOrg: boolean) =>
    isOrg
      ? (orgs.find((o) => o.organization_unit_id === id)?.name ?? "未找到部门")
      : (people.find((p) => p.user_id === id)?.name ?? "未找到成员");
  const rules = [
    ...plan.Seats.map((s) => ({ ...s, id: s.User, org: false })),
    ...(plan.Departments ?? []).map((d) => ({ ...d, id: d.Org, org: true })),
  ]
    .filter(
      (s) =>
        active(s.Until) && (fixed || (s.org === org && targets.includes(s.id))),
    )
    .flatMap((s) =>
      (plan.Packages.find((p) => p.Name === s.Package)?.Repos ?? [])
        .filter((r) => !fixed || r.ID === target)
        .map((r) => ({ ...s, r })),
    );
  const toggle = (values: string[], id: string) =>
    values.includes(id) ? values.filter((v) => v !== id) : [...values, id];
  const valid =
    targets.length > 0 &&
    selected.length > 0 &&
    selected.length <= 50 &&
    reason.trim().length >= 3 &&
    (!until || active(until));
  return (
    <>
      {fixed ? (
        <div className="pj-grid">
          <label>
            授权对象
            <Select
              value={org ? "org" : "member"}
              onChange={(e) => {
                byDepartment(e.target.value === "org");
                choose("");
              }}
            >
              <option value="member">成员</option>
              <option value="org">部门</option>
            </Select>
          </label>
          <label>
            {org ? "选择部门" : "选择成员"}
            <ChoiceInput
              locale="zh-CN"
              config={{
                label: org ? "选择部门" : "选择成员",
                value: subject,
                onPick: choose,
                placeholder: org ? "搜索部门" : "搜索姓名或邮箱",
                options: org
                  ? orgs
                      .filter((o) => o.status === "active")
                      .map((o) => ({
                        value: o.organization_unit_id,
                        label: o.name,
                      }))
                  : people.map((p) => ({
                      value: p.user_id,
                      label: p.name,
                      detail: p.email,
                    })),
              }}
            />
          </label>
        </div>
      ) : (
        <>
          {batch ? (
            <details open={!users?.length}>
              <summary>已选 {targets.length} 名成员</summary>
              <div className="access-list">
                {people.map((p) => (
                  <label key={p.user_id}>
                    <Checkbox
                      checked={members.includes(p.user_id)}
                      onChange={() => pick(toggle(members, p.user_id))}
                    />
                    {p.name} · {p.email}
                  </label>
                ))}
              </div>
            </details>
          ) : (
            <h2>{subjectName(subject, org)}</h2>
          )}
          <label>
            选择仓库 · 已选 {ids.length} 个
            <Input
              type="search"
              placeholder="搜索仓库"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="access-list">
            {repos
              .filter((r) =>
                r.Path.toLowerCase().includes(filter.toLowerCase()),
              )
              .map((r) => (
                <label key={r.ID}>
                  <Checkbox
                    checked={ids.includes(r.ID)}
                    onChange={() => {
                      select(toggle(ids, r.ID));
                      allow(false);
                    }}
                  />
                  {r.Path}
                </label>
              ))}
          </div>
        </>
      )}
      <div className="pj-grid">
        <label>
          访问权限
          <Select
            value={write && writable ? "read_write" : "read_only"}
            onChange={(e) => allow(e.target.value === "read_write")}
          >
            <option value="read_only">只读</option>
            <option value="read_write" disabled={!writable}>
              读写
            </option>
          </Select>
        </label>
        <label>
          有效期至（留空长期有效）
          <DateField
            mode="datetime-local"
            value={until}
            onPick={expires}
            label="有效期至"
          />
        </label>
      </div>
      <p>
        {org ? "直属部门成员自动获得权限，离开部门后失去此来源的权限。" : ""}
        首次授权后，未获得授权的成员将无法访问该仓库。Git
        平台的权限限制仍然生效。
      </p>
      <label>
        授权原因
        <Input
          value={reason}
          maxLength={150}
          onChange={(e) => why(e.target.value)}
          placeholder="至少填写 3 个字"
        />
      </label>
      <ConfirmButton
        className="pj-main"
        disabled={!valid}
        message={
          "确认将 " +
          selected.map((r) => r.Path).join("、") +
          " 的" +
          (write && writable ? "读写" : "只读") +
          "权限授予 " +
          targets.map((id) => subjectName(id, org)).join("、") +
          "？这将替换原有的直接授权。"
        }
        onConfirm={() => {
          void save(
            targets.map((id) => ({
              action: "grant_repository",
              ...(org ? { source: id } : { user: id }),
              repos: selected.map((r) => ({
                id: r.ID,
                access: write && writable ? "read_write" : "read_only",
              })),
              reason,
              until: until ? new Date(until).toISOString() : undefined,
            })),
          ).then((ok) => {
            if (ok) {
              why("");
              expires("");
              allow(false);
              if (!fixed) select([]);
            }
          });
        }}
      >
        保存权限
      </ConfirmButton>
      <h2>已授权</h2>
      {!rules.length && <p>暂无直接授权。</p>}
      {rules.map((s, i) => (
        <div className="pj-row" key={i}>
          <div>
            <b>
              {s.org ? "部门" : "成员"} · {subjectName(s.id, s.org)}
            </b>
            <p>
              {s.r.Path} · {s.r.Access === "read_write" ? "读写" : "只读"} ·{" "}
              {s.Until ? new Date(s.Until).toLocaleString() : "长期"}
            </p>
          </div>
          <ConfirmButton
            message={
              "确认收回 " +
              subjectName(s.id, s.org) +
              " 对 " +
              s.r.Path +
              " 的直接授权？通过其他途径获得的权限仍会保留。"
            }
            onConfirm={() => {
              void save([
                {
                  action: "revoke_repository",
                  ...(s.org ? { source: s.id } : { user: s.id }),
                  repos: [{ id: s.r.ID, access: "read_only" }],
                  reason: "管理员撤销直接仓库权限",
                },
              ]);
            }}
          >
            收回
          </ConfirmButton>
        </div>
      ))}
    </>
  );
}

export function MemberPlacement({
  plan,
  user,
  name,
  save,
}: {
  plan: Plan;
  user: string;
  name: string;
  save: (c: Change) => Promise<boolean>;
}) {
  const [auto, setAuto] = useState(!plan.Placements?.[user]?.length);
  const [ids, set] = useState(plan.Placements?.[user]?.map((n) => n.id) ?? []);
  const [why, reason] = useState("");
  const machine = plan.Machines?.[user];
  return (
    <>
      <h2>{name}</h2>
      <p>
        {machine
          ? "当前开发机 · " +
            machine.Host +
            " · " +
            machine.CPU +
            " 核 / " +
            machine.MemoryBytes / 2 ** 30 +
            " GiB。修改分配规则不会迁移已有开发机。"
          : "首次启动开发环境时，系统将为该成员分配一台开发机。"}
      </p>
      <label>
        分配方式
        <Select
          value={auto ? "auto" : "pick"}
          onChange={(e) => setAuto(e.target.value === "auto")}
        >
          <option value="auto">自动选择可用主机</option>
          <option value="pick">指定可用主机</option>
        </Select>
      </label>
      {!auto &&
        (plan.Nodes ?? []).map((n) => (
          <label key={n.ID}>
            <Checkbox
              checked={ids.includes(n.ID)}
              disabled={!!n.Blocker && !ids.includes(n.ID)}
              onChange={() =>
                set(
                  ids.includes(n.ID)
                    ? ids.filter((id) => id !== n.ID)
                    : [...ids, n.ID],
                )
              }
            />
            {n.Name} · {hostStatus(n)}
          </label>
        ))}
      <label>
        变更原因
        <Input
          value={why}
          onChange={(e) => reason(e.target.value)}
          placeholder="至少填写 3 个字"
          maxLength={150}
        />
      </label>
      <Button
        unstyled
        className="pj-main"
        disabled={
          why.trim().length < 3 ||
          (!auto &&
            (!ids.length ||
              ids.some(
                (id) => !plan.Nodes?.some((n) => n.ID === id && !n.Blocker),
              )))
        }
        onClick={() =>
          void save({
            user,
            action: auto ? "auto_placement" : "placement",
            nodes: auto ? undefined : ids.map((id) => ({ id })),
            reason: why,
          }).then((ok) => {
            if (ok) reason("");
          })
        }
      >
        保存分配规则
      </Button>
    </>
  );
}
