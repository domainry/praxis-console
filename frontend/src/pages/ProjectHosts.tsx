import { storageNotice, storageSample } from "./machineStorage";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { useState } from "react";
import { Server, CheckCircle2, CircleAlert } from "lucide-react";
import type { Change, Person, Plan } from "./projectDelivery";

const reasons: Record<string, string> = {
  paused: "已停止调度 · 已分配的开发机不受影响",
  registration: "待登记 · 请在主机运行安装脚本",
  heartbeat: "等待首次心跳",
  monitor_only: "仅监控 · 运行环境尚未支持工作台连接",
  offline: "暂不可用 · 请检查主机网络和节点服务",
  profile: "请运维核对标准开发机规格",
  capacity: "资源不足 · 请释放空间或增加容量",
  isolation: "请运维检查容器驱动、加密连接及磁盘配额",
};
export function hostStatus(h: NonNullable<Plan["Nodes"]>[number]) {
  return h.Blocker === "" ? "可分配" : (reasons[h.Blocker] ?? "待重新检查");
}
function Installer({ id }: { id: string }) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(id))
    return <p>请联系运维核对主机登记信息。</p>;
  const script = [
    "#!/bin/sh",
    "set -eu",
    'cd "$(dirname "$0")"',
    'test "$(uname -s)" = Linux || exit 1',
    "test -x ./bin/praxis-node && test -x ./install.sh || exit 1",
    'for file in control-enrollment-key control-command-trust-bundle.json runtime-admission-trust-bundle.json; do test -s "./$file" || { echo "Missing $file"; exit 1; }; done',
    'echo "Control HTTPS URL"; read -r control',
    'case "$control" in https://?*) ;; *) exit 1 ;; esac',
    ...(id.startsWith("pool-")
      ? [
          'echo "Identity HTTPS host (DNS name only, port 443)"; read -r target',
          'case "$target" in *[!a-zA-Z0-9.-]*|.*|*.|*..*) exit 1 ;; *.*) ;; *) exit 1 ;; esac',
          'echo "Additional approved HTTPS hosts, comma-separated (optional, omit Identity)"; read -r destinations',
        ]
      : [
          'echo "Egress broker image with SHA256"; read -r target',
          'case "$target" in *@sha256:*|sha256:*) ;; *) exit 1 ;; esac',
          'echo "Approved destination hosts, comma-separated"; read -r destinations',
          'test -n "$destinations" || exit 1',
        ]),
    'echo "Persistent data mount"; read -r PRAXIS_VOLUME_DATA_DIR',
    "export PRAXIS_VOLUME_DATA_DIR",
    "export PRAXIS_RUNTIME_ENGINE=podman-crun",
    'echo "Cloud provider (leave empty for on-premises)"; read -r PRAXIS_CLOUD_PROVIDER',
    'if [ -n "$PRAXIS_CLOUD_PROVIDER" ]; then',
    '  echo "Region"; read -r PRAXIS_CLOUD_REGION',
    '  echo "Zone (optional)"; read -r PRAXIS_CLOUD_ZONE',
    "  export PRAXIS_CLOUD_PROVIDER PRAXIS_CLOUD_REGION PRAXIS_CLOUD_ZONE",
    "fi",
    ...(id.startsWith("pool-")
      ? [
          './bin/praxis-node check-member-egress "$target" "$destinations"',
          "test -x ./install-member-gate.sh || exit 1",
          'sudo ./install-member-gate.sh "$(id -un)" ' +
            id +
            ' "$PRAXIS_VOLUME_DATA_DIR" ./control-command-trust-bundle.json < ./runtime-admission-trust-bundle.json',
        ]
      : []),
    "sudo ./install-host-firewall.sh",
    "PRAXIS_NODE_ID=" +
      id +
      ' ./install.sh "$control" ./control-enrollment-key ./control-command-trust-bundle.json ./runtime-admission-trust-bundle.json "$target" "$destinations"',
    "systemctl --user is-active praxis-node.service",
    "",
  ].join("\n");
  return (
    <details>
      <summary>Linux 宿主机安装说明</summary>
      <p>
        仅用于新主机。将脚本放到本次发布的 Praxis Node 解压目录。由运维准备
        {id.startsWith("pool-")
          ? "此节点专属登记密钥（禁止复制平台主密钥）"
          : "登记密钥"}
        和两份信任文件。节点状态保存在本机 SQLite
        数据库中。脚本将安装主机防火墙及用户服务，请先核对网络策略。
      </p>
      {id.startsWith("pool-") && (
        <ol>
          <li>
            请先核验安装包和 Control 公钥，准备启用项目配额的独立 XFS
            数据盘。脚本会安装按需启动的成员配额服务。 在目标主机用安装账号运行{" "}
            <code>./bin/praxis-node node-public-key</code>
            ，将输出的公钥交给平台运维。
          </li>
          <li>
            运维在 Control 主机核对节点和公钥后，用 Control
            可执行文件签发凭据，参数为{" "}
            <code>--issue-node-key {id} 节点公钥 control-enrollment-key</code>。
          </li>
          <li>
            通过安全通道把生成的文件放到目标主机安装目录，权限设为 0600。请在 14
            分钟内完成首次登记。过期后重新签发，保留原节点公钥。
          </li>
        </ol>
      )}
      <p>
        在目标主机运行 <code>sh connect-node.sh</code>
        ，按提示输入控制服务地址、
        {id.startsWith("pool-")
          ? "身份服务域名和其他允许访问的域名。身份服务只填域名，需与 Control 配置的公开 HTTPS 地址一致，使用 443 端口。"
          : "出口镜像和允许访问的域名。"}
        再填写数据盘挂载点和部署位置。完成后返回本页刷新。
      </p>
      <a
        download="connect-node.sh"
        href={"data:text/plain;charset=utf-8," + encodeURIComponent(script)}
      >
        下载 Linux 安装脚本
      </a>
      <p>
        个人 macOS / Windows 电脑无需接入企业共享资源池，请在 Praxis
        桌面客户端中选择“本机开发”完成一键初始化。
      </p>
    </details>
  );
}
function NewHost({
  save,
  busy,
}: {
  save: (change: Change) => Promise<boolean>;
  busy?: boolean;
}) {
  const [name, setName] = useState("");
  const [hostAddr, setHostAddr] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [dataDir, setDataDir] = useState("/data/praxis");
  const [fingerprint, setFingerprint] = useState("");
  const blockedAddr =
    /^(169\.254\.|100\.100\.100\.200$|127\.|0\.|::1$|fd00:ec2::254$)/i.test(
      hostAddr.trim(),
    );
  const badDataDir =
    dataDir.trim() !== "" &&
    (!dataDir.startsWith("/") ||
      dataDir === "/" ||
      dataDir.includes("..") ||
      !/^\/[A-Za-z0-9/_.-]+$/.test(dataDir));
  const badFingerprint =
    fingerprint.trim() !== "" &&
    !/^SHA256:[A-Za-z0-9+/=]{16,120}$/.test(fingerprint.trim());
  const valid =
    name.trim().length > 0 &&
    name.length <= 60 &&
    !/[\x00-\x1f]/.test(name) &&
    !blockedAddr &&
    !badDataDir &&
    !badFingerprint;
  return (
    <details className="pj-note">
      <summary>接入新主机</summary>
      <p>
        企业云端资源池仅接入 SSH 可达的 Linux
        宿主机（公有云、私有云或物理机）及已挂载 XFS 数据盘。个人 macOS /
        Windows 电脑请通过桌面客户端“本机开发”使用，不登记为共享资源池节点。
      </p>
      <label>
        主机名称
        <Input
          value={name}
          disabled={busy}
          maxLength={60}
          placeholder="例如 支付研发一号机"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        主机地址（可选，用于预检核对）
        <Input
          value={hostAddr}
          disabled={busy}
          maxLength={253}
          placeholder="例如 10.0.1.100"
          onChange={(e) => setHostAddr(e.target.value)}
        />
      </label>
      {blockedAddr && (
        <p role="alert">禁止接入云元数据、链路本地或回环地址。</p>
      )}
      <label>
        SSH 端口
        <Input
          value={sshPort}
          disabled={busy}
          maxLength={5}
          placeholder="22"
          onChange={(e) => setSshPort(e.target.value)}
        />
      </label>
      <label>
        数据盘目录
        <Input
          value={dataDir}
          disabled={busy}
          maxLength={256}
          placeholder="/data/praxis"
          onChange={(e) => setDataDir(e.target.value)}
        />
      </label>
      {badDataDir && (
        <p role="alert">数据盘目录必须为合法的 Linux 绝对路径，不能包含 ..。</p>
      )}
      <label>
        SSH 主机指纹（可选，固定 SHA256 指纹）
        <Input
          value={fingerprint}
          disabled={busy}
          maxLength={128}
          placeholder="SHA256:..."
          onChange={(e) => setFingerprint(e.target.value)}
        />
      </label>
      {badFingerprint && (
        <p role="alert">主机指纹必须以 SHA256: 开头且不含空白字符。</p>
      )}
      <Button
        unstyled
        disabled={!valid || busy}
        onClick={async () => {
          if (
            await save({
              action: "register_node",
              source: name.trim(),
              reason: hostAddr.trim()
                ? `登记资源池主机 ${hostAddr.trim()}:${sshPort || "22"} (${dataDir || "/data/praxis"})`
                : "登记资源池主机",
            })
          ) {
            setName("");
            setHostAddr("");
            setFingerprint("");
          }
        }}
      >
        登记主机
      </Button>
    </details>
  );
}
const machineStates: Record<string, string> = {
  ready: "运行中",
  stopping: "停机中",
  stopped: "已停止 · 保留额度",
  provisioning: "分配中",
  starting: "启动中",
  failed: "启动失败",
};
const gib = (bytes: number) =>
  (bytes / 2 ** 30).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) +
  " GiB";

export function ProjectHosts({
  mode = "pool",
  plan,
  people = [],
  save,
  busy,
  refresh,
}: {
  mode?: "hosts" | "pool";
  plan: Plan;
  people?: Person[];
  save?: (change: Change) => Promise<boolean>;
  busy?: boolean;
  refresh: () => void;
}) {
  const [removing, setRemoving] = useState(false);
  const [pending, setPending] = useState("");
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const nodes = plan.Nodes ?? [];
  const machines = Object.entries(plan.Machines ?? {});
  if (mode === "hosts") {
    const names = new Map(people.map((p) => [p.user_id, p.name]));
    const waiting = plan.Requests.filter(
      (r) => r.Cloud && r.State === "approved" && !plan.Machines?.[r.User],
    );
    const rows = [
      ...machines.map(([id, m]) => ({
        id,
        image: m.ImageReference,
        updated: m.UpdatedAtMS,
        host: m.Host || "未关联宿主机",
        status: storageNotice(m) || (machineStates[m.State] ?? "待核对"),
        limitAlert: m.LimitAlertAtMS,
        sample: storageSample(m),
        cpu: m.CPU,
        memory: m.MemoryBytes,
        disk: m.VolumeBytes,
        pids: m.PIDLimit,
      })),
      ...waiting.map((r) => ({
        id: r.User,
        image: r.Environment?.Name,
        updated: undefined,
        host: "尚未分配",
        status: "已批准 · 等待调度",
        limitAlert: undefined,
        sample: "",
        cpu: r.CPU,
        memory: r.MemoryGiB * 2 ** 30,
        disk: r.VolumeBytes,
        pids: r.PIDLimit,
      })),
    ].filter(({ id, host }) =>
      [id, names.get(id), host].some((value) =>
        value?.toLowerCase().includes(search.trim().toLowerCase()),
      ),
    );
    return (
      <>
        <div className="pj-bar">
          <h2>
            已分配 {machines.length} 台 · 等待调度 {waiting.length} 台
          </h2>
          <Button unstyled onClick={refresh}>
            刷新
          </Button>
        </div>
        <Input
          aria-label="搜索开发主机"
          placeholder="搜索成员或宿主机"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="pj-machines">
          <table aria-label="成员开发主机">
            <thead>
              <tr>
                <th>成员</th>
                <th>状态</th>
                <th>宿主机</th>
                <th>环境镜像</th>
                <th>vCPU</th>
                <th>内存</th>
                <th>个人磁盘</th>
                <th>进程上限</th>
                <th>最近更新</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <b>{names.get(row.id) || row.id}</b>
                  </td>
                  <td>
                    {row.status}
                    {row.limitAlert ? (
                      <div role="alert" className="pj-error">
                        资源限额校验失败
                        <br />
                        <small>{new Date(row.limitAlert).toLocaleString("zh-CN")}</small>
                      </div>
                    ) : null}
                  </td>
                  <td>{row.host}</td>
                  <td>{row.image || "—"}</td>
                  <td>{row.cpu}</td>
                  <td>{gib(row.memory)}</td>
                  <td>
                    {row.disk ? gib(row.disk) : "待确认"}
                    {row.sample && (
                      <div>
                        <small>{row.sample}</small>
                      </div>
                    )}
                  </td>
                  <td>{row.pids ?? "—"}</td>
                  <td>
                    {row.updated
                      ? new Date(row.updated).toLocaleString("zh-CN")
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <p>
              {search.trim()
                ? "没有匹配的开发主机"
                : "暂无开发主机。成员申请通过后会在这里显示。"}
            </p>
          )}
        </div>
        <p>
          同一成员的所有项目共用一份额度。可在成员管理中指定允许分配的宿主机。
        </p>
      </>
    );
  }
  const ready = nodes.filter((h) => h.Blocker === "");
  return (
    <>
      <div className="pj-bar">
        <h2>
          企业资源池 · {ready.length} / {nodes.length} 台可分配
        </h2>
        <Button unstyled onClick={refresh}>
          重新检查
        </Button>
      </div>
      {plan.RequireIsolatedKernel ? (
        <p role="alert">
          企业策略要求独立内核，当前轻量节点无法承接这些开发机。
        </p>
      ) : (
        <p>
          同一企业的成员共享宿主机内核，每人使用独立账号和个人存储。仅接入同一信任范围内的成员。
        </p>
      )}
      {save && <NewHost save={save} busy={busy} />}
      {!nodes.length && <p>暂无宿主机，请先接入一台 Linux 主机。</p>}
      {nodes.map((h) => {
        const assigned = machines.filter(([, m]) => m.NodeID === h.ID);
        return (
          <div className="pj-row" key={h.ID}>
            <Server />
            <div>
              <b>{h.Name}</b>{" "}
              <code className="pj-node-id" title="稳定节点 ID">
                {h.ID}
              </code>
              <p>{hostStatus(h)}</p>
              {!!h.LastSeenAtMS && (
                <p>
                  最近心跳 {new Date(h.LastSeenAtMS).toLocaleString("zh-CN")}
                </p>
              )}
              {h.Fresh && h.Blocker === "" && (
                <p>
                  可分配 {h.CPU / 1000} vCPU · 内存 {gib(h.Memory)} · 磁盘{" "}
                  {gib(h.Disk)}
                </p>
              )}
              {h.Blocker === "registration" && <Installer id={h.ID} />}
            </div>
            <div>
              <b>{assigned.length} 台开发机</b>
              <p>
                已预留 {assigned.reduce((v, [, m]) => v + m.CPU, 0)} vCPU · 内存{" "}
                {gib(assigned.reduce((v, [, m]) => v + m.MemoryBytes, 0))} ·
                磁盘 {gib(assigned.reduce((v, [, m]) => v + m.VolumeBytes, 0))}
              </p>
              {assigned.length > 0 && (
                <p>仍有运行或休眠中的开发机，禁止直接移除宿主机。</p>
              )}
            </div>
            {save &&
              (pending === h.ID ? (
                <div>
                  <p>
                    {removing
                      ? "仅从资源池移除。请另行停用节点服务并回收凭据，主机数据不会删除。"
                      : h.Paused
                        ? "恢复后将重新检查主机容量和隔离条件。"
                        : "仅停止分配新开发机，现有开发机继续运行。"}
                  </p>
                  <Input
                    aria-label="调度变更原因"
                    placeholder="填写变更原因"
                    maxLength={512}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                  <Button
                    unstyled
                    disabled={busy}
                    onClick={() => setPending("")}
                  >
                    取消
                  </Button>
                  <Button
                    unstyled
                    disabled={busy || !reason.trim()}
                    onClick={async () => {
                      if (
                        await save({
                          action: removing
                            ? "remove_node"
                            : h.Paused
                              ? "resume_node"
                              : "pause_node",
                          source: h.ID,
                          reason: reason.trim(),
                        })
                      )
                        setPending("");
                    }}
                  >
                    {removing
                      ? "确认移除"
                      : h.Paused
                        ? "确认恢复调度"
                        : "确认停止调度"}
                  </Button>
                </div>
              ) : (
                <div>
                  <Button
                    unstyled
                    disabled={busy}
                    onClick={() => {
                      setRemoving(false);
                      setReason("");
                      setPending(h.ID);
                    }}
                  >
                    {h.Paused ? "恢复调度" : "停止调度"}
                  </Button>
                  {h.Paused && h.ID.startsWith("pool-") && !assigned.length && (
                    <Button
                      unstyled
                      disabled={busy}
                      onClick={() => {
                        setRemoving(true);
                        setReason("");
                        setPending(h.ID);
                      }}
                    >
                      移出资源池
                    </Button>
                  )}
                </div>
              ))}
            {h.Blocker === "" ? (
              <CheckCircle2 aria-label="可分配" />
            ) : (
              <CircleAlert aria-label="需要处理" />
            )}
          </div>
        );
      })}
      <a href="#operations/hosts">查看成员开发主机</a>
    </>
  );
}
