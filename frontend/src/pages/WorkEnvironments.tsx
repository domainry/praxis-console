import { storageNotice, storageSample } from "./machineStorage";
import { Button } from "../components/ui/button";
import { RegisterDevice, DeviceRow } from "./PersonalDevices";
import { RequestButton } from "./WorkRequests";
import { useRef, useEffect, useState, type ReactNode } from "react";
import {
  delivery,
  type Plan,
  listOwnWorkspaces,
  type Workspace,
} from "./projectDelivery";
import type { IdentitySession } from "../auth-client";
import type { ConsoleSourceModule } from "../modules/contracts";
import { workAccess } from "./workAccess";
import { RefreshCw } from "lucide-react";

const states: Record<string, string> = {
  ready: "运行中",
  stopping: "停止中",
  stopped: "已停止",
  failed: "启动失败",
  unavailable: "不可用",
  starting: "启动中",
  creating: "创建中",
  provisioning: "正在初始化环境",
  sleeping: "休眠中",
  deleting: "删除中",
};
export function WorkEnvironments({
  page,
  session,
  modules,
  delegation,
}: {
  page: "code/environments" | "work/repositories";
  session: IdentitySession;
  modules: ConsoleSourceModule[];
  delegation?: ReactNode;
}) {
  const [detail, expand] = useState("");
  const isMachine = page === "code/environments";
  const [rows, set] = useState<Workspace[]>([]);
  const [plan, update] = useState<Plan>();
  const [error, fail] = useState("");
  const [busy, lock] = useState(true);
  const [refresh, reload] = useState(0);
  const manage = session.permissions?.some(
    (p) => p.split(";")[0] === "code.workspaces.manage",
  );
  useEffect(() => {
    const ctrl = new AbortController();
    const api = delivery(session, modules, ctrl.signal, true);
    lock(true);
    fail("");
    async function load() {
      const [workspaces, projects] = await Promise.allSettled([
        isMachine ? [] : listOwnWorkspaces(api),
        api.plan(),
      ]);
      if (ctrl.signal.aborted) return;
      set(workspaces.status === "fulfilled" ? workspaces.value : []);
      update(projects.status === "fulfilled" ? projects.value : undefined);
      if (workspaces.status === "rejected" || projects.status === "rejected")
        fail(
          isMachine
            ? "开发机信息获取失败，请刷新重试。"
            : "仓库信息获取失败，请刷新重试。",
        );
      lock(false);
    }
    void load();
    return () => ctrl.abort();
  }, [session, modules, refresh, isMachine]);
  const machine = plan?.Machines?.[session.user.id];
  const access = plan ? workAccess(plan, session.user.id) : undefined;
  const [launching, progress] = useState("");
  const launcher = useRef<AbortController | null>(null);
  useEffect(() => () => launcher.current?.abort(), []);
  async function launch(id: string) {
    if (!plan || busy) return;
    const ctrl = new AbortController();
    launcher.current = ctrl;
    lock(true);
    fail("");
    try {
      const api = delivery(session, modules, ctrl.signal, true);
      const idToOpen = await api.start(plan, id, progress);
      if (!ctrl.signal.aborted)
        window.location.assign(
          "/code/?workspace=" + encodeURIComponent(idToOpen),
        );
    } catch (e) {
      if (!ctrl.signal.aborted)
        fail(
          e instanceof Error && /[一-龥]/.test(e.message)
            ? e.message
            : "启动失败，请稍后重试。",
        );
    } finally {
      progress("");
      lock(false);
    }
  }
  const mine = plan?.Requests.filter((t) => t.User === session.user.id) ?? [];
  const cloud = mine.find(
    (t) => t.Cloud && ["pending", "approved"].includes(t.State),
  );
  const assigned = [...mine]
    .reverse()
    .find((t) => t.Cloud && t.State === "completed");
  const provisioning =
    machine?.State === "provisioning" || machine?.State === "starting";
  useEffect(() => {
    if (!isMachine || (!cloud && !provisioning)) return;
    const ctrl = new AbortController();
    const api = delivery(session, modules, ctrl.signal, true);
    let timer: number;
    async function poll() {
      try {
        const next = await api.plan();
        if (!ctrl.signal.aborted) update(next);
      } catch {
        /* Retain the last snapshot during transient connection failures. */
      }
      if (!ctrl.signal.aborted) timer = window.setTimeout(poll, 5000);
    }
    timer = window.setTimeout(poll, 5000);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [isMachine, session, modules, cloud?.ID, provisioning, refresh]);
  const upgrade = mine.find(
    (t) => !t.Cloud && t.CPU && ["pending", "approved", "applying"].includes(t.State),
  );
  const requests = mine.filter((t) => t.Repo && t.State === "pending");
  const requestProps = {
    plan,
    session,
    modules,
    done: () => reload((n) => n + 1),
  };

  return (
    <>
      <div className="pj machine-access">
        <header className="machine-toolbar">
          <h1>{isMachine ? "我的开发机" : "我的仓库"}</h1>
          <div className="pj machine-buttons">
            <Button
              unstyled
              aria-label="刷新"
              title="刷新"
              disabled={busy}
              onClick={() => reload((n) => n + 1)}
            >
              <RefreshCw size={15} />
            </Button>
            {manage &&
              !busy &&
              (isMachine
                ? plan && (
                    <>
                      <RegisterDevice {...requestProps} plan={plan} />
                      {!machine && !cloud && (
                        <RequestButton
                          key="cloud"
                          kind="cloud"
                          {...requestProps}
                        />
                      )}
                    </>
                  )
                : !!access?.catalog.size && (
                    <RequestButton key="repo" kind="repo" {...requestProps} />
                  ))}
          </div>
        </header>
        {error && (
          <div role="alert" className="pj-error">
            {error}
          </div>
        )}
        <fieldset disabled={busy}>
          {isMachine ? (
            <>
              {plan?.Devices?.[session.user.id]?.map((d) => (
                <DeviceRow
                  key={d.ID}
                  device={d}
                  {...requestProps}
                  plan={plan}
                  manage={!!manage}
                />
              ))}
              <div className="pj-bar">
                <h2>
                  云开发机
                  {machine &&
                    " · " +
                      (machine.DiskPressureLevel === 100
                        ? "已锁定启动"
                        : (states[machine.State] ?? "待确认"))}
                </h2>
                <div className="machine-buttons">
                  {machine && !provisioning && delegation && (
                    <Button
                      unstyled
                      aria-expanded={detail === "delegate"}
                      onClick={() =>
                        expand(detail === "delegate" ? "" : "delegate")
                      }
                    >
                      委托授权
                    </Button>
                  )}
                  {machine &&
                    !provisioning &&
                    machine.State !== "failed" &&
                    (machine.DiskPressureLevel ?? 0) < 100 && (
                      <a
                        className="machine-enter"
                        href={
                          machine.HomeID
                            ? "/code/?workspace=" +
                              encodeURIComponent(machine.HomeID)
                            : "/code/"
                        }
                      >
                        进入工作台
                      </a>
                    )}
                </div>
              </div>
              {machine ? (
                <div className="machine-resources">
                  <dl className="machine-facts">
                    <div>
                      <dt>开发环境</dt>
                      <dd>
                        {assigned?.Environment?.Name ??
                          (machine.ExecutionProfile === "standard"
                            ? "标准环境"
                            : machine.ExecutionProfile
                              ? "自定义环境"
                              : "待确认")}
                      </dd>
                    </div>
                    <div>
                      <dt>处理器</dt>
                      <dd>{machine.CPU} 核</dd>
                    </div>
                    <div>
                      <dt>内存</dt>
                      <dd>{machine.MemoryBytes / 2 ** 30} GiB</dd>
                    </div>
                    <div>
                      <dt>进程上限</dt>
                      <dd>{machine.PIDLimit ?? "—"}</dd>
                    </div>
                    <div>
                      <dt>磁盘硬配额</dt>
                      <dd>
                        {machine.VolumeBytes / 2 ** 30} GiB
                        {storageSample(machine) && (
                          <div>
                            <small>{storageSample(machine)}</small>
                          </div>
                        )}
                      </dd>
                    </div>
                  </dl>
                  {machine.LimitAlertAtMS ? (
                    <div role="alert" className="pj-error">
                      资源限额校验失败，请联系管理员核对处理器、内存和进程限制。
                      重新启动并通过校验后，提示会自动解除。
                    </div>
                  ) : null}
                  {(machine.DiskPressureLevel ?? 0) >= 100 ? (
                    <div role="alert" className="pj-error">
                      <p>
                        {storageNotice(machine)}
                        。请先通过受限入口清理允许的缓存（不删除源码、Skills 与会话），容量和文件数量均降到 95%
                        以下并满足最低余量后，可手动启动。
                      </p>
                      {plan && (
                        <Button
                          unstyled
                          disabled={busy}
                          onClick={async () => {
                            lock(true);
                            fail("");
                            try {
                              await delivery(
                                session,
                                modules,
                                new AbortController().signal,
                                true,
                              ).change(plan, {
                                action: "cleanup_space",
                                reason: "个人空间满盘自助受限清理",
                              });
                              reload((n) => n + 1);
                            } catch {
                              fail("清理请求提交失败，请稍后重试。");
                            } finally {
                              lock(false);
                            }
                          }}
                        >
                          清理允许的缓存
                        </Button>
                      )}
                    </div>
                  ) : (machine.DiskPressureLevel ?? 0) >= 80 ? (
                    <div role="alert" className="pj-error">
                      {storageNotice(machine)}
                      。请保存工作并清理不再需要的文件，用尽后开发机会暂停。
                    </div>
                  ) : (
                    <p>
                      个人空间由所有项目共用。容量或文件数量用尽后，开发机会暂停。
                    </p>
                  )}
                  {manage && !provisioning && !upgrade && (
                    <RequestButton kind="upgrade" {...requestProps} />
                  )}
                </div>
              ) : (
                plan && (
                  <p>
                    {cloud?.State === "approved" ? (
                      <>
                        申请已批准，正在等待可用主机。系统将自动初始化{" "}
                        {cloud.Environment?.Name}。
                      </>
                    ) : cloud ? (
                      <>
                        <a href="#work/requests">云开发机申请待审批</a>
                      </>
                    ) : (
                      "暂无云开发机。使用企业云容器需先申请并通过审批。"
                    )}
                  </p>
                )
              )}
              {upgrade && (
                <p>
                  {upgrade.CPU} 核 / {upgrade.MemoryGiB} GiB ·{" "}
                  {upgrade.State === "pending"
                    ? "资源调整待审批"
                    : upgrade.State === "applying"
                      ? "调整中，等待开发机就绪"
                      : "已批准，等待停机和资源分配"}
                </p>
              )}
            </>
          ) : (
            access && (
              <section className="work-project">
                {!access.effective.size && !requests.length && (
                  <p>
                    {access.catalog.size
                      ? "暂无可用仓库，可以申请访问权限。"
                      : "暂无可用仓库，请联系管理员授权。"}
                  </p>
                )}
                {requests.map((t) => (
                  <div key={t.ID} className="pj-row">
                    <div>{access.catalog.get(t.Repo)?.Path}</div>
                    {t.Access === "read_write" ? "读写" : "只读"} · 待审批
                  </div>
                ))}
                {[...access.effective.values()].map((r) => {
                  const ready = rows.find(
                    (w) =>
                      w.spec.repositoryBindingId === r.ID &&
                      w.status === "ready" &&
                      w.activeRuntimeId,
                  );
                  return (
                    <div className="pj-row" key={r.ID}>
                      <div>
                        <b>{r.Path}</b>
                      </div>
                      <span className="work-access">
                        {r.Access === "read_write" ? "读写" : "只读"}
                      </span>
                      {manage &&
                        r.Access !== "read_write" &&
                        access.catalog.get(r.ID)?.Access === "read_write" &&
                        !requests.some((t) => t.Repo === r.ID) && (
                          <RequestButton
                            kind="repo"
                            repo={r.ID}
                            {...requestProps}
                          />
                        )}
                      {!machine || provisioning ? (
                        <a href="#code/environments">
                          {provisioning || cloud?.State === "approved"
                            ? "查看创建进度"
                            : cloud
                              ? "云开发机待审批"
                              : "申请云开发机"}
                        </a>
                      ) : ready ? (
                        <a
                          href={
                            "/code/?workspace=" +
                            encodeURIComponent(ready.workspaceId)
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          进入工作台
                        </a>
                      ) : (
                        manage && (
                          <Button
                            unstyled
                            className="pj-main"
                            onClick={() => void launch(r.ID)}
                          >
                            开始开发
                          </Button>
                        )
                      )}
                    </div>
                  );
                })}
              </section>
            )
          )}
          {busy && (
            <p role="status">
              {launching ||
                (isMachine ? "正在获取开发机信息…" : "正在获取仓库信息…")}
            </p>
          )}
        </fieldset>
      </div>
      {isMachine && detail === "delegate" && delegation}
    </>
  );
}
