import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RepositoryAccess } from "./RepositoryAccess";

afterEach(cleanup);

it("searches by email and only saves the selected repository grant after confirmation", async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue(true);
  const { container } = render(
    <RepositoryAccess
      entry="仓库权限"
      target="repo"
      plan={{
        Admin: true,
        Revision: 1,
        Packages: [],
        Seats: [],
        Requests: [],
        Exits: [],
      }}
      orgs={[]}
      people={[
        {
          name: "Alice",
          email: "alice@example.org",
          user_id: "dev",
          status: "active",
        },
      ]}
      repos={[{ ID: "repo", Access: "read_only", Path: "team/project" }]}
      save={save}
    />,
  );
  expect(
    container.querySelector(
      "select:not([aria-hidden=true]),input[type=datetime-local]",
    ),
  ).toBeNull();
  await user.type(screen.getByRole("combobox", { name: "选择成员" }), "alice@");
  fireEvent.click(screen.getByRole("option", { hidden: true }));
  await user.type(screen.getByPlaceholderText("至少填写 3 个字"), "权限验证");
  const button = (name: string) => screen.getByRole("button", { name });
  await user.click(button("保存权限"));
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "team/project 的只读权限授予 Alice",
  );
  await user.click(button("取消"));
  expect(save).not.toHaveBeenCalled();
  await user.click(button("保存权限"));
  await user.click(button("确认"));
  expect(save).toHaveBeenCalledExactlyOnceWith([
    {
      action: "grant_repository",
      user: "dev",
      repos: [{ id: "repo", access: "read_only" }],
      reason: "权限验证",
      until: undefined,
    },
  ]);
});
