import { ConfirmButton } from "../components/ConfirmButton";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { useState } from "react";
import type { IdentitySession } from "../auth-client";
import type { ConsoleSourceModule } from "../modules/contracts";
import { AccessibleDialog } from "../components/AccessibleDialog";
import { delivery, type Plan, type PersonalDevice } from "./projectDelivery";

type Props = {
  session: IdentitySession;
  modules: ConsoleSourceModule[];
  plan: Plan;
  done: () => void;
};

function localKey(session: IdentitySession) {
  return JSON.stringify(["praxis-local", session.tenant_id, session.user.id]);
}
function localEntry(session: IdentitySession) {
  try {
    const entry = JSON.parse(localStorage.getItem(localKey(session)) ?? "null");
    if (typeof entry?.id === "string" && typeof entry?.path === "string")
      return entry as { id: string; path: string };
  } catch {}
}
function localFacts() {
  const os = /Mac/.test(navigator.platform)
    ? "macOS"
    : /Win/.test(navigator.platform)
      ? "Windows"
      : /Linux/.test(navigator.platform)
        ? "Linux"
        : "本机";
  const cpu = navigator.hardwareConcurrency;
  return cpu ? os + " · 浏览器可用 " + cpu + " 个逻辑处理器" : os;
}
function editorLink(path: string) {
  if (/^https?:\/\//i.test(path)) {
    try {
      const url = new URL(path);
      if (
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
        !url.username &&
        !url.password &&
        !/[?#\\]/.test(path)
      )
        return url.href;
    } catch {}
    return;
  }
  const folder = path.replaceAll("\\", "/");
  if (!/^(?:[a-zA-Z]:)?\/[^/]/.test(folder)) return;
  return (
    "vscode://file" +
    (folder.startsWith("/") ? "" : "/") +
    folder
      .split("/")
      .map((part, i) => (i === 0 ? part : encodeURIComponent(part)))
      .join("/")
  );
}
function remoteLink(value: string) {
  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !/[?#\\]/.test(value)
    )
      return url.href;
  } catch {}
}
export function RegisterDevice({ session, modules, plan, done }: Props) {
  const local = localEntry(session);
  const registered =
    local &&
    plan.Devices?.[session.user.id]?.some(
      (d) => d.Kind === "local" && d.Source === local.id,
    );
  const [open, show] = useState(false);
  const [remote, choose] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const link = remote ? remoteLink(address.trim()) : editorLink(address.trim());
  async function save() {
    if (!link || !name.trim() || busy) return;
    setBusy(true);
    try {
      let source = link;
      if (!remote) {
        source = local?.id ?? crypto.randomUUID();
        localStorage.setItem(
          localKey(session),
          JSON.stringify({ id: source, path: address.trim() }),
        );
      }
      await delivery(
        session,
        modules,
        new AbortController().signal,
        true,
      ).change(plan, {
        action: remote ? "register_remote" : "register_local",
        source,
        reason: name.trim(),
      });
      show(false);
      done();
    } catch {
      fail("登记失败，请检查是否重复登记，或刷新页面后重试。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        unstyled
        aria-label="注册个人开发机"
        onClick={() => {
          choose(!!registered);
          setName(registered ? "" : localFacts().split(" · ")[0] + " 开发机");
          setAddress("");
          fail("");
          show(true);
        }}
      >
        注册个人开发机
      </Button>
      {open && (
        <AccessibleDialog
          ariaLabel="注册个人开发机"
          className="pj"
          onClose={() => {
            if (!busy) show(false);
          }}
        >
          <div className="request-body">
            <h2>注册个人开发机</h2>
            <label>
              设备类型
              <Select
                disabled={busy}
                value={remote ? "remote" : "local"}
                onChange={(e) => {
                  choose(e.target.value === "remote");
                  setName("");
                  setAddress("");
                  fail("");
                }}
              >
                <option disabled={!!registered} value="local">
                  {registered ? "本机已登记" : "本机"}
                </option>
                <option value="remote">个人远程服务器</option>
              </Select>
            </label>
            <p>
              仅本人使用，无需审批。
              {remote
                ? "填写已部署的网页版 IDE 地址，不要包含密码或令牌。"
                : "填写本机 VS Code 目录或本机运行的网页版 IDE 地址。路径和地址仅保存在当前浏览器。"}
            </p>
            {!remote && <p>{localFacts()}</p>}
            <label>
              设备名称
              <Input
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              {remote ? "远程 IDE 地址" : "本机目录或 IDE 地址"}
              <Input
                maxLength={remote ? 191 : 1024}
                placeholder={
                  remote
                    ? "https://ide.example.com/"
                    : "/Users/me/code 或 D:\\code"
                }
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </label>
            {address && !link && (
              <p role="alert">
                {remote
                  ? "请输入不含凭据及参数的 HTTPS 地址。"
                  : "请输入绝对路径，或使用 localhost、127.0.0.1 的本机 IDE 地址。"}
              </p>
            )}
            {error && (
              <p role="alert" className="pj-error">
                {error}
              </p>
            )}
          </div>
          <div className="request-footer">
            <Button unstyled disabled={busy} onClick={() => show(false)}>
              取消
            </Button>
            <Button
              unstyled
              disabled={!link || !name.trim() || busy}
              className="pj-main"
              onClick={() => void save()}
            >
              确认注册
            </Button>
          </div>
        </AccessibleDialog>
      )}
    </>
  );
}

export function DeviceRow({
  device,
  session,
  plan,
  modules,
  manage,
  done,
}: Props & { device: PersonalDevice; manage: boolean }) {
  const local = localEntry(session);
  const remote = device.Kind === "remote";
  const href = remote
    ? remoteLink(device.Source)
    : local?.id === device.Source
      ? editorLink(local.path)
      : undefined;
  const [busy, lock] = useState(false);
  const [error, fail] = useState(false);
  async function remove() {
    lock(true);
    try {
      await delivery(
        session,
        modules,
        new AbortController().signal,
        true,
      ).change(plan, {
        action: "remove_device",
        reason: "移除个人开发机登记",
        source: device.ID,
      });
      if (!remote && local?.id === device.Source)
        localStorage.removeItem(localKey(session));
      done();
    } catch {
      fail(true);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="pj-bar personal-device">
      <div>
        <h2>{device.Name}</h2>
        <p>
          {remote ? "个人远程服务器" : "本机"} · 仅本人使用
          {!remote && href && " · " + localFacts()}
        </p>
      </div>
      <div className="machine-buttons">
        {manage && (
          <ConfirmButton
            disabled={busy}
            message="移除个人开发机登记？设备和文件会保留。"
            onConfirm={() => void remove()}
          >
            移除登记
          </ConfirmButton>
        )}
        {href ? (
          <a
            className="machine-enter"
            href={href}
            target={href.startsWith("vscode:") ? undefined : "_blank"}
            rel="noopener noreferrer"
          >
            {remote
              ? "打开远程 IDE"
              : href.startsWith("vscode:")
                ? "打开 VS Code"
                : "打开本机 IDE"}
          </a>
        ) : (
          <span>请在登记时的浏览器打开</span>
        )}
      </div>
      {error && <p role="alert">移除失败，请刷新重试。</p>}
    </div>
  );
}
