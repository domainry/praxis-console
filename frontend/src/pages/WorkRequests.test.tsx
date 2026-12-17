import * as projectDelivery from "./projectDelivery";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, screen, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WorkRequests } from "./WorkRequests";
import { workAccess } from "./workAccess";
import { WorkEnvironments } from "./WorkEnvironments";
import type { delivery, Plan } from "./projectDelivery";
type API = ReturnType<typeof delivery>;
const repo = { ID: "repo", Path: "company/pay" };
const plan: Plan = {
  Admin: false,
  Revision: 1,
  Seats: [{ User: "dev", Package: "review", Until: "", Inherited: true }],
  Requests: [],
  Exits: [],
  Packages: [
    {
      Name: "review",
      Role: "",

      Repos: [{ ...repo, Access: "read_only" }],
    },
    {
      Name: "dev",
      Role: "",

      Repos: [{ ...repo, Access: "read_write" }],
    },
  ],
};
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("only shows authorized repositories and considers expiry and temporary write upgrades", () => {
  const ticket = {
    ID: "a",
    Repo: "repo",
    User: "dev",
    State: "approved",
    Until: "2099-01-01",
    Access: "read_write",
    Days: 7,
    CPU: 0,
    MemoryGiB: 0,
    Reason: "开发",
    Decision: "同意",
  };
  const work = workAccess({ ...plan, Requests: [ticket] }, "dev");
  expect(work.effective.size).toBe(1);
  expect(work.effective.get("repo")?.Access).toBe("read_write");
  expect(
    workAccess(
      { ...plan, Requests: [{ ...ticket, Until: "2000-01-01" }] },
      "dev",
    ).effective.get("repo")?.Access,
  ).toBe("read_only");
  expect(workAccess(plan, "peer").effective.size).toBe(0);
});
it.each(["7", "永久"])(
  "sends the selected repository duration %s",
  async (duration) => {
    const user = userEvent.setup();
    const submit = vi.fn().mockResolvedValue(true);
    render(
      <WorkRequests
        context={{
          kind: "repo",
          close: vi.fn(),
          busy: false,
          error: "",
          title: "申请仓库权限",
        }}
        canApply
        quotaOnly={false}
        me="dev"
        quota={false}
        api={{} as API}
        plan={plan}
        submit={submit}
      />,
    );
    await user.click(screen.getByRole("combobox",{name:/代码仓库/}));
    await user.click(await screen.findByRole("option",{name:/company\/pay/}));
    await user.click(screen.getByRole("combobox",{name:/有效期/}));
    await user.click(await screen.findByRole("option",{name:duration==="永久"?"永久":"批准后 7 天"}));
    await user.type(screen.getByRole("textbox"), "业务开发测试");
    await user.click(screen.getByText("提交申请"));
    expect(submit).toHaveBeenCalledWith({
      source: "repo",
      ...(duration === "永久" ? { permanent: true } : { days: 7 }),
      reason: "业务开发测试",
      action: "request",
      access: "read_write",
    });
  },
);
it.each([
  ["code/environments", "我的开发机"],
  ["work/repositories", "我的仓库"],
] as const)("renders %s as a standalone page", async (page, title) => {
  render(
    <WorkEnvironments
      page={page}
      session={
        { user: { id: "dev" } } as React.ComponentProps<
          typeof WorkEnvironments
        >["session"]
      }
      modules={[]}
    />,
  );
  expect(
    await screen.findByRole("heading", { level: 1, name: title }),
  ).toBeTruthy();
  expect(screen.queryByRole("tablist")).toBeNull();
  expect(screen.queryByText(/工作区/)).toBeNull();
});
it("keeps request history free of duplicate headings and creation controls", () => {
  render(
    <WorkRequests
      canApply
      quotaOnly={false}
      me="dev"
      quota={false}
      api={{} as API}
      plan={plan}
      submit={vi.fn()}
    />,
  );
  expect(screen.getByText("全部申请")).toBeTruthy();
  expect(screen.queryByText(/发起申请|申请记录/)).toBeNull();
});

it("requests a new cloud container without sending upgrade fields", async () => {
  const user = userEvent.setup();
  const submit = vi.fn().mockResolvedValue(true);
  render(
    <WorkRequests
      context={{
        kind: "cloud",
        close: vi.fn(),
        busy: false,
        error: "",
        title: "申请云开发机",
      }}
      canApply
      quotaOnly={false}
      me="dev"
      quota={false}
      api={{} as API}
      plan={{
        ...plan,
        CloudCatalog: {Environments:[{ID:"base",Name:"标准环境"},{ID:"python",Name:"Python"}],Profiles:[{ExecutionProfile:"standard",
          CPU: 2,
          MemoryBytes: 2 ** 31,
          VolumeBytes: 20 * 2 ** 30,
        },{ExecutionProfile:"large",CPU:4,MemoryBytes:8*2**30,VolumeBytes:50*2**30}]},
      }}
      submit={submit}
    />,
  );
  await user.click(screen.getByRole("combobox",{name:/资源规格/}));
  await user.click(await screen.findByRole("option",{name:/4 核/}));
  await user.click(screen.getByRole("combobox",{name:/开发环境/}));
  await user.click(await screen.findByRole("option",{name:"Python"}));
  await user.type(screen.getByRole("textbox"), "研发联调");
  await user.click(screen.getByText("提交申请"));
  expect(submit).toHaveBeenCalledWith({
    action: "request_cloud",profile:"large",environment:"python",
    reason: "研发联调",
  });
});

it("includes personal quota requests in all requests and filters them by status", async () => {
  const user = userEvent.setup();
  const topups = vi.fn(async (_page: number, status?: string) => ({
    items: status === "rejected" ? [] : [{
      request_id: "q1", reason: "增加本月额度", requested_delta_units: 10,
      status: "pending", target_period: "2026-12", review_note: "",
    }],
    total: status === "rejected" ? 0 : 1,
  }));
  render(<WorkRequests canApply quotaOnly={false} me="dev" quota
    api={{ topups } as unknown as API} plan={plan} submit={vi.fn()} />);
  expect(await screen.findByText("增加本月额度")).toBeTruthy();
  expect(screen.queryByText("暂无符合条件的申请。")).toBeNull();
  await user.click(screen.getByRole("button", { name: "已驳回" }));
  expect(await screen.findByText("暂无符合条件的申请。")).toBeTruthy();
  expect(topups).toHaveBeenLastCalledWith(1, "rejected");
  await user.click(screen.getByRole("button", { name: "额度申请" }));
  expect(await screen.findByText("增加本月额度")).toBeTruthy();
});

it("shows a personal limit alert separately from a full disk", async () => {
  const machine = {
    Host: "test", State: "stopped", CPU: 1,
    MemoryBytes: 2 ** 30, VolumeBytes: 20 * 2 ** 30,
    LimitAlertAtMS: 1700000000000,
  };
  const api = vi.spyOn(projectDelivery, "delivery").mockReturnValue({
    plan: async () => ({ ...plan, Machines: { dev: machine } }),
  } as unknown as API);
  try {
    render(
      <WorkEnvironments
        page="code/environments"
        session={{ user: { id: "dev" } } as React.ComponentProps<typeof WorkEnvironments>["session"]}
        modules={[]}
      />,
    );
    expect(await screen.findByText(/资源限额校验失败/)).toBeTruthy();
    expect(screen.queryByText(/已锁定启动|磁盘空间已满/)).toBeNull();
  } finally {
    api.mockRestore();
  }
});

it("shows an upgrade as in progress until readiness is confirmed", async () => {
  const ticket = {
    ID: "resize", State: "applying", User: "dev", CPU: 4, MemoryGiB: 8,
    Reason: "编译", Access: "", Days: 0, Repo: "", Decision: "", Until: "",
  };
  const machine = {
    Host: "test", State: "provisioning", CPU: 4, MemoryBytes: 8 * 2 ** 30,
    VolumeBytes: 20 * 2 ** 30,
  };
  const current = { ...plan, Requests: [ticket], Machines: { dev: machine } };
  const history = render(<WorkRequests canApply quotaOnly={false} me="dev" quota={false}
    api={{} as API} plan={current} submit={vi.fn()} />);
  expect(screen.getByText("调整中，等待开发机就绪")).toBeTruthy();
  expect(screen.queryByText("已完成")).toBeNull();
  history.unmount();
  const api = vi.spyOn(projectDelivery, "delivery").mockReturnValue({
    plan: async () => current,
  } as unknown as API);
  try {
    render(<WorkEnvironments page="code/environments"
      session={{ user: { id: "dev" } } as React.ComponentProps<typeof WorkEnvironments>["session"]}
      modules={[]} />);
    expect(await screen.findByText(/4 核 .*8 GiB .*调整中，等待开发机就绪/)).toBeTruthy();
  } finally {
    api.mockRestore();
  }
});
