import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { Checkbox } from "../components/ui/checkbox";
import { RepositoryAccess, MemberPlacement } from "./RepositoryAccess";
import { WorkRequests, requestTitle } from "./WorkRequests";
import { ProjectHosts } from "./ProjectHosts";
import { useEffect, useState, useMemo } from "react";
import { RefreshCw } from "lucide-react";
import type { IdentitySession } from "../auth-client";
import type { ConsoleSourceModule } from "../modules/contracts";
import {
  active,
  delivery,
  grants,
  type Repo,
  type Plan,
  type Org,
  type Person,
  type Change,
} from "./projectDelivery";
import "./projects.css";

const status: Record<string, string> = {
  pending: "待审批",
  approved: "已批准",
  cancelled: "已撤回",
  revoked: "已收回",
  completed: "已完成",
  rejected: "已驳回",
};
const message = (e: unknown) =>
  e instanceof Error && /[\u4e00-\u9fff]/.test(e.message)
    ? e.message
    : "请求未完成，请核对服务状态后刷新";
const time = (s: string) => (s ? new Date(s).toLocaleString("zh-CN") : "长期");
export function ProjectPage({
  session,
  modules,
  entry,
  target,
  users,
  onBack,
  onAccountChanged,
}: {
  entry: string;
  target?: string;
  users?: string[];
  onBack?: () => void;
  onAccountChanged?: () => void;
  session: IdentitySession;
  modules: ConsoleSourceModule[];
}) {
  const me = session.user.id;
  const canApply =
    session.permissions?.some(
      (p) => p.split(";")[0] === "code.workspaces.manage",
    ) === true;
  const quotaOnly =
    entry === "我的申请" &&
    !session.permissions?.some(
      (p) => p.split(";")[0] === "code.workspaces.read",
    );
  const memberTask = entry === "办理离职";
  const repository = entry === "仓库权限" ? target : undefined;
  const [plan, setPlan] = useState<Plan>();
  const [people, setPeople] = useState<Person[]>([]),
    [orgs, setOrgs] = useState<Org[]>([]),
    [bindings, setBindings] = useState<Repo[]>([]);
  const tab = entry;
  const [busy, lock] = useState(false),
    [log, report] = useState<string[]>([]),
    [err, error] = useState("");
  const [reason, why] = useState("");
  const [direct, manual] = useState(false),
    [initial, issue] = useState("");
  const [name, naming] = useState(""),
    [email, mail] = useState(""),
    [org, department] = useState("");
  const user = target ?? "";
  const [successor, delegate] = useState(""),
    [preview, setPreview] = useState(""),
    [confirm, ack] = useState(false);
  const lifetime = useMemo(() => new AbortController(), [session, modules]);
  const api = useMemo(
    () => delivery(session, modules, lifetime.signal, entry === "我的申请"),
    [session, modules, lifetime, entry],
  );
  const add = (s: string) => report((prev) => [...prev, s]);
  async function run(fn: () => Promise<void>) {
    if (busy) return false;
    lock(true);
    report([]);
    error("");
    try {
      await fn();
      return true;
    } catch (e) {
      error(message(e));
      return false;
    } finally {
      lock(false);
    }
  }
  async function load() {
    if (quotaOnly) {
      setPlan({
        Packages: [],
        Seats: [],
        Requests: [],
        Exits: [],
        Revision: 0,
        Admin: false,
      });
      return;
    }
    const p = await api.plan().catch((e: unknown) => {
      setPlan(undefined);

      setPeople([]);
      setOrgs([]);
      setBindings([]);
      issue("");
      throw e;
    });
    setPlan(p);
    if (p.Admin) {
      const result = await Promise.allSettled([
        api.people().then(setPeople),
        api.orgs().then(setOrgs),
        api.bindings().then(setBindings),
      ]);
      result.forEach((r, i) => {
        if (r.status === "rejected")
          add(["成员", "部门", "仓库"][i] + "读取失败，" + message(r.reason));
      });
    }
  }
  useEffect(() => {
    // StrictMode runs a setup/cleanup cycle before the first request.
    let cancelled = false;
    let started = false;
    queueMicrotask(() => {
      if (cancelled) return;
      started = true;
      void run(load);
    });
    return () => {
      cancelled = true;
      if (started) lifetime.abort();
    };
  }, [api]);
  if (!plan)
    return (
      <div className="pj">
        {err || "正在核对仓库权限…"}
        {err && (
          <Button unstyled onClick={() => void run(load)}>
            重新加载
          </Button>
        )}
      </div>
    );
  const p = plan;
  const pkgs = p.Packages,
    seats = p.Seats;
  const departed = p.Exits.find((e) => e.User === target);
  const repoName = bindings.find((r) => r.ID === repository)?.Path;
  const personal = entry === "我的申请";
  if (!p.Admin && !personal)
    return (
      <div className="pj">
        无权办理此操作。
        <Button unstyled onClick={onBack}>
          返回
        </Button>
      </div>
    );
  const all = [
    ...new Map(pkgs.flatMap((g) => g.Repos).map((r) => [r.ID, r])).values(),
  ];
  const repoLabel = (r: Repo) =>
    r.Path + " · " + (r.Access === "read_write" ? "读写" : "只读");
  function machine(id: string) {
    const m = p.Machines?.[id];
    if (!m) return "";
    const status: Record<string, string> = {
      ready: "运行中",
      stopping: "停机中",
      stopped: "已停止",
      provisioning: "分配中",
      starting: "启动中",
      failed: "启动失败",
    };
    return m.Host + " · " + (status[m.State] ?? "待核对");
  }
  const employee = (id: string) =>
    people.find((u) => u.user_id === id)?.name ??
    (id === me ? session.user.name : "未匹配成员");
  const options = people.filter(
    (u) => u.status === "active" && !p.Exits.some((e) => e.User === u.user_id),
  );
  const reasonField = (
    <label>
      业务原因
      <Input
        value={reason}
        onChange={(e) => why(e.target.value)}
        maxLength={150}
        placeholder="填写工作需要或变更原因"
      />
    </label>
  );
  const whyOK = reason.trim().length >= 3;
  async function mutate(input: Change) {
    const next = await api.change(p, input);
    setPlan({ ...next, Machines: next.Machines ?? p.Machines });
    window.dispatchEvent(new Event("praxis-project-updated"));
    why("");
    add(
      input.action === "cancel"
        ? "申请已撤回。"
        : input.action.startsWith("request")
          ? "申请已提交，等待审批。"
          : "已保存，权限状态已刷新。",
    );
  }
  const temporary = p.Requests.filter(
    (t) =>
      t.User === user && t.Package && t.State === "approved" && active(t.Until),
  );
  const current = seats.filter((s) => s.User === user && active(s.Until));
  const inherited = (p.Departments ?? [])
    .filter(
      (d) =>
        d.Org === people.find((u) => u.user_id === user)?.org_id &&
        active(d.Until),
    )
    .map((d) => ({ User: user, Package: d.Package, Until: d.Until }));
  const before = grants({ ...p, Seats: [...seats, ...inherited] }, user);
  const jobScope = (n: string) =>
    pkgs
      .find((g) => g.Name === n)
      ?.Repos.map(repoLabel)
      .join("、") ?? "仓库权限";
  const memberOptions = options
    .filter((u) => u.user_id !== user)
    .map((u) => (
      <option key={u.user_id} value={u.user_id}>
        {u.name} · {u.email}
      </option>
    ));
  return (
    <div className="pj">
      <header>
        <div>
          <h1>
            {tab}
            {memberTask && target
              ? " · " + employee(target)
              : repository && repoName
                ? " · " + repoName
                : ""}
          </h1>
          {tab === "办理离职" && !departed && (
            <p>
              离职会回收仓库权限。如只需暂时限制登录，请返回成员列表选择临时停用。
            </p>
          )}
        </div>
        <Button
          unstyled
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setPreview("");
              ack(false);
              await load();
            })
          }
        >
          <RefreshCw size={15} />
          刷新
        </Button>
        {onBack && (
          <Button unstyled disabled={busy} onClick={onBack}>
            返回列表
          </Button>
        )}
      </header>
      {err && (
        <div className="pj-error" role="alert">
          {err}
        </div>
      )}
      {(log.length > 0 || busy) && (
        <div role="status" className="pj-note">
          {log.map((s, i) => (
            <div key={i}>{s}</div>
          ))}
          {busy && "处理中…"}
        </div>
      )}
      <fieldset disabled={busy}>
        {["部门授权", "成员仓库权限", "批量分配", "仓库权限"].includes(tab) && (
          <RepositoryAccess
            plan={p}
            people={options}
            orgs={orgs}
            repos={bindings}
            entry={entry}
            target={target}
            users={users}
            save={(changes) =>
              run(async () => {
                let next = p;
                for (const c of changes) {
                  next = await api.change(next, c);
                  setPlan({ ...next, Machines: p.Machines, Nodes: p.Nodes });
                }
                add("已更新仓库权限。");
              })
            }
          />
        )}
        {tab === "开发机分配" && (
          <MemberPlacement
            plan={p}
            name={employee(user) ?? "成员"}
            user={user}
            save={(c) =>
              run(async () => {
                await mutate(c);
                await load();
              })
            }
          />
        )}
        {tab === "已授权资源" && (
          <>
            <h2>
              {employee(user)} · {machine(user) || "未分配开发机"}
            </h2>
            {[...current, ...inherited].map((s, i) => (
              <div className="pj-row" key={i}>
                <b>{i < current.length ? "个人授权" : "部门继承"}</b>
                <div>
                  {jobScope(s.Package)}
                  <p>{time(s.Until)}</p>
                </div>
              </div>
            ))}
            {p.Requests.filter(
              (t) =>
                !t.CPU &&
                t.User === user &&
                t.State === "approved" &&
                active(t.Until),
            ).map((t) => (
              <div className="pj-row" key={t.ID}>
                {t.Permanent ? "申请授权" : "临时授权"} ·{" "}
                {t.Package
                  ? jobScope(t.Package)
                  : all.find((r) => r.ID === t.Repo)?.Path +
                    " · " +
                    requestTitle(t)}{" "}
                {!t.Permanent && "· " + time(t.Until)}
              </div>
            ))}
            {!before.size && <p>暂无仓库权限</p>}
          </>
        )}
        {(tab === "开发主机" || tab === "资源池") && (
          <ProjectHosts
            mode={tab === "资源池" ? "pool" : "hosts"}
            busy={busy}
            save={(c) => run(async () => {
              await mutate(c);
              await load();
            })}
            people={people}
            plan={p}
            refresh={() => void run(load)}
          />
        )}
        {tab === "新人入职" && (
          <>
            <h2>创建成员账号</h2>
            <label>
              <Checkbox
                checked={direct}
                onChange={(e) => manual(e.target.checked)}
              />
              管理员安全交付初始密码（不发送邮件）
            </label>
            {initial && (
              <div className="pj-note">
                初始密码仅在本页显示，请通过安全渠道交付，员工首次登录须改密。
                <Input
                  type="password"
                  autoComplete="off"
                  aria-label="初始密码"
                  readOnly
                  value={initial}
                />
                <Button
                  unstyled
                  onClick={() =>
                    void run(async () => {
                      await navigator.clipboard.writeText(initial);
                      add("已复制，请安全交付后清空剪贴板");
                    })
                  }
                >
                  复制初始密码
                </Button>
                <Button unstyled onClick={() => issue("")}>
                  完成交付并隐藏
                </Button>
              </div>
            )}
            <div className="pj-grid">
              <label>
                姓名
                <Input value={name} onChange={(e) => naming(e.target.value)} />
              </label>
              <label>
                企业邮箱
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => mail(e.target.value)}
                />
              </label>
              <label>
                所属部门
                <Select
                  value={org}
                  onChange={(e) => department(e.target.value)}
                >
                  <option value="">选择部门</option>
                  {orgs
                    .filter((o) => o.status === "active")
                    .map((o) => (
                      <option
                        key={o.organization_unit_id}
                        value={o.organization_unit_id}
                      >
                        {o.name}
                      </option>
                    ))}
                </Select>
              </label>
            </div>
            <p>账号激活后即可登录。首次启动开发环境时分配开发机。</p>
            <Button
              unstyled
              className="pj-main"
              disabled={
                !!initial ||
                !org ||
                !name.trim() ||
                !/^\S+@\S+\.\S+$/.test(email.trim())
              }
              onClick={() =>
                void run(async () => {
                  if (
                    people.some(
                      (u) =>
                        u.email.toLowerCase() === email.trim().toLowerCase(),
                    )
                  )
                    throw Error("账号已存在，请在成员列表查看");
                  const result = await api.invite(name, email, org, direct);
                  onAccountChanged?.();
                  if (result.initial) issue(result.initial);
                  add(
                    direct
                      ? "已创建账号，等待首次改密"
                      : result.sent
                        ? "已发送邀请"
                        : "账号已建，邀请未送达。请到成员管理重发，无需重复创建",
                  );

                  mail("");
                  naming("");
                  setPeople(await api.people());
                })
              }
            >
              {direct ? "创建账号" : "发送邀请"}
            </Button>
          </>
        )}
        {memberTask &&
          !departed &&
          user &&
          people.some((u) => u.user_id === user) && (
            <>
              <h2>办理离职 · {employee(user)}</h2>
              <p>
                {machine(user) || "暂无开发机"} ·{" "}
                {current
                  .concat(inherited)
                  .flatMap((s) => jobScope(s.Package))
                  .join("、") || "无直接或部门授权"}
              </p>
              <label>
                {" "}
                交接负责人
                <Select
                  value={successor}
                  onChange={(e) => {
                    delegate(e.target.value);
                    ack(false);
                  }}
                >
                  <option value="">请选择</option>
                  {memberOptions}
                </Select>
              </label>
              {user && (
                <>
                  {" "}
                  <p>
                    {temporary.length > 0 && "将同时收回临时资源授权。"}
                    将停用企业账号，收回 {before.size}{" "}
                    个仓库的权限并记录交接负责人。开发机将在任务结束并确认安全保存后停机。保留工作区数据，不自动转移凭据或删除文件。
                  </p>
                  <Button
                    unstyled
                    disabled={user === me}
                    onClick={() =>
                      void run(async () => {
                        const info = await api.impact(user);
                        setPreview(
                          "涉及 " +
                            info.active_entitlement_role_ids.length +
                            " 项角色、" +
                            info.profile_bindings.length +
                            " 项身份绑定。" +
                            (info.sessions_will_be_revoked
                              ? "停用时撤销会话。"
                              : "需另行核对会话。"),
                        );
                      })
                    }
                  >
                    检查停用影响
                  </Button>
                  {preview && (
                    <label>
                      <Checkbox
                        checked={confirm}
                        onChange={(e) => ack(e.target.checked)}
                      />
                      {preview}我确认停用该账号
                    </label>
                  )}
                </>
              )}
              {reasonField}
              <Button
                unstyled
                className="pj-main"
                disabled={
                  !user ||
                  !whyOK ||
                  !confirm ||
                  !preview ||
                  !successor ||
                  user === successor ||
                  user === me
                }
                onClick={() =>
                  void run(async () => {
                    if (
                      people.find((u) => u.user_id === user)?.status !==
                      "disabled"
                    ) {
                      await api.disable(user);
                      onAccountChanged?.();
                    }
                    add("账号已停用，正在回收仓库权限");
                    await mutate({
                      action: "exit",
                      user,
                      source: successor,
                      reason,
                    });
                    await load();
                    setPreview("");
                    ack(false);
                  })
                }
              >
                停用并登记交接
              </Button>
            </>
          )}
        {memberTask &&
          !departed &&
          !people.some((u) => u.user_id === target) &&
          !busy && <p>未找到该成员，请返回列表刷新。</p>}
        {(tab === "交接记录" || departed) && (
          <>
            {departed && <h3>已办理离职 · 交接记录</h3>}
            {!p.Exits.length && <p>暂无交接记录</p>}
            {p.Exits.filter((e) => !target || e.User === target).map((e) => (
              <div className="pj-row" key={e.User}>
                <div>
                  {employee(e.User)} → {employee(e.Successor)}
                  <p>
                    {time(e.At)} · {machine(e.User) || "未查到已分配主机"} ·
                    请核对外部账号和资产移交
                  </p>
                </div>
                <a href="#code/resources">检查资源</a>
              </div>
            ))}
          </>
        )}
        {tab === "我的申请" && (
          <WorkRequests
            canApply={canApply && !quotaOnly}
            quotaOnly={quotaOnly}
            me={me}
            plan={p}
            api={api}
            quota={
              modules.some((m) => m.owner_service === "praxis-llm-usage") &&
              session.permissions?.some(
                (x) => x.split(";")[0] === "usage.own.read",
              ) === true
            }
            submit={({ amount, ...input }) =>
              run(async () => {
                if (input.action === "quota") {
                  await api.requestQuota(amount!, input.reason);
                  add("额度申请已提交。");
                  return;
                }
                await mutate(input);
              })
            }
          />
        )}
      </fieldset>
    </div>
  );
}
