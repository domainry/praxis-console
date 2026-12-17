export function observeInspectorLayout() {
  const root = document.documentElement
  const minimumHeight = 420
  const bottomGap = 24
  let anchor: HTMLElement | undefined
  const sync = () => {
    if (!anchor?.parentElement || window.innerWidth < 1024) return
    const page = anchor.parentElement
    const style = getComputedStyle(page)
    const right = page.getBoundingClientRect().right - parseFloat(style.paddingRight)
    const rect = anchor.getBoundingClientRect()
    const top = Math.max(72, rect.top)
    const height = Math.min(Math.max(minimumHeight, rect.height), Math.max(0, window.innerHeight - top - bottomGap))
    root.style.setProperty("--inspector-right", `${root.clientWidth - right}px`)
    root.style.setProperty("--inspector-limit", `${Math.min(720, (right - rect.left) / 2)}px`)
    root.style.setProperty("--praxis-inspector-top", `${top}px`)
    root.style.setProperty("--praxis-inspector-height", `${height}px`)
  }
  const sizes = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(sync)
  const detach = () => {
    sizes?.disconnect()
    if (anchor) delete anchor.dataset.inspectorAnchor
    anchor = undefined
  }
  const content = new MutationObserver(records => {
    if (records.some(r => !anchor?.isConnected || r.target === anchor.parentElement ||
      (r.type === "attributes" && r.target.parentElement === anchor.parentElement))) attach()
  })
  const attach = () => {
    content.disconnect()
    detach()
    if (root.dataset.praxisInspectorOpen !== "true") return
    const page = document.querySelector<HTMLElement>(".source-module-mount > :is(main, section, div)")
    if (!page) return
    content.observe(page, { childList: true, attributes: true, subtree: true, attributeFilter: ["hidden"] })
    const blocks = Array.from(page.children).filter((el): el is HTMLElement =>
      el instanceof HTMLElement && !el.matches("header, nav, [role=tablist], [role=status], [role=alert], .praxis-inspector-pane") && el.offsetHeight > 0)
    // Keep summaries and tabs full width even when the workspace has no rows.
    anchor = blocks.find(el => el.matches("[data-product-list-primary], [role=tabpanel], .pi-workspace, .pi-org-layout, .pc-workspace, .ps-workspace, .pm-workspace, .pg-workspace, .pu-workspace, .pu-results, .pg-card"))
      ?? blocks.find(el => el.querySelector("table, [data-praxis-records]"))
      ?? blocks.find(el => el.offsetHeight > 40 && !el.querySelector("[role=tablist]"))
    if (!anchor) return
    anchor.dataset.inspectorAnchor = ""
    sizes?.observe(page)
    for (const child of page.children) {
      sizes?.observe(child)
      if (child === anchor) break
    }
    sync()
  }
  const changes = new MutationObserver(() => {
    attach()
    // A tall summary can leave too little room for the panel's controls.
    if (anchor && window.innerWidth >= 1024 && anchor.getBoundingClientRect().top > window.innerHeight - minimumHeight - bottomGap) {
      anchor.scrollIntoView({ block: "start" })
    }
  })
  changes.observe(root, { attributes: true, attributeFilter: ["data-praxis-inspector-open"] })
  window.addEventListener("resize", sync)
  window.addEventListener("scroll", sync, { passive: true })
  attach()
  return () => {
    changes.disconnect()
    content.disconnect()
    detach()
    window.removeEventListener("resize", sync)
    window.removeEventListener("scroll", sync)
  }
}
