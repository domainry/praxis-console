import { useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ChoiceInput } from "./ResourceChoice"

afterEach(cleanup)

// jsdom keeps native popovers hidden in its accessibility tree even after showPopover().
const inPopover = { hidden: true }

const options = [
  { value: "id-a", label: "Support", detail: "Beijing · BJ" },
  { value: "id-b", label: "Support", detail: "Shanghai · SH" },
]

describe("resource picker", () => {
  it("matches name and parent together and submits the distinct identifier", async () => {
    const pick = vi.fn()
    const user = userEvent.setup()
    render(<ChoiceInput locale="zh-CN" config={{ value: "", label: "Teams", options, onPick: pick }} />)
    const input = screen.getByRole("combobox")
    await user.type(input, "support SH")
    expect(screen.getAllByRole("option", inPopover)).toHaveLength(1)
    await user.keyboard("{Enter}")
    expect(pick).toHaveBeenCalledWith("id-b", options[1])
    expect(input).toHaveAttribute("aria-expanded", "false")
  })

  it("retains the selection when a search is dismissed and allows explicit clearing", async () => {
    const user = userEvent.setup()
    function Field() {
      const [value, onPick] = useState("id-a")
      return <ChoiceInput locale="en-US" config={{ value, onPick, label: "Teams", options }} />
    }
    render(<Field />)
    const input = screen.getByRole("combobox")
    await user.type(input, "unmatched")
    expect(screen.queryByRole("option", inPopover)).toBeNull()
    await user.keyboard("{Escape}")
    expect(input).toHaveValue("Support")
    await user.click(screen.getByRole("button"))
    expect(input).toHaveValue("")
  })

  it("loads on demand and cancels the outstanding request on close", () => {
    const load = vi.fn((_signal: AbortSignal) => new Promise<never>(() => {}))
    render(<ChoiceInput locale="en-US" config={{ label: "Teams", value: "", onPick: vi.fn(), load }} />)
    expect(load).not.toHaveBeenCalled()
    const input = screen.getByRole("combobox")
    fireEvent.keyDown(input, { key: "ArrowDown" })
    const signal = load.mock.calls[0]![0]
    expect(signal.aborted).toBe(false)
    fireEvent.keyDown(input, { key: "Escape" })
    expect(signal.aborted).toBe(true)
  })

  it("searches beyond the first batch of options and retries after failure", async () => {
    const user = userEvent.setup()
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(
      Array.from({ length: 120 }, (_, i) => ({ value: String(i), label: "Item " + i })))
    render(<ChoiceInput locale="en-US" config={{ label: "Teams", value: "", onPick: vi.fn(), load }} />)
    const input = screen.getByRole("combobox")
    await user.click(input)
    await user.click(await screen.findByRole("button", inPopover))
    await user.type(input, "119")
    expect(screen.getByRole("option", inPopover)).toHaveTextContent("Item 119")
  })
})
