import { afterEach, expect, it, vi } from "vitest"
import { observeInspectorLayout } from "./inspectorLayout"

const root = document.documentElement
let stop: () => void

afterEach(() => {
  stop()
  delete root.dataset.praxisInspectorOpen
  root.removeAttribute("style")
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  ["pi-access-health", "pi-workspace"],
  ["ps-summary", "ps-workspace"],
  ["pm-diag-tabs", "pm-evidence-section"],
])("keeps %s above the split and follows the workspace below 280px", async (summary, workspace) => {
  document.body.innerHTML = `<div class="source-module-mount"><main style="padding:18px">
    <header></header><div class="${summary}" ${summary === "pm-diag-tabs" ? 'role="tablist"' : ""}></div>
    <section class="${workspace}"></section></main></div>`
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100)
  const card = document.querySelector("section")!
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(250, 321, 500, 600))
  stop = observeInspectorLayout()
  root.dataset.praxisInspectorOpen = "true"
  await Promise.resolve()
  expect(document.querySelector("[data-inspector-anchor]")).toBe(card)
  expect(root.style.getPropertyValue("--praxis-inspector-top")).toBe("321px")
  delete root.dataset.praxisInspectorOpen
  await Promise.resolve()
  expect(document.querySelector("[data-inspector-anchor]")).toBeNull()
})

it.each([
  [240, 782, 420],
  [600, 782, 556],
  [240, 540, 314],
])("keeps short inspectors usable and within the viewport (%dpx list, %dpx screen)", (listHeight, screenHeight, expected) => {
  document.body.innerHTML = '<div class="source-module-mount"><main><section class="pg-workspace"></section></main></div>'
  const card = document.querySelector("section")!
  vi.spyOn(card, "offsetHeight", "get").mockReturnValue(listHeight)
  vi.spyOn(card, "getBoundingClientRect").mockReturnValue(new DOMRect(260, 202, 800, listHeight))
  vi.stubGlobal("innerHeight", screenHeight)
  root.dataset.praxisInspectorOpen = "true"
  stop = observeInspectorLayout()
  expect(root.style.getPropertyValue("--praxis-inspector-height")).toBe(expected + "px")
})
