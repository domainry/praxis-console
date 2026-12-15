import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { Check, ChevronDown, LoaderCircle, X } from "lucide-react"
import { shellMessage } from "@/locales"
import type { Choice, ChoiceSource, SupportedLocale } from "@/modules/contracts"
import "../styles/resource-choice.css"

interface Config {
  label: string
  value: string
  onPick(value: string, item?: Choice): void
  inputId?: string
  emptyText?: string
  displayValue?: string
  placeholder?: string
  options?: Choice[]
  load?: ChoiceSource
  parent?: string
  custom?: boolean
  disabled?: boolean
  required?: boolean
}

// Signed modules have separate React runtimes. Only data and callbacks cross the element boundary.
class ResourceChoiceElement extends HTMLElement {
  private root?: Root
  private props?: Config
  set config(config: Config) {
    this.props = config
    this.renderChoice()
  }

  connectedCallback() {
    this.root ??= createRoot(this)
    this.renderChoice()
  }

  disconnectedCallback() {
    queueMicrotask(() => {
      if (!this.isConnected) {
        this.root?.unmount()
        this.root = undefined
      }
    })
  }

  private renderChoice() {
    if (!this.props || !this.root) return
    const locale = document.documentElement.lang as SupportedLocale
    this.root.render(<ChoiceInput key={this.props.parent} config={this.props} locale={locale} help={this.getAttribute("aria-describedby") ?? undefined} />)
  }
}

if (!customElements.get("praxis-choice")) customElements.define("praxis-choice", ResourceChoiceElement)

const batch = 60
export function ChoiceInput({ config, locale, help }: { config: Config; locale: SupportedLocale; help?: string }) {
  const { value, label, onPick, options, load, parent, custom, disabled } = config
  const [remote, setRemote] = useState<Choice[]>([])
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const [limit, setLimit] = useState(batch)
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const loader = useRef(load)
  loader.current = load
  const items = options ?? remote
  const selected = items.find(option => option.value === value)
  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/)
    return !query.trim() ? items : items.filter(option => {
      const text = [option.label, option.value, option.detail].join(" ").toLowerCase()
      return words.every(word => text.includes(word))
    })
  }, [items, query])
  const index = Math.min(active, matches.length - 1)
  const available = !loading && !failed
  const action = (key: Parameters<typeof shellMessage>[1]) => shellMessage(locale, key)
  const update = (text: string) => {
    setQuery(text)
    setActive(0)
    setLimit(batch)
    if (list.current) list.current.scrollTop = 0
  }
  const begin = () => {
    if (open || input.current?.matches(":disabled")) return
    update("")
    setOpen(true)
  }
  const choose = (item?: Choice) => {
    onPick(item?.value ?? "", item)
    setOpen(false)
    input.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!open || !loader.current) return
    const stop = new AbortController()
    setLoading(true)
    setFailed(false)
    loader.current(stop.signal, parent).then(values => {
      if (!stop.signal.aborted) setRemote(values)
    }).catch(() => {
      if (!stop.signal.aborted) setFailed(true)
    }).finally(() => {
      if (!stop.signal.aborted) setLoading(false)
    })
    return () => stop.abort()
  }, [open, parent, retry])

  useLayoutEffect(() => {
    if (!open || !popup.current || !input.current) return
    const target = input.current
    const panel = popup.current
    const place = () => {
      const box = target.getBoundingClientRect()
      const viewport = window.visualViewport
      const width = Math.min(window.innerWidth - 20, Math.min(340, Math.max(220, box.width)))
      const top = viewport?.offsetTop ?? 0
      const below = top + (viewport?.height ?? window.innerHeight) - box.bottom
      const above = box.top - top
      const up = below < 225 && above > below
      Object.assign(panel.style, {
        width: width + "px", left: Math.max(10, Math.min(box.left, window.innerWidth - width - 10)) + "px",
        top: (up ? box.top - 4 : box.bottom + 4) + "px", transform: up ? "translateY(-100%)" : "none",
        maxHeight: Math.max(75, Math.min(260, (up ? above : below) - 14)) + "px",
      })
    }
    panel.showPopover?.()
    place()
    const esc = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
    const outside = (event: PointerEvent) => {
      if (!target.parentElement?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener("keydown", esc, true)
    window.addEventListener("pointerdown", outside, true)
    window.addEventListener("resize", place)
    const onScroll = (event: Event) => {
      if (event.target instanceof Node && !panel.contains(event.target)) place()
    }
    window.addEventListener("scroll", onScroll, true)
    window.visualViewport?.addEventListener("resize", place)
    return () => {
      window.removeEventListener("keydown", esc, true)
      window.removeEventListener("pointerdown", outside, true)
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", onScroll, true)
      window.visualViewport?.removeEventListener("resize", place)
    }
  }, [open])
  useLayoutEffect(() => {
    if (open && available) document.getElementById(listId + "-" + index)?.scrollIntoView?.({ block: "nearest" })
  }, [open, available, index, listId])

  const placeholder = config.placeholder || action(custom ? "choice.free" : "choice.search")
  return <div className="pr-choice" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }}>
    <input ref={input} id={config.inputId} role="combobox" aria-label={label} aria-autocomplete="list"
      aria-expanded={open} aria-describedby={help} aria-controls={open ? listId : undefined}
      aria-activedescendant={open && available && index >= 0 ? listId + "-" + index : undefined}
      disabled={disabled} required={config.required} autoComplete="off" spellCheck={false}
      value={open ? query : selected?.label ?? config.displayValue ?? value} placeholder={placeholder} title={selected?.detail || value || label}
      onClick={begin} onFocus={event => event.target.select()}
      onChange={event => {
        const text = event.target.value
        if (!open) setOpen(true)
        update(text)
        if (custom) onPick(text)
      }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault()
          if (!open) return begin()
          const next = Math.max(0, Math.min(matches.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))
          if (next >= limit) setLimit(limit + batch)
          setActive(next)
        } else if (event.key === "Enter") {
          event.preventDefault()
          if (!open) begin()
          else if (available && matches[index]) choose(matches[index])
          else if (custom) setOpen(false)
        } else if (event.key === "Tab") setOpen(false)
        else if (!open && (event.key === "Delete" || event.key === "Backspace") && !custom) choose()
      }} />
    {value && !disabled && <button type="button" className="pr-choice-clear" aria-label={action("choice.clear") + " " + label}
      onMouseDown={e => e.preventDefault()} onClick={() => choose()}><X size={14} /></button>}
    <ChevronDown size={16} className="pr-choice-caret" aria-hidden />
    {open && <div className="pr-choice-popup" popover="manual" ref={popup} onMouseDown={event => event.preventDefault()}
      onClick={event => { event.stopPropagation(); event.preventDefault() }}>
      <div role="listbox" id={listId} ref={list} aria-label={label} aria-busy={loading} onScroll={event => {
        const el = event.currentTarget
        if (limit < matches.length && el.scrollHeight - el.scrollTop - el.clientHeight < 50) setLimit(limit + batch)
      }}>
        {available && matches.slice(0, limit).map((item, i) => {
          const depth = Math.min(5, Number(item.meta?.depth ?? 0))
          return <div key={item.value} role="option" id={listId + "-" + i} aria-selected={item.value === value} data-active={i === index}
            data-depth={depth > 0 ? depth : undefined}
            title={item.detail ? `${item.label} — ${item.detail}` : item.label}
            style={{ paddingInlineStart: 10 + depth * 12 }}
            onClick={() => choose(item)}>
            <div className="pr-choice-option-main">
              {depth > 0 && <span className="pr-choice-branch" aria-hidden />}
              <strong>{item.label}</strong>
              {item.detail && <small>{item.detail}</small>}
            </div>
            {item.value === value && <Check size={14} aria-hidden />}
          </div>
        })}
      </div>
      {(!available || !matches.length) && <div className="pr-choice-info" role="status">
        {loading && <LoaderCircle size={14} />}
        {loading ? action("choice.loading") : failed ? action("choice.failed")
          : query ? action(custom ? "choice.useInput" : "choice.noMatch")
          : config.emptyText ?? action(custom ? "choice.canEnter" : "choice.empty")}
        {failed && <button type="button" onClick={() => setRetry(retry + 1)}>{action("module.retry")}</button>}
      </div>}
    </div>}
  </div>
}
