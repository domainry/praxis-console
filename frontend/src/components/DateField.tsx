import { useLayoutEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  autoUpdate,
  computePosition,
  flip,
  offset,
  shift,
} from "@floating-ui/dom";
import { DayPicker } from "react-day-picker";
import { zhCN, ja, enUS } from "react-day-picker/locale";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import "react-day-picker/style.css";
import "../styles/date-field.css";

interface Config {
  mode: "date" | "datetime-local" | "month";
  label?: string;
  value?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  min?: string;
  max?: string;
  onPick?: (value: string) => void;
}
const pad = (n: number) => String(n).padStart(2, "0");
function localDay(d: Date) {
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
}

export function DateField({
  mode,
  label,
  value,
  id,
  name,
  disabled,
  required,
  min,
  max,
  onPick,
}: Config) {
  const [local, setLocal] = useState("");
  const current = value ?? local;
  const [open, show] = useState(false);
  const [day, pick] = useState("");
  const [time, clock] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const lang = document.documentElement.lang;
  const locale = lang === "en-US" ? enUS : lang === "ja-JP" ? ja : zhCN;
  const [placeholder, clear, apply, timeLabel] =
    lang === "en-US"
      ? ["Choose date", "Clear", "Apply", "Time"]
      : lang === "ja-JP"
        ? ["日付を選択", "クリア", "決定", "時刻"]
        : ["选择日期", "清空", "确定", "时间"];
  const dateTime = mode === "datetime-local";
  const month = mode === "month";
  function begin() {
    const now = new Date();
    const initial =
      current ||
      localDay(now) + "T" + pad(now.getHours()) + ":" + pad(now.getMinutes());
    pick(initial.slice(0, 10));
    clock(initial.slice(11, 16) || "00:00");
    setYear(Number(initial.slice(0, 4)));
    show(true);
  }
  function commit(v: string) {
    setLocal(v);
    onPick?.(v);
    show(false);
    trigger.current?.focus();
  }
  useLayoutEffect(() => {
    const el = popup.current,
      b = trigger.current;
    if (!open || !el || !b) return;
    el.showPopover();
    const stop = autoUpdate(b, el, () => {
      void computePosition(b, el, {
        strategy: "fixed",
        placement: "bottom-start",
        middleware: [offset(6), flip(), shift({ padding: 8 })],
      }).then(({ x, y }) =>
        Object.assign(el.style, { left: x + "px", top: y + "px" }),
      );
    });
    const close = (e: Event) => {
      if (!el.contains(e.target as Node) && !b.contains(e.target as Node))
        show(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        show(false);
        b.focus();
      }
    };
    document.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("focusin", close, true);
    el.querySelector<HTMLElement>(
      '[tabindex="0"],button:not(:disabled)',
    )?.focus({ preventScroll: true });
    return () => {
      stop();
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("focusin", close, true);
    };
  }, [open]);
  const proposed = day + "T" + time;
  const invalid =
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    (!!min && proposed < min) ||
    (!!max && proposed > max);
  return (
    <span className="px-date">
      <Button
        unstyled
        type="button"
        className="px-date-trigger"
        id={id}
        ref={trigger}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-required={required}
        onClick={() => (open ? show(false) : begin())}
      >
        {current ? current.replace("T", " ") : placeholder}
        <CalendarDays size={16} />
      </Button>
      {name && <Input type="hidden" name={name} value={current} />}
      {open && (
        <div
          ref={popup}
          role="dialog"
          aria-label={label || placeholder}
          popover="manual"
          onClick={(e) => e.stopPropagation()}
          className="px-date-panel"
        >
          {month ? (
            <>
              <div className="px-date-bar">
                <Button
                  variant="ghost"
                  aria-label="-1"
                  type="button"
                  onClick={() => setYear(year - 1)}
                >
                  <ChevronLeft />
                </Button>
                {year}
                <Button
                  variant="ghost"
                  aria-label="+1"
                  type="button"
                  onClick={() => setYear(year + 1)}
                >
                  <ChevronRight />
                </Button>
              </div>
              <div className="px-months">
                {Array.from({ length: 12 }, (_, i) => {
                  const v = year + "-" + pad(i + 1);
                  return (
                    <Button
                      key={v}
                      variant={v === current ? "default" : "ghost"}
                      type="button"
                      disabled={!!max && v > max}
                      onClick={() => commit(v)}
                    >
                      {new Date(year, i, 1).toLocaleString(lang || "zh-CN", {
                        month: "short",
                      })}
                    </Button>
                  );
                })}
              </div>
            </>
          ) : (
            <DayPicker
              locale={locale}
              mode="single"
              required
              selected={new Date(day + "T12:00")}
              defaultMonth={new Date(day + "T12:00")}
              disabled={(d) =>
                (!!min && localDay(d) < min.slice(0, 10)) ||
                (!!max && localDay(d) > max.slice(0, 10))
              }
              onSelect={(d) =>
                dateTime ? pick(localDay(d)) : commit(localDay(d))
              }
            />
          )}
          <div className="px-date-bar">
            {!required && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => commit("")}
              >
                {clear}
              </Button>
            )}
            {dateTime && (
              <>
                <Input
                  aria-label={timeLabel}
                  placeholder="HH:mm"
                  value={time}
                  maxLength={5}
                  onChange={(e) => clock(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (!invalid) commit(proposed);
                    }
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={invalid}
                  onClick={() => commit(proposed)}
                >
                  {apply}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </span>
  );
}

// Signed modules use separate React runtimes. Exchange field data only.
class PraxisDate extends HTMLElement {
  private root?: Root;
  private state?: Config;
  set config(config: Config) {
    this.state = config;
    this.update();
  }
  connectedCallback() {
    this.root ??= createRoot(this);
    this.update();
  }
  disconnectedCallback() {
    queueMicrotask(() => {
      if (!this.isConnected) {
        this.root?.unmount();
        this.root = undefined;
      }
    });
  }
  private update() {
    if (this.state) this.root?.render(<DateField {...this.state} />);
  }
}
if (!customElements.get("praxis-date"))
  customElements.define("praxis-date", PraxisDate);
