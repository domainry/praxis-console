"""Walk a deployed enterprise console with a full-access test tenant administrator."""

import argparse
import json
import os
import re
from getpass import getpass
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import Error, expect, sync_playwright


GROUP = "aside button.navigation-group-trigger"
PAGE_ERROR = re.compile(
    "加载失败|无法加载|无法读取|加载中|正在加载|无法获取|出现错误|请求失败|"
    "服务不可用|发生错误|无权访问|暂时不可用|没有权限|无法查询|正在获取|未找到页面|重试"
)


def discover_menu(page, labels):
    groups = page.locator(GROUP)
    groups.first.wait_for()
    expect(page.locator('aside a[href="#overview"]')).to_be_visible()
    directory = page.locator(".management-link")
    expect(directory).to_have_count(len(labels))
    hints = {}
    for entry in directory.all():
        name = entry.locator("strong").inner_text()
        if name in hints:
            raise ValueError(f"Ambiguous directory entry {name}")
        hint = entry.locator("small")
        expect(hint).to_have_text(re.compile(r"\S"))
        hints[name] = hint.inner_text()
    links = {"#overview": None}
    for index, group in enumerate(groups.all()):
        if group.get_attribute("aria-expanded") != "true":
            group.click()
        expect(page.locator(GROUP + "[aria-expanded=true]")).to_have_count(1)
        for link in page.locator('aside .navigation-group a[href^="#"]:visible').all():
            route = link.get_attribute("href")
            if route in links:
                raise SystemExit(f"Duplicate menu entry {route}")
            name = labels[route]
            expect(link.locator("span")).to_have_text(name)
            expect(link).to_have_attribute("title", hints[name])
            links[route] = index
        group.click()
        expect(page.locator(GROUP + "[aria-expanded=true]")).to_have_count(0)
    return links


def check_task_search(page):
    for task, route in [
        ("邀请", "#members"),
        ("个人 扣费", "#usage/me"),
        ("工作区 连接", "#code/infrastructure"),
    ]:
        page.locator(".command-trigger").click()
        search = page.locator(".topbar-search-field input")
        search.fill(task)
        search.press("Enter")
        check_page(page, route)


def check_interactions(page):
    """Use existing local acceptance data. Never submit an editor."""
    popup = page.locator(".pr-choice-popup:visible")
    dialog = page.locator('[role="dialog"]:visible').last

    def visit(route):
        page.evaluate("route => location.hash = route", route)
        check_page(page, route)

    def button(label):
        return page.get_by_role("button", name=label, exact=True).first

    def close_dialog():
        page.keyboard.press("Escape")
        expect(dialog).not_to_be_visible()

    visit("#organizations")
    tree = page.locator(".pi-org-tree")
    root = tree.locator("li").filter(has=page.locator(".pi-org-expand")).first
    branch = root.locator(".pi-org-pick")
    name = branch.locator("span").first.inner_text()
    branch.click()
    expect(page.locator(".pi-org-context")).to_contain_text(name)
    button("新建下级组织").click()
    parent = dialog.locator("#pi-org-parent")
    expect(parent).to_have_value(name)
    parent.click()
    parent.fill(name)
    expect(popup.get_by_role("option").first).to_contain_text(name)
    page.keyboard.press("Escape")
    expect(popup).not_to_be_visible()
    expect(parent).to_have_value(name)
    close_dialog()

    visit("#members")
    page.locator("table:visible tbody tr").first.click()
    button("管理角色").click()
    role = dialog.locator("#member-role")
    expect(role).to_be_visible()
    page.wait_for_load_state("networkidle")
    if role.evaluate("el => el.tagName") == "INPUT":
        expect(role).to_have_value("")
    else:
        expect(role).to_have_text("请选择角色")
    page.set_viewport_size({"width": 320, "height": 844})
    layout = dialog.locator(".pi-member-role-layout")
    if layout.evaluate("el => el.scrollWidth > el.clientWidth + 1"):
        raise ValueError("role assignment form overflows on mobile")
    close_dialog()
    page.set_viewport_size({"width": 1512, "height": 782})

    visit("#code/sessions")
    fields = page.locator(".pc-session-toolbar praxis-choice input")
    fields.first.click()
    popup.get_by_role("option").first.click()
    for i in range(3):
        expect(fields.nth(i)).to_have_value(re.compile(r".+"))
    page.locator(".pc-session-toolbar praxis-choice").nth(2).locator(".pr-choice-clear").click()
    for i in range(3):
        expect(fields.nth(i)).to_have_value("")

    visit("#models/routes")
    button("发布路由").click()
    references = dialog.locator("praxis-choice input")
    references.first.click()
    popup.get_by_role("option").first.click()
    expect(dialog.locator("input[readonly]").first).to_have_value(re.compile(r".+"))
    expect(references.nth(3)).to_have_value(re.compile(r".+"))
    references.nth(1).click()
    popup.get_by_role("option").first.click()
    expect(references.nth(3)).to_have_value("")
    close_dialog()

    visit("#monitoring/controls")
    button("新建维护窗口").click()
    button("1 小时").click()
    dates = dialog.locator('input[type="datetime-local"]')
    elapsed = dates.evaluate_all("inputs => inputs[1].valueAsNumber - inputs[0].valueAsNumber")
    if elapsed != 3_600_000:
        raise ValueError("incorrect maintenance duration")
    close_dialog()
    button("新建维护窗口").click()
    expect(dates.first).to_have_value("")
    expect(dates.last).to_have_value("")
    close_dialog()
    print("OK organization branch, role selection on mobile, session fields, route templates, maintenance dates", flush=True)


def check_page(page, route):
    page.wait_for_url(lambda url: "#" + urlsplit(url).fragment == route)
    expect(page.locator(GROUP + "[aria-expanded=true]")).to_have_count(0 if route == "#overview" else 1)
    expect(page.locator('aside a[aria-current="page"]')).to_have_attribute("href", route)
    if route != "#overview":
        page.locator(".source-module-mount:not(.is-pending) > *, .source-module-state-error").first.wait_for()
    main = page.locator("main").first
    expect(main).to_contain_text(re.compile(r"\S.{12}", re.S))
    page.wait_for_load_state("networkidle")
    expect(page.locator(".source-module-state-error")).to_have_count(0)
    if route.startswith("#monitoring/"):
        # Dependency failures are valid monitoring data. A failed page uses ModuleState.
        expect(main.locator(".pm-page > .pm-page-header")).to_be_visible()
        expect(main.locator(".pm-module-state.is-error")).to_have_count(0)
    else:
        expect(main).not_to_contain_text(PAGE_ERROR)
    if page.evaluate("document.documentElement.scrollWidth > innerWidth"):
        raise ValueError("horizontal overflow")


def run(page, args, labels):
    errors = []
    requests = 0
    step = "login"

    def response(result):
        nonlocal requests
        path = urlsplit(result.url).path
        if "management/" in path:
            requests += 1
        if result.status >= 400:
            errors.append(f"{step} HTTP {result.status} {path}")

    page.on("pageerror", lambda error: errors.append(f"{step} JS {error.name}"))
    page.goto(args.url)
    page.locator('input[type="password"]').first.wait_for()
    # A fresh profile probes for a refresh cookie before showing the sign-in form.
    page.on("response", response)
    page.locator("input").first.fill(args.email)
    page.locator('input[type="password"]').first.fill(os.getenv("PRAXIS_E2E_PASSWORD") or getpass())
    page.locator('button[type="submit"]').first.click()
    menu = discover_menu(page, labels)
    expected = set(labels) | {"#overview"}
    if set(menu) != expected:
        errors.append(f"Missing {sorted(expected - set(menu))}, extra {sorted(set(menu) - expected)}")

    passed = 0
    for route, index in menu.items():
        before = len(errors)
        try:
            step = f"open {route}"
            if index is not None:
                group = page.locator(GROUP).nth(index)
                if group.get_attribute("aria-expanded") != "true":
                    group.click()
            page.locator(f'aside a[href="{route}"]').click()
            check_page(page, route)
            step = f"reload {route}"
            previous_requests = requests
            page.reload(wait_until="domcontentloaded")
            check_page(page, route)
            if route != "#overview" and requests == previous_requests:
                errors.append(f"{step} no management response")
        except (AssertionError, Error, ValueError) as error:
            errors.append(f"{step} {str(error).splitlines()[0]}")
        ok = len(errors) == before
        passed += int(ok)
        print("OK" if ok else "FAIL", route, flush=True)
    step = "task search"
    check_task_search(page)
    if args.interactions:
        step = "interaction checks"
        check_interactions(page)
    print(f"{passed}/{len(menu)} visited pages passed, {requests} management responses", flush=True)
    if errors:
        raise SystemExit("\n".join(errors))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interactions", action="store_true", help="Also check forms using existing acceptance data")
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--url", default="http://127.0.0.1:31800/")
    args = parser.parse_args()
    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    labels = {
        "#" + item["route"].removeprefix("/"): item["labels"]["zh-CN"]
        for module in catalog["modules"]
        for item in module["navigation"]
    }
    if not labels:
        parser.error("Empty release catalog")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1512, "height": 782}, locale="zh-CN", reduced_motion="reduce")
        page.set_default_timeout(8000)
        try:
            run(page, args, labels)
        finally:
            page.close()
            browser.close()
