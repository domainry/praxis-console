import { autoUpdate, computePosition, flip, hide, offset, shift } from "@floating-ui/dom"
import { shellMessage } from "@/locales"
import { resolveLocale } from "@/modules/locale"
import "../../styles/help-tip.css"

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "praxis-tip": { label: string; text: string; "description-id"?: string }
    }
  }
}

let nextId = 0
let activeTip: HelpTip | undefined

// Source modules use separate React runtimes. Keep the trigger and its description
// in the same DOM tree as the field, including inside modal focus traps.
class HelpTip extends HTMLElement {
  static observedAttributes = ["label", "text", "description-id"]
  private readonly trigger = document.createElement("button")
  private readonly content = document.createElement("span")
  private readonly defaultId = `praxis-tip-${++nextId}`
  private stopPositioning?: () => void
  private closeTimer?: number

  constructor() {
    super()
    this.trigger.type = "button"
    this.content.popover = "manual"
    this.content.setAttribute("role", "tooltip")
    this.addEventListener("pointerenter", event => {
      if (event.pointerType !== "touch") this.show()
    })
    this.addEventListener("pointerleave", () => {
      if (!this.trigger.matches(":focus-visible")) this.closeTimer = window.setTimeout(this.close, 120)
    })
    this.trigger.addEventListener("focus", () => {
      if (this.trigger.matches(":focus-visible")) this.show()
    })
    this.trigger.addEventListener("blur", this.close)
    this.trigger.addEventListener("click", () => {
      if (activeTip === this) this.close()
      else this.show()
    })
  }

  connectedCallback() {
    this.attributeChangedCallback()
    this.replaceChildren(this.trigger, this.content)
  }

  disconnectedCallback() {
    this.close()
  }

  attributeChangedCallback() {
    const locale = resolveLocale(document.documentElement.lang) ?? "en-US"
    const label = this.getAttribute("label") ?? ""
    this.trigger.setAttribute("aria-label", shellMessage(locale, "tip.about", { label }))
    this.content.id = this.getAttribute("description-id") || this.defaultId
    this.trigger.setAttribute("aria-describedby", this.content.id)
    this.content.textContent = this.getAttribute("text")
  }

  private show() {
    window.clearTimeout(this.closeTimer)
    if (activeTip === this) return
    activeTip?.close()
    activeTip = this
    this.content.showPopover?.()
    this.stopPositioning = autoUpdate(this.trigger, this.content, async () => {
      const { x, y, middlewareData } = await computePosition(this.trigger, this.content, {
        strategy: "fixed",
        placement: "top",
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 }), hide()],
      })
      if (middlewareData.hide?.referenceHidden) return this.close()
      Object.assign(this.content.style, { left: `${x}px`, top: `${y}px` })
    })
    window.addEventListener("keydown", this.onEscape, true)
    document.addEventListener("pointerdown", this.onOutside, true)
  }

  private onOutside = (event: PointerEvent) => {
    if (!event.composedPath().includes(this)) this.close()
  }

  private onEscape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    this.close()
  }

  private close = () => {
    window.clearTimeout(this.closeTimer)
    if (activeTip !== this) return
    activeTip = undefined
    this.stopPositioning?.()
    this.stopPositioning = undefined
    this.content.hidePopover?.()
    window.removeEventListener("keydown", this.onEscape, true)
    document.removeEventListener("pointerdown", this.onOutside, true)
  }
}

if (!customElements.get("praxis-tip")) customElements.define("praxis-tip", HelpTip)
