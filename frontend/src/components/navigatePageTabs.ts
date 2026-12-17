import type { KeyboardEvent } from "react"

export function navigatePageTabs(event: KeyboardEvent<HTMLDivElement>) {
  const tab = event.target
  if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
      !(tab instanceof HTMLButtonElement) || !tab.matches('[data-praxis-tabs] > [role="tab"]')) return
  const tabs = Array.from(tab.parentElement!.querySelectorAll<HTMLButtonElement>(':scope > [role="tab"]:not(:disabled)'))
  const index = tabs.indexOf(tab)
  if (index === -1) return
  let next: number
  switch (event.key) {
    case "ArrowLeft": next = (index + tabs.length - 1) % tabs.length; break
    case "ArrowRight": next = (index + 1) % tabs.length; break
    case "Home": next = 0; break
    case "End": next = tabs.length - 1; break
    default: return
  }
  event.preventDefault()
  tabs[next].focus()
  if (index !== next) tabs[next].click()
}
