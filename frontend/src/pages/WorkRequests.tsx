import { ConfirmButton } from "../components/ConfirmButton";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { createPortal } from "react-dom";
import { AccessibleDialog } from "../components/AccessibleDialog";
import type { IdentitySession } from "../auth-client";
import type { ConsoleSourceModule } from "../modules/contracts";
import { useState, useEffect, useMemo } from "react";
import {
  active,
  type Plan,
  type Ticket,
  delivery,
  type Change,
} from "./projectDelivery";
import { workAccess } from "./workAccess";

type API = ReturnType<typeof delivery>;
const states: Record<string, string> = {
  pending: "待审批",
  approved: "已批准",
  applying: "调整中，等待开发机就绪",
  cancelled: "已撤回",
  rejected: "已驳回",
  revoked: "已收回",
  expired: "已到期",
  completed: "已完成",
  credited: "已到账",
};
export function requestTitle(t: Ticket) {
  if (t.Cloud)
    return (
      "申请云开发机 · " +
      t.Environment?.Name +
      " · " +
      t.CPU +
      " 核 / " +
      t.MemoryGiB +
      " GiB 内存 / " +
      Number(t.VolumeBytes) / 2 ** 30 +
      " GiB 磁盘" +
      (t.PIDLimit ? ` / 最多 ${t.PIDLimit} 个进程` : "")
    );
  if (t.CPU) return "资源调整 · " + t.CPU + " 核 / " + t.MemoryGiB + " GiB";
  return (
    (t.Package
      ? "仓库权限"
      : t.Access === "read_write"
        ? "仓库读写"
        : "仓库只读") +
    (t.Permanent ? " · 永久" : t.Days ? " · " + t.Days + " 天" : "")
  );
}
function state(t: Ticket) {
  return t.State === "approved" && !active(t.Until) ? "expired" : t.State;
}
const requestFilters = {
  all: "全部申请",
  pending: states.pending,
  approved: states.approved,
  rejected: states.rejected,
  expired: states.expired,
  quota: "额度申请",
};
type RequestFilter = keyof typeof requestFilters;

function QuotaHistory({
  api,
  version,
  status,
  empty = "暂无额度申请。",
}: {
  api: API;
  version: number | Plan;
  status?: string;
  empty?: string | null;
}) {
  const [page, go] = useState(1);
  const [data, set] = useState<Awaited<ReturnType<API["topups"]>>>();
  const [err, fail] = useState(false);
  useEffect(() => {
    let live = true;
    set(undefined);
    fail(false);
    api.topups(page, status).then(
      (d) => {
        if (live) set(d);
      },
      () => {
        if (live) fail(true);
      },
    );
    return () => {
      live = false;
    };
  }, [page, api, version, status]);
  if (err) return <p role="alert">额度记录读取失败，请刷新重试。</p>;
  if (!data) return <p>正在读取额度记录…</p>;
  return (
    <>
      {!data.items?.length && empty && <p>{empty}</p>}
      {data.items?.map((t) => (
        <div key={t.request_id} className="pj-row">
          <div>
            <b>
              {t.target_period} · 追加{" "}
              {t.requested_delta_units.toLocaleString()} 额度
            </b>
            <p>{t.reason}</p>
            {t.review_note && <p>审批意见 · {t.review_note}</p>}
          </div>
          {states[t.status] ?? "处理中"}
        </div>
      ))}
      {data.total > 20 && (
        <div className="pj-bar">
          <Button unstyled disabled={page === 1} onClick={() => go(page - 1)}>
            上一页
          </Button>
          第 {page} 页
          <Button
            unstyled
            disabled={page * 20 >= data.total}
            onClick={() => go(page + 1)}
          >
            下一页
          </Button>
        </div>
      )}
    </>
  );
}

export function WorkRequests({
  plan,
  me,
  api,
  submit,
  quota,
  canApply,
  quotaOnly,
  context,
}: {
  context?: {
    kind: "repo" | "quota" | "upgrade" | "cloud";
    repo?: string;
    close: () => void;
    error: string;
    busy: boolean;
    title: string;
  };
  canApply: boolean;
  quotaOnly: boolean;
  plan: Plan;
  me: string;
  api: API;
  submit: (c: Change & { amount?: number }) => Promise<boolean>;
  quota: boolean;
}) {
  const { effective, catalog } = workAccess(plan, me);
  const machine = plan.Machines?.[me];
  const history = plan.Requests.filter((t) => t.User === me).reverse();
  const kind = context?.kind;
  const profiles = plan.CloudCatalog?.Profiles ?? [];
  const environments = plan.CloudCatalog?.Environments ?? [];
  const [profile, setProfile] = useState(profiles[0]?.ExecutionProfile ?? "");
  const [environment, setEnvironment] = useState(environments[0]?.ID ?? "");
  const [filter, select] = useState<RequestFilter>(quotaOnly ? "quota" : "all");
  const [reason, why] = useState("");
  const [days, duration] = useState(1);
  const [repo, pick] = useState(context?.repo ?? "");
  const [write, edit] = useState(false);

  const [cpu, cores] = useState(machine?.CPU ?? 1);
  const [memory, ram] = useState(
    Math.ceil((machine?.MemoryBytes ?? 0) / 2 ** 30),
  );
  const [amount, units] = useState(0);
  const current = effective.get(repo);
  const writable = catalog.get(repo)?.Access === "read_write";
  const upgrade =
    machine &&
    !history.some((t) => t.CPU && ["pending", "approved", "applying"].includes(t.State));
  const showQuota = quota && filter !== "expired";
  const list = history.filter((t) => filter === "all" || state(t) === filter);
  const access = current || write ? "read_write" : "read_only";
  const valid =
    kind === "repo"
      ? catalog.has(repo) &&
        (!current || (current.Access !== "read_write" && writable)) &&
        (!write || writable) &&
        !history.some((t) => t.Repo === repo && t.State === "pending")
      : kind === "upgrade"
        ? upgrade &&
          Number.isInteger(cpu) &&
          Number.isInteger(memory) &&
          cpu >= machine.CPU &&
          cpu <= 64 &&
          memory * 2 ** 30 >= machine.MemoryBytes &&
          memory <= 512 &&
          (cpu > machine.CPU || memory * 2 ** 30 > machine.MemoryBytes)
        : kind === "cloud"
          ? !machine &&
            profiles.some((p) => p.ExecutionProfile === profile) &&
            environments.some((e) => e.ID === environment)
          : Number.isSafeInteger(amount) && amount > 0;
  return (
    <>
      {context ? (
        <>
          <div className="request-body">
            <h2>{context.title}</h2>
            {kind === "cloud" && (
              <>
                <label>
                  资源规格
                  <Select
                    value={profile}
                    onChange={(e) => setProfile(e.target.value)}
                  >
                    {profiles.map((p) => (
                      <option
                        key={p.ExecutionProfile}
                        value={p.ExecutionProfile}
                      >
                        {p.CPU} 核 / {p.MemoryBytes / 2 ** 30} GiB 内存 /{" "}
                        {p.VolumeBytes / 2 ** 30} GiB 磁盘
                        {p.PIDLimit && ` / 最多 ${p.PIDLimit} 个进程`}
                      </option>
                    ))}
                  </Select>
                </label>
                <label>
                  开发环境
                  <Select
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value)}
                  >
                    {environments.map((e) => (
                      <option key={e.ID} value={e.ID}>
                        {e.Name}
                      </option>
                    ))}
                  </Select>
                </label>
                <p>
                  {profiles.length && environments.length
                    ? "审批通过后自动创建容器并初始化所选环境，可在「我的开发机」查看进度。"
                    : "暂无可用配置，请联系管理员。"}
                </p>
              </>
            )}
            {kind === "repo" && (
              <>
                <label>
                  代码仓库
                  <Select
                    disabled={!!context?.repo}
                    value={repo}
                    onChange={(e) => {
                      pick(e.target.value);
                      edit(false);
                    }}
                  >
                    <option value="">选择仓库</option>
                    {[...catalog.values()].map((r) => {
                      const grant = effective.get(r.ID);
                      const flag = history.some(
                        (t) => t.Repo === r.ID && t.State === "pending",
                      )
                        ? "待审批"
                        : grant?.Access === "read_write"
                          ? "已有读写权限"
                          : grant && r.Access !== "read_write"
                            ? "已有只读权限"
                            : "";
                      return (
                        <option key={r.ID} disabled={!!flag} value={r.ID}>
                          {r.Path} {flag}
                        </option>
                      );
                    })}
                  </Select>
                </label>
                <label>
                  访问权限
                  <Select
                    value={access}
                    onChange={(e) => edit(e.target.value === "read_write")}
                  >
                    <option value="read_only" disabled={!!current}>
                      只读
                    </option>
                    <option value="read_write" disabled={!writable}>
                      读写
                    </option>
                  </Select>
                </label>
                <p>
                  {current
                    ? "当前已有只读权限，可申请读写权限。"
                    : "仅开放写入的仓库可申请读写。"}
                  批准后仍受 Git 平台权限限制。
                </p>
              </>
            )}
            {kind === "repo" && (
              <label>
                有效期
                <Select
                  value={String(days)}
                  onChange={(e) => duration(Number(e.target.value))}
                >
                  {[1, 7, 30].map((d) => (
                    <option key={d} value={d}>
                      批准后 {d} 天
                    </option>
                  ))}
                  <option value={0}>永久</option>
                </Select>
              </label>
            )}
            {kind === "upgrade" && machine && (
              <>
                <p>
                  当前 {machine.CPU} 核 / {machine.MemoryBytes / 2 ** 30}{" "}
                  GiB。批准后由运维调整，系统核对实际配置后才能标为完成。
                </p>
                <div className="pj-grid">
                  <label>
                    目标核数
                    <Input
                      type="number"
                      min={machine.CPU}
                      max={64}
                      value={cpu || ""}
                      onChange={(e) => cores(+e.target.value)}
                    />
                  </label>
                  <label>
                    目标内存（GiB）
                    <Input
                      type="number"
                      min={Math.ceil(machine.MemoryBytes / 2 ** 30)}
                      max={512}
                      value={memory || ""}
                      onChange={(e) => ram(+e.target.value)}
                    />
                  </label>
                </div>
              </>
            )}
            {kind === "quota" && (
              <label>
                本月追加个人额度
                <Input
                  type="number"
                  min="1"
                  value={amount || ""}
                  onChange={(e) => units(+e.target.value)}
                />
              </label>
            )}
            <label>
              申请原因
              <Input
                placeholder="至少填写 3 个字"
                maxLength={150}
                value={reason}
                onChange={(e) => why(e.target.value)}
              />
            </label>
            {context?.error && (
              <p role="alert" className="pj-error">
                {context.error}
              </p>
            )}
          </div>
          <div className="request-footer">
            {context && (
              <Button unstyled disabled={context.busy} onClick={context.close}>
                取消
              </Button>
            )}
            <Button
              unstyled
              className="pj-main"
              disabled={context?.busy || !valid || reason.trim().length < 3}
              onClick={() =>
                void submit({
                  action:
                    kind === "quota"
                      ? "quota"
                      : kind === "upgrade"
                        ? "request_upgrade"
                        : kind === "cloud"
                          ? "request_cloud"
                          : "request",
                  reason,
                  ...(kind === "quota"
                    ? { amount }
                    : kind === "upgrade"
                      ? { cpu, memory_gib: memory }
                      : kind === "cloud"
                        ? { profile, environment }
                        : {
                            source: repo,
                            access,
                            ...(days === 0 ? { permanent: true } : { days }),
                          }),
                })
              }
            >
              提交申请
            </Button>
          </div>
        </>
      ) : (
        <>
          {!quotaOnly && (
            <nav className="request-tabs" aria-label="申请筛选">
              {(Object.keys(requestFilters) as RequestFilter[]).map((k) =>
                k === "quota" && !quota ? null : (
                  <Button
                    unstyled
                    key={k}
                    aria-pressed={filter === k}
                    onClick={() => select(k)}
                  >
                    {requestFilters[k]}
                  </Button>
                ),
              )}
            </nav>
          )}
          {!list.length && !showQuota && <p>暂无符合条件的申请。</p>}
          {list.map((t) => (
            <div key={t.ID} className="pj-row">
              <div>
                <b>
                  {t.Package
                    ? plan.Packages.find((g) => g.Name === t.Package)
                        ?.Repos.map((r) => r.Path)
                        .join("、")
                    : catalog.get(t.Repo)?.Path}{" "}
                  {requestTitle(t)}
                </b>
                <p>
                  {t.Reason}
                  {t.Until &&
                    " · 到期 " + new Date(t.Until).toLocaleString("zh-CN")}
                </p>
                {t.Decision && <p>处理意见 · {t.Decision}</p>}
              </div>
              <b>
                {!t.Cloud && t.CPU && t.State === "approved"
                  ? "已批准，等待停机和资源分配"
                  : states[state(t)]}
              </b>
              {canApply && t.State === "pending" && (
                <ConfirmButton
                  message="确认撤回这条申请？"
                  onConfirm={() => {
                    void submit({
                      action: "cancel",
                      source: t.ID,
                      reason: "申请人主动撤回",
                    });
                  }}
                >
                  撤回
                </ConfirmButton>
              )}
            </div>
          ))}
          {showQuota && (
            <QuotaHistory
              key={filter}
              api={api}
              version={plan}
              status={
                filter === "all" || filter === "quota" ? undefined : filter
              }
              empty={
                list.length
                  ? null
                  : filter === "quota"
                    ? "暂无额度申请。"
                    : "暂无符合条件的申请。"
              }
            />
          )}
        </>
      )}
    </>
  );
}

const empty: Plan = {
  Packages: [],
  Seats: [],
  Requests: [],
  Exits: [],
  Admin: false,
  Revision: 0,
};
export function RequestButton({
  historySlot,
  openHistory,
  kind,
  repo,
  plan = empty,
  session,
  modules,
  done,
}: {
  historySlot?: HTMLDivElement | null;
  openHistory?: () => void;
  kind: "repo" | "quota" | "upgrade" | "cloud";
  repo?: string;
  plan?: Plan;
  session: IdentitySession;
  modules: ConsoleSourceModule[];
  done?: (next: Plan) => void;
}) {
  const [opened, show] = useState(false),
    [busy, lock] = useState(false),
    [error, fail] = useState(""),
    [version, bump] = useState(0);
  const ctrl = useMemo(() => new AbortController(), [session, modules]);
  const api = useMemo(
    () => delivery(session, modules, ctrl.signal, true),
    [session, modules, ctrl],
  );
  useEffect(() => {
    let live = true;
    let mounted = false;
    queueMicrotask(() => {
      if (live) mounted = true;
    });
    return () => {
      live = false;
      if (mounted) ctrl.abort();
    };
  }, [ctrl]);
  const title =
    kind === "quota"
      ? "申请追加额度"
      : kind === "upgrade"
        ? "资源调整"
        : kind === "cloud"
          ? "申请云开发机"
          : repo
            ? "申请读写"
            : "申请仓库权限";
  const trigger = (
    <Button
      unstyled
      onClick={() => {
        fail("");
        show(true);
      }}
    >
      {title}
    </Button>
  );
  return (
    <>
      {trigger}
      {historySlot &&
        createPortal(
          <div className="pj quota-records">
            <QuotaHistory key={version} api={api} version={version} />
          </div>,
          historySlot,
        )}
      {opened && (
        <AccessibleDialog
          ariaLabel={title}
          className="pj"
          onClose={() => {
            if (!busy) show(false);
          }}
        >
          <WorkRequests
            api={api}
            me={session.user.id}
            quota={kind === "quota"}
            canApply={kind !== "quota"}
            quotaOnly={kind === "quota"}
            plan={plan}
            context={{
              kind,
              repo,
              title,
              close: () => show(false),
              error,
              busy,
            }}
            submit={async ({ amount, ...change }) => {
              if (busy) return false;
              lock(true);
              try {
                if (kind === "quota") {
                  await api.requestQuota(amount!, change.reason);
                  bump((v) => v + 1);
                  openHistory?.();
                } else {
                  const next = await api.change(plan, change);
                  done?.({ ...next, Machines: plan.Machines });
                  window.dispatchEvent(new Event("praxis-project-updated"));
                }
                show(false);
                return true;
              } catch (e) {
                fail(
                  e instanceof Error && /[一-龥]/.test(e.message)
                    ? e.message
                    : "提交失败，请刷新再试。",
                );
                return false;
              } finally {
                lock(false);
              }
            }}
          />
        </AccessibleDialog>
      )}
    </>
  );
}
