import { DateField } from "../components/DateField";
import { ConfirmButton } from "../components/ConfirmButton";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { Input } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { Checkbox } from "../components/ui/checkbox";
import { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Search,
  Workflow,
  X,
} from "lucide-react";
import { AccessibleDialog } from "../components/AccessibleDialog";
import { workflowRequest } from "../modules/transport";
import type { IdentitySession } from "../auth-client";
import type { ConsoleSourceModule } from "../modules/contracts";
import { Designer } from "./Designer";
import {
  actions,
  errorText,
  names,
  states,
  time,
  type Flow,
  type Target,
  type View,
} from "./model";
import { sources, type Card, type Decision } from "./sources";
import "./workflow.css";

type Props = {
  session: IdentitySession;
  modules: ConsoleSourceModule[];
  config: boolean;
};
export function Center({ session, modules, config }: Props) {
  const [data, set] = useState<View>(),
    [cards, rows] = useState<Card[]>([]),
    [people, members] = useState<Target[]>([]),
    [roles, groups] = useState<Target[]>([]);
  const [trigger, bind] = useState("");
  const [edit, design] = useState<Flow | null>(),
    [launch, open] = useState(false);
  const [busy, lock] = useState(false),
    [loading, wait] = useState(true),
    [refresh, bump] = useState(0);
  const [error, fail] = useState(""),
    [notice, notify] = useState(""),
    [warning, warn] = useState("");
  const [tab, switchTab] = useState("待我审批"),
    [query, search] = useState(""),
    [type, filter] = useState(""),
    [date, since] = useState(""),
    [page, go] = useState(1),
    [selected, pick] = useState("");
  const pending = useRef(false);
  useEffect(() => {
    if (config || selected || launch || busy || loading) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !pending.current)
        bump((n) => n + 1);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [config, selected, launch, busy, loading]);
  useEffect(() => {
    const controller = new AbortController(),
      signal = controller.signal;
    async function load() {
      wait(true);
      warn("");
      fail("");
      const src = sources(session, modules, signal);
      const problems: string[] = [];
      const view = await workflowRequest<View>(
        session,
        undefined,
        signal,
      ).catch((e) => {
        problems.push(errorText(e));
        return undefined;
      });
      if (signal.aborted) return;
      problems.push(...(view?.Warnings ?? []));
      if (view?.Admin && config) {
        const [p, r] = await Promise.all([
          src.directory().catch(() => {
            if (config) problems.push("无法加载成员目录");
            return [];
          }),
          config
            ? src.roles().catch(() => {
                problems.push("无法加载角色目录");
                return [];
              })
            : [],
        ]);
        if (signal.aborted) return;
        members(p);
        groups(r);
      }
      const all = config
        ? []
        : (await src.cards(view?.Items ?? [], !!view?.Admin)).sort(
            (a, b) => b.Created - a.Created,
          );
      if (signal.aborted) return;
      set(view);
      rows(all);
      if (!config)
        window.dispatchEvent(
          new CustomEvent("praxis-approval-count", {
            detail: all.filter((x) => x.CanReview).length,
          }),
        );
      warn(problems.join("，"));
      wait(false);
    }
    void load();
    return () => controller.abort();
  }, [session, modules, refresh, config]);
  async function run(action: () => Promise<unknown>, success: string) {
    if (pending.current || loading) return;
    pending.current = true;
    lock(true);
    fail("");
    notify("");
    try {
      const result = (await action()) as { Warning?: string } | undefined;
      window.dispatchEvent(new Event("praxis-project-updated"));
      design(undefined);
      open(false);
      pick("");
      notify(result?.Warning || success);
      bump((n) => n + 1);
    } catch (e) {
      fail(errorText(e));
    } finally {
      pending.current = false;
      lock(false);
    }
  }
  function command(cmd: object, success: string) {
    return run(() => workflowRequest(session, cmd), success);
  }
  function reset() {
    go(1);
    pick("");
    fail("");
    notify("");
  }
  function changeTab(t: string) {
    switchTab(t);
    filter("");
    search("");
    since("");
    reset();
  }
  const flows = data?.Flows ?? [],
    live = flows.filter((f) => f.Enabled && f.Live && !f.Live.Source);
  if (edit !== undefined && data?.Admin)
    return (
      <Designer
        flow={edit ?? undefined}
        sources={data.Sources ?? []}
        history={data.History?.[edit?.ID ?? ""] ?? []}
        initial={trigger}
        taken={flows
          .filter((f) => f.Enabled && f.ID !== edit?.ID)
          .map((f) => f.Live?.Source ?? "")}
        people={people}
        roles={roles}
        close={() => {
          design(undefined);
          fail("");
        }}
        simulate={(cmd) => workflowRequest(session, cmd)}
        commit={async (cmd) => {
          try {
            await workflowRequest(session, cmd);
          } catch (e) {
            throw new Error(errorText(e));
          }
          design(undefined);
          notify(
            "Action" in cmd && cmd.Action === "publish"
              ? "流程已发布"
              : "草稿已保存",
          );
          bump((n) => n + 1);
          window.dispatchEvent(new Event("praxis-project-updated"));
        }}
      />
    );
  const todo = cards.filter((c) => c.CanReview).length;
  const tabs = [
    "待我审批",
    "我已审批",
    ...(cards.some((c) => c.Copied) ? ["抄送我的"] : []),
    ...(data?.Admin || cards.some((c) => c.perform) ? ["全部审批"] : []),
    ...(cards.some((c) => !c.perform && c.Applicant === session.user.id)
      ? ["我发起的"]
      : []),
  ];
  const permitted = cards.filter((c) =>
    tab === "抄送我的"
      ? c.Copied
      : tab === "待我审批"
        ? c.CanReview
        : tab === "我已审批"
          ? c.Reviewed
          : tab === "我发起的"
            ? !c.perform && c.Applicant === session.user.id
            : data?.Admin || c.perform || c.Reviewed || c.CanReview,
  );
  const list = permitted.filter(
    (c) =>
      (!type || type === c.Snapshot.Name) &&
      (!date || c.Created >= new Date(date + "T00:00:00").getTime()) &&
      [c.Title, c.ApplicantName, c.Applicant, c.Reason]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const pages = Math.max(1, Math.ceil(list.length / 15)),
    current = Math.min(page, pages);
  const item = list.find((c) => c.ID === selected);
  const showError = error && !launch && !item;
  return (
    <section className="wf">
      <header>
        <h1>{config ? "审批流程" : "审批中心"}</h1>
        <span className="wf-spacer" />
        <Button
          unstyled
          disabled={busy || loading}
          onClick={() => {
            reset();
            bump((n) => n + 1);
          }}
        >
          <RefreshCw />
          刷新
        </Button>
        {config ? (
          data?.Admin && (
            <Button
              unstyled
              className="primary"
              onClick={() => {
                reset();
                bind("");
                design(null);
              }}
            >
              <Plus />
              新建流程
            </Button>
          )
        ) : (
          <>
            {data?.Admin && (
              <Button
                unstyled
                onClick={() => {
                  location.hash = "company/workflows";
                }}
              >
                <Workflow />
                流程配置
              </Button>
            )}
            {!!live.length && (
              <Button
                unstyled
                className="primary"
                onClick={() => {
                  reset();
                  open(true);
                }}
              >
                <Plus />
                发起流程
              </Button>
            )}
          </>
        )}
      </header>
      {warning && <p role="alert">{warning}</p>}
      {showError && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {data?.Admin &&
        !!data.Sources?.length &&
        !loading &&
        (config ? (
          <section className="wf-triggers wf-panel">
            <header>
              <h2>业务审批配置</h2>
              <small>
                每项业务只能启用一个流程。流程启用后，等待中的申请将进入审批。
              </small>
            </header>
            <div>
              {data.Sources.map((src) => {
                const linked =
                  flows.find((f) => f.Enabled && f.Live?.Source === src.Key) ??
                  flows.find(
                    (f) =>
                      f.Draft?.Source === src.Key || f.Live?.Source === src.Key,
                  );
                const active =
                  linked?.Enabled && linked.Live?.Source === src.Key;
                return (
                  <Button
                    unstyled
                    key={src.Key}
                    onClick={() => {
                      reset();
                      bind(src.Key);
                      design(linked ?? null);
                    }}
                  >
                    <span>
                      <b>{src.Name}</b>
                      <small>
                        {src.Waiting
                          ? src.Waiting + " 项等待 · " + src.Issue
                          : active
                            ? `已启用 · ${linked.Live?.Name} · v${linked.Version}`
                            : linked
                              ? "未启用"
                              : "未配置"}
                      </small>
                    </span>
                    <span>{linked ? "编辑流程" : "配置流程"}</span>
                  </Button>
                );
              })}
            </div>
          </section>
        ) : (
          data.Sources.some((s) => s.Waiting > 0) && (
            <p role="alert">
              有申请正在等待审批，请前往「审批流程」查看业务审批配置。
            </p>
          )
        ))}
      {config ? (
        <div className="wf-panel">
          {loading ? (
            <Empty text="正在加载流程…" />
          ) : !data?.Admin ? (
            <Empty text="需要流程管理权限" />
          ) : !flows.length ? (
            <Empty
              text="尚未创建审批流程"
              sub="新建流程，添加审批节点并设置审批人。发布后，企业成员可以发起流程。"
            />
          ) : (
            <div className="wf-scroll">
              <table>
                <thead>
                  <tr>
                    <th>流程名称</th>
                    <th>状态</th>
                    <th>审批节点</th>
                    <th>最近修改</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {flows.map((f) => {
                    const d = f.Draft ?? f.Live!;
                    return (
                      <tr key={f.ID}>
                        <td>
                          <b>{d.Name}</b>
                          <small>
                            {data.Sources?.find((s) => s.Key === d.Source)
                              ?.Name ??
                              d.Source ??
                              "手动发起"}
                          </small>
                          <small>
                            {f.Version ? "已发布 v" + f.Version : "尚未发布"}
                          </small>
                        </td>
                        <td>
                          {f.Live && (
                            <span
                              className={
                                "wf-tag " + (f.Enabled ? "approved" : "")
                              }
                            >
                              {f.Enabled ? "启用中" : "已停用"}
                            </span>
                          )}{" "}
                          {f.Draft && (
                            <span className="wf-tag pending">草稿</span>
                          )}
                        </td>
                        <td>
                          {d.Steps.map((s) => s.Name).join(" → ") ||
                            d.Graph?.graph?.nodes
                              .map((n) => n.name)
                              .join(" · ") ||
                            "未设置"}
                        </td>
                        <td>
                          {time(f.Updated)}
                          <small>{f.Editor}</small>
                        </td>
                        <td>
                          <Button
                            unstyled
                            className="quiet"
                            onClick={() => {
                              reset();
                              design(f);
                            }}
                          >
                            编辑
                          </Button>
                          {f.Live && (
                            <ConfirmButton
                              disabled={busy}
                              className="quiet"
                              message={
                                f.Enabled
                                  ? "停用后不能发起新申请，正在审批的申请继续按原流程处理。"
                                  : undefined
                              }
                              onConfirm={() => {
                                void command(
                                  {
                                    ID: f.ID,
                                    Revision: f.Revision,
                                    Action: f.Enabled ? "disable" : "enable",
                                  },
                                  f.Enabled ? "已停用" : "已启用",
                                );
                              }}
                            >
                              {f.Enabled ? "停用" : "启用"}
                            </ConfirmButton>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <>
          <nav className="wf-tabs" aria-label="审批视图">
            {tabs.map((t) => (
              <Button
                unstyled
                key={t}
                aria-pressed={tab === t}
                onClick={() => changeTab(t)}
              >
                {t}
                {t === "待我审批" && <span>{todo}</span>}
              </Button>
            ))}
          </nav>
          <div className="wf-filters">
            <label>
              <Search />
              <Input
                type="search"
                aria-label="搜索申请"
                placeholder="搜索申请标题、申请人或说明"
                value={query}
                onChange={(e) => {
                  reset();
                  search(e.target.value);
                }}
              />
            </label>
            <Select
              aria-label="申请类型"
              value={type}
              onChange={(e) => {
                reset();
                filter(e.target.value);
              }}
            >
              <option value="">全部类型</option>
              {Array.from(
                new Set([
                  ...live.map((f) => f.Live!.Name),
                  ...cards.map((c) => c.Snapshot.Name),
                ]),
              ).map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
            <label>
              提交自
              <DateField
                mode="date"
                value={date}
                label="提交自"
                onPick={(v) => {
                  reset();
                  since(v);
                }}
              />
            </label>
            {(query || type || date) && (
              <Button unstyled className="quiet" onClick={() => changeTab(tab)}>
                重置
              </Button>
            )}
          </div>
          <div className="wf-results">
            <div className="wf-panel">
              <div className="wf-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>申请事项</th>
                      <th>申请人</th>
                      <th>当前节点</th>
                      <th>提交时间</th>
                      <th>状态</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice((current - 1) * 15, current * 15).map((c) => (
                      <tr
                        key={c.ID}
                        aria-selected={selected === c.ID}
                        onClick={() => {
                          pick(c.ID);
                          fail("");
                          notify("");
                        }}
                      >
                        <td>
                          <b>{c.Title}</b>
                          <small>{c.Snapshot.Name}</small>
                        </td>
                        <td>{c.ApplicantName}</td>
                        <td>
                          {c.State === "pending"
                            ? Array.from(
                                new Set(
                                  c.OpenTasks?.map(
                                    (t) => c.Snapshot.Steps[t.Step]?.Name,
                                  ),
                                ),
                              ).join("、") ||
                              c.Snapshot.Steps[c.Current]?.Name ||
                              "业务审批"
                            : "已结束"}
                        </td>
                        <td>{time(c.Created)}</td>
                        <td>
                          <span
                            className={
                              "wf-tag " +
                              (c.Execution === "failed" ||
                              (c.Due && c.Due < Date.now())
                                ? "rejected"
                                : c.State)
                            }
                          >
                            {c.Execution === "failed"
                              ? "执行失败"
                              : c.Execution === "queued"
                                ? "待执行"
                                : c.Due && c.Due < Date.now()
                                  ? "已超时"
                                  : (states[c.State] ?? c.State)}
                          </span>
                        </td>
                        <td>
                          <Button unstyled className="quiet">
                            {c.CanReview ? "审批" : "查看"}
                            <ArrowRight />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!list.length && (
                <Empty
                  text={
                    loading
                      ? "正在读取审批…"
                      : warning
                        ? "部分审批暂时无法读取"
                        : query || type || date
                          ? "没有符合条件的申请"
                          : tab === "待我审批"
                            ? "暂无待我审批的事项"
                            : "暂无审批记录"
                  }
                />
              )}
              {!!list.length && (
                <footer>
                  共 {list.length} 条<span className="wf-spacer" />
                  <Button
                    unstyled
                    disabled={current <= 1}
                    aria-label="上一页"
                    onClick={() => {
                      go(current - 1);
                      pick("");
                    }}
                  >
                    <ChevronLeft />
                  </Button>
                  {current} / {pages}
                  <Button
                    unstyled
                    disabled={current >= pages}
                    aria-label="下一页"
                    onClick={() => {
                      go(current + 1);
                      pick("");
                    }}
                  >
                    <ChevronRight />
                  </Button>
                </footer>
              )}
            </div>
            {item && (
              <Detail
                key={item.ID + ":" + item.Revision}
                item={item}
                busy={busy}
                error={error}
                close={() => {
                  pick("");
                  fail("");
                }}
                userID={session.user.id}
                mine={item.Applicant === session.user.id}
                act={(d) =>
                  void run(
                    () =>
                      item.perform
                        ? item.perform(d)
                        : workflowRequest(session, {
                            ID: item.ID,
                            Revision: item.Revision,
                            TaskID: d.taskID,
                            Action: d.action,
                            Comment: d.comment,
                            Tools: d.tools,
                            Confirmed: d.confirmed,
                          }),
                    "已处理，列表已更新",
                  )
                }
              />
            )}
          </div>
          {launch && (
            <Launch
              flows={live}
              busy={busy}
              error={error}
              close={() => {
                open(false);
                fail("");
              }}
              submit={(cmd) =>
                void command(cmd, "已提交流程，可在「我发起的」查看进度")
              }
            />
          )}
        </>
      )}
    </section>
  );
}
function Empty({ text, sub }: { text: string; sub?: string }) {
  return (
    <div className="wf-empty">
      <ClipboardCheck />
      <b>{text}</b>
      {sub && <p>{sub}</p>}
    </div>
  );
}
function Launch({
  flows,
  busy,
  error,
  close,
  submit,
}: {
  flows: Flow[];
  busy: boolean;
  error: string;
  close: () => void;
  submit: (c: object) => void;
}) {
  const [id, choose] = useState(flows[0].ID),
    [title, name] = useState(""),
    [reason, describe] = useState(""),
    [value, amount] = useState("");
  const flow = flows.find((f) => f.ID === id)!,
    d = flow.Live!;
  return (
    <AccessibleDialog
      className="wf wf-dialog"
      ariaLabel="发起流程"
      onClose={() => {
        if (!busy) close();
      }}
    >
      <header>
        <h2>发起流程</h2>
        <span className="wf-spacer" />
        <Button unstyled aria-label="关闭" disabled={busy} onClick={close}>
          <X />
        </Button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit({
            Action: "start",
            ID: id,
            Revision: flow.Revision,
            Title: title,
            Reason: reason,
            Value: d.Metric ? Number(value) : null,
          });
        }}
      >
        <label>
          选择流程
          <Select
            value={id}
            onChange={(e) => {
              choose(e.target.value);
              amount("");
            }}
          >
            {flows.map((f) => (
              <option key={f.ID} value={f.ID}>
                {f.Live!.Name}
              </option>
            ))}
          </Select>
        </label>
        {d.Description && <p>{d.Description}</p>}
        <label>
          申请标题
          <Input
            required
            maxLength={120}
            value={title}
            onChange={(e) => name(e.target.value)}
          />
        </label>
        {d.Metric && (
          <label>
            {d.Metric}
            <Input
              type="number"
              required
              min="0"
              step="1"
              max="9007199254740991"
              value={value}
              onChange={(e) => amount(e.target.value)}
            />
          </label>
        )}
        <label>
          申请说明
          <Textarea
            required
            maxLength={2000}
            rows={4}
            value={reason}
            onChange={(e) => describe(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <Button unstyled type="button" disabled={busy} onClick={close}>
            取消
          </Button>
          <Button
            unstyled
            className="primary"
            disabled={busy || !reason.trim() || !title.trim()}
          >
            提交申请
          </Button>
        </footer>
      </form>
    </AccessibleDialog>
  );
}
function Detail({
  item: c,
  userID,
  mine,
  act,
  busy,
  error,
  close,
}: {
  item: Card;
  userID: string;
  mine: boolean;
  act: (d: Decision) => void;
  busy: boolean;
  error: string;
  close: () => void;
}) {
  const [comment, why] = useState(""),
    [tools, allow] = useState(c.Tools?.join(", ") ?? ""),
    [confirmed, confirmPeriod] = useState(false);
  const assigned = c.OpenTasks?.filter((t) => t.User === userID) ?? [];
  const [taskID, chooseTask] = useState(assigned[0]?.ID);
  const options = c.CanReview
    ? ["reject", "approve"]
    : mine && c.State === "pending" && !c.Business
      ? ["cancel"]
      : (c.extra ?? []);
  const picks = tools
    .split(/[,，\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
  const steps = c.Snapshot.Steps;
  return (
    <aside className="wf-panel wf-detail">
      <header>
        <h2>审批详情</h2>
        <span className="wf-spacer" />
        <Button unstyled aria-label="收起详情" onClick={close}>
          <X />
        </Button>
      </header>
      <h2>{c.Title}</h2>
      <small>
        {c.ApplicantName} · {c.Snapshot.Name}
        {c.Version ? " v" + c.Version : ""}
      </small>
      <p>{c.Reason}</p>
      {c.Snapshot.Metric && (
        <b>
          {c.Snapshot.Metric} · {c.Value.toLocaleString()}
        </b>
      )}
      {c.details?.map((x, i) => (
        <p key={i}>{x}</p>
      ))}
      {!!c.Due && (
        <p>
          {c.Due < Date.now() ? "已超时" : "处理期限"} · {time(c.Due)}
        </p>
      )}
      {c.Execution && (
        <p role={c.Execution === "succeeded" ? "status" : "alert"}>
          {c.Execution === "succeeded"
            ? c.State === "approved" && c.Business?.Result
              ? "已通过 · " + c.Business.Result
              : "驳回结果已同步"
            : c.Execution === "failed"
              ? "业务执行失败，请管理员核对业务状态后重试"
              : "等待业务执行"}
        </p>
      )}
      <h3>流程进度</h3>
      <ol>
        {[
          { Name: "提交申请" },
          ...(steps.length ? steps : [{ Name: "业务审批" }]),
        ].map((s, i) => {
          if (i > 0 && steps[i - 1]?.Kind === "trigger") return null;
          const events = c.Events.filter((e) => e.Step === i - 1);
          const active =
            c.State === "pending" &&
            (c.OpenTasks?.some((t) => t.Step === i - 1) ?? i - 1 === c.Current);
          return (
            <li
              key={i}
              className={active ? "current" : !i || events.length ? "done" : ""}
            >
              <b>
                {s.Name}
                {active ? " · 审批中" : ""}
              </b>
              {i === 0 ? (
                <small>
                  {c.ApplicantName} · {time(c.Created)}
                </small>
              ) : (
                <>
                  {steps[i - 1] &&
                    !["condition", "trigger"].includes(
                      steps[i - 1].Kind ?? "",
                    ) && (
                      <small>
                        {names(steps[i - 1])} ·{" "}
                        {steps[i - 1].Kind === "cc"
                          ? "抄送"
                          : steps[i - 1].Mode === "all"
                            ? "会签"
                            : steps[i - 1].Mode === "sequential"
                              ? "依次审批"
                              : "或签"}
                      </small>
                    )}
                  {events.map((e, n) => (
                    <p key={n}>
                      {e.Name} ·{" "}
                      {actions[e.Action] ?? states[e.Action] ?? e.Action}{" "}
                      {e.Action === "branch"
                        ? e.Comment === "true"
                          ? "是"
                          : "否"
                        : e.Comment}
                      <small>{time(e.At)}</small>
                    </p>
                  ))}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {options.length > 0 && (
        <>
          {c.CanReview && assigned.length > 1 && (
            <label>
              处理节点
              <Select
                value={taskID}
                onChange={(e) => chooseTask(e.target.value)}
              >
                {assigned.map((t) => (
                  <option key={t.ID} value={t.ID}>
                    {steps[t.Step].Name} · 节点 {t.Step + 1}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {c.CanReview && c.tools && (
            <label>
              批准的工具（逗号分隔）
              <small>
                {c.Tools?.length ? "前序审批范围" : "请求范围"} ·{" "}
                {c.tools.join("、") || "未声明"}
              </small>
              <Input value={tools} onChange={(e) => allow(e.target.value)} />
            </label>
          )}
          {c.CanReview && c.confirm && (
            <label className="wf-row">
              <Checkbox
                checked={confirmed}
                onChange={(e) => confirmPeriod(e.target.checked)}
              />
              {c.confirm}
            </label>
          )}
          <label>
            处理意见
            <Textarea
              maxLength={1000}
              rows={3}
              placeholder="驳回时请填写原因"
              value={comment}
              onChange={(e) => why(e.target.value)}
            />
          </label>
          <footer>
            {options.map((action) => (
              <ConfirmButton
                key={action}
                className={action === "approve" ? "primary" : "danger"}
                disabled={
                  busy ||
                  (action === "reject" && !comment.trim()) ||
                  (action === "approve" &&
                    !!(
                      (c.tools &&
                        (!picks.length ||
                          picks.includes("*") ||
                          picks.some(
                            (t) => c.Tools?.length && !c.Tools.includes(t),
                          ))) ||
                      (c.confirm && !confirmed)
                    ))
                }
                message={
                  ["cancel", "revoke", "reject"].includes(action)
                    ? "确认" + actions[action] + "？"
                    : undefined
                }
                onConfirm={() => {
                  act({
                    taskID,
                    action,
                    comment: comment.trim(),
                    tools: picks,
                    confirmed,
                  });
                }}
              >
                {action === "approve" && <Check />}
                {actions[action]}
              </ConfirmButton>
            ))}
          </footer>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </aside>
  );
}
