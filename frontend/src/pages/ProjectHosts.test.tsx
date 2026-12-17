import { MemberPlacement } from "./RepositoryAccess";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectHosts } from "./ProjectHosts";
import type { Plan } from "./projectDelivery";
const plan: Plan = {
  Revision: 4,
  Admin: true,
  Packages: [{ Name: "开发", Role: "", Repos: [] }],
  Seats: [],
  Requests: [],
  Exits: [],
  Nodes: ["", "capacity", "registration"].map((Blocker, i) => ({
    ID: "node-" + i,
    Name: "机器" + i,
    Status: "online",
    Fresh: true,
    CPU: 3000,
    Memory: 2 ** 32,
    Disk: 2 ** 36,
    Blocker,
  })),
};
afterEach(cleanup);
it("stores host selection for one member", async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  const user = userEvent.setup();
  render(
    <MemberPlacement plan={plan} save={save} user="employee" name="张三" />,
  );
  await user.click(screen.getByRole("combobox"));
  await user.click(await screen.findByRole("option", { name: "指定可用主机" }));
  expect(
    screen.getByRole("checkbox", { name: /机器1/ }).hasAttribute("disabled"),
  ).toBe(true);
  await user.click(screen.getByRole("checkbox", { name: /机器0/ }));
  await user.type(screen.getByLabelText("变更原因"), "本地验收");
  const button = screen.getByRole("button", { name: "保存分配规则" });
  expect(button.hasAttribute("disabled")).toBe(false);

  await user.click(button);
  expect(save).toHaveBeenCalledWith({
    action: "placement",
    user: "employee",
    nodes: [{ id: "node-0" }],
    reason: "本地验收",
  });
});
it("saves a tenant registration and only offers installation for a pending host", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue(true);
  render(<ProjectHosts save={save} plan={plan} refresh={vi.fn()} />);
  await user.click(screen.getByText("接入新主机"));
  await user.type(screen.getByLabelText("主机名称"), "研发机");
  await user.click(screen.getByText("登记主机"));
  const file = (name: string) =>
    decodeURIComponent(
      screen.getByText(name).getAttribute("href")!.split(",")[1],
    );
  expect(save).toHaveBeenCalledWith({
    action: "register_node",
    source: "研发机",
    reason: "登记资源池主机",
  });
  expect(file("下载 Linux 安装脚本")).toContain("PRAXIS_VOLUME_DATA_DIR");
  expect(file("下载 Linux 安装脚本")).toContain("PRAXIS_NODE_ID=node-2 ./install.sh");
  expect(screen.queryByText("下载 macOS 安装脚本")).toBeNull();
  expect(screen.queryByText("下载 Windows 安装脚本")).toBeNull();
});

it("shows the member reservation separately from host registration", async () => {
  const data = {
    ...plan,
    Machines: {
      alice: {
        Host: "机器0",
        NodeID: "node-0",
        CPU: 2,
        MemoryBytes: 4 * 2 ** 30,
        VolumeBytes: 20 * 2 ** 30,
        State: "stopped",
      },
    },
  };
  const { rerender } = render(
    <ProjectHosts mode="hosts" plan={data} refresh={vi.fn()} />,
  );
  expect(screen.queryByText("接入新主机")).toBeNull();
  expect(screen.getByText("已停止 · 保留额度")).toBeTruthy();
  expect(screen.getByText("20 GiB")).toBeTruthy();
  await userEvent.type(screen.getByLabelText("搜索开发主机"), "bob");
  expect(screen.queryByText("alice")).toBeNull();
  rerender(<ProjectHosts mode="pool" plan={data} refresh={vi.fn()} />);
  expect(screen.getByText("node-0")).toBeTruthy();
  expect(screen.getByText(/已预留 2 vCPU/)).toBeTruthy();
  expect(
    screen.getByText("仍有运行或休眠中的开发机，禁止直接移除宿主机。"),
  ).toBeTruthy();
  expect(screen.queryByRole("table", { name: "成员开发主机" })).toBeNull();
});

it("requires a reason and targets the exact node when pausing scheduling", async () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    <ProjectHosts plan={plan} mode="pool" save={save} refresh={vi.fn()} />,
  );
  const user = userEvent.setup();
  await user.click(screen.getAllByText("停止调度")[1]);
  expect(screen.getByText("确认停止调度").hasAttribute("disabled")).toBe(true);
  await user.type(screen.getByLabelText("调度变更原因"), "维护");
  await user.click(screen.getByText("确认停止调度"));
  expect(save).toHaveBeenCalledWith({
    action: "pause_node",
    source: "node-1",
    reason: "维护",
  });
});

it("describes the shared kernel without offering unsupported drivers or policy downgrades", () => {
  const props = { mode: "pool" as const, save: vi.fn(), refresh: vi.fn() };
  const { rerender } = render(<ProjectHosts plan={plan} {...props} />);
  expect(screen.getByText(/共享宿主机内核/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /独立内核/ })).toBeNull();
  rerender(
    <ProjectHosts plan={{ ...plan, RequireIsolatedKernel: true }} {...props} />,
  );
  expect(screen.getByText(/当前轻量节点无法承接/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /共享内核/ })).toBeNull();
  expect(props.save).not.toHaveBeenCalled();
});

it("blocks cloud metadata addresses and invalid data dirs in SSH host form", async () => {
  const save = vi.fn().mockResolvedValue(true);
  render(
    <ProjectHosts plan={plan} mode="pool" save={save} refresh={vi.fn()} />,
  );
  const user = userEvent.setup();
  await user.click(screen.getByText("接入新主机"));
  await user.type(screen.getByLabelText("主机名称"), "测试机");
  await user.type(
    screen.getByLabelText("主机地址（可选，用于预检核对）"),
    "169.254.169.254",
  );
  expect(
    screen.getByText("禁止接入云元数据、链路本地或回环地址。"),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "登记主机" }).hasAttribute("disabled"),
  ).toBe(true);
});

it("instructs operators to issue a scoped pool key and install podman-crun", () => {
  const id = "pool-" + "1".repeat(32);
  render(
    <ProjectHosts
      plan={{ ...plan, Nodes: [{ ...plan.Nodes![2], ID: id }] }}
      refresh={vi.fn()}
    />,
  );
  expect(screen.getByText(/--issue-node-key/).textContent).toContain(id);
  const script = decodeURIComponent(
    screen.getByText("下载 Linux 安装脚本").getAttribute("href")!.split(",")[1],
  );
  expect(script).toContain("export PRAXIS_RUNTIME_ENGINE=podman-crun");
  expect(script).toContain("PRAXIS_NODE_ID=" + id + " ./install.sh");
  expect(script).toContain("PRAXIS_CLOUD_REGION");
  expect(script).toContain("Identity HTTPS host");
  expect(script).toContain('check-member-egress "$target" "$destinations"');
  expect(script.indexOf("check-member-egress")).toBeLessThan(script.indexOf("sudo "));
  expect(script).not.toContain("Egress broker image");
  expect(script).toContain('"$target" "$destinations"');
  expect(script).not.toContain("PRAXIS_RUNTIME_VOLUME_DRIVER");
  expect(script).toContain(
    'sudo ./install-member-gate.sh "$(id -un)" ' +
      id +
      ' "$PRAXIS_VOLUME_DATA_DIR" ./control-command-trust-bundle.json < ./runtime-admission-trust-bundle.json',
  );
});

it("distinguishes file exhaustion from byte pressure in the host list", () => {
  const alice = {
    Host: "机器0",
    State: "failed",
    CPU: 1,
    MemoryBytes: 2 ** 30,
    VolumeBytes: 20 * 2 ** 30,
    PIDLimit: 128,
    DiskUsedBytes: 18 * 2 ** 30,
    DiskPressureLevel: 90,
    DiskMeasuredAtMS: 1700000000000,
    LimitAlertAtMS: 1700000000000,
  };
  const hosts = (m: typeof alice & { DiskInodesFree?: number }) => (
    <ProjectHosts
      mode="hosts"
      plan={{ ...plan, Machines: { alice: m } }}
      refresh={vi.fn()}
    />
  );
  const { rerender } = render(hosts(alice));
  expect(screen.getByText("进程上限")).toBeTruthy();
  expect(screen.getByText("128")).toBeTruthy();
  expect(screen.getByText("资源限额校验失败")).toBeTruthy();
  expect(screen.getByText(/磁盘用量已达到 90%/)).toBeTruthy();
  expect(screen.getByText(/记录用量 18.00 GiB/)).toBeTruthy();
  rerender(hosts({ ...alice, LimitAlertAtMS: 0, DiskPressureLevel: 100, DiskInodesFree: 0 }));
  expect(screen.queryByText("资源限额校验失败")).toBeNull();
  expect(screen.getByText(/文件数量已达上限，已锁定启动/)).toBeTruthy();
  rerender(
    hosts({
      ...alice,
      DiskPressureLevel: 100,
      DiskUsedBytes: alice.VolumeBytes,
    }),
  );
  expect(screen.getByText(/磁盘空间已满，已锁定启动/)).toBeTruthy();
});
