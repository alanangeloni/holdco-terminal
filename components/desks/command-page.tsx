"use client"

import Link from "next/link"
import { useSyncExternalStore } from "react"
import { cn } from "cn"
import { CommandDesk } from "@/components/desks/command-desk"
import { WarRoom } from "@/components/warroom/command"
import { Classification, OpsLink, StatusPip } from "@/components/warroom/kit"
import { useIsHoldcoWide } from "@/lib/scope"

type View = "warroom" | "desk"

/**
 * The Command page keeps both readings of the same close.
 *
 * `War Room` is the default: the situation-room layout. `Desk` is the original
 * Command desk, unchanged and one click away, so nothing that was here before
 * this work is gone. The choice is remembered for this browser only.
 */

const VIEW_KEY = "holdco-command-view"

function readView(): View {
  if (typeof window === "undefined") return "warroom"
  try {
    return window.localStorage.getItem(VIEW_KEY) === "desk" ? "desk" : "warroom"
  } catch {
    return "warroom"
  }
}

function subscribeView(onChange: () => void) {
  window.addEventListener("holdco-command-view", onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener("holdco-command-view", onChange)
    window.removeEventListener("storage", onChange)
  }
}

export function CommandPage() {
  const holdcoWide = useIsHoldcoWide()
  // Read through an external store so the server and the first client render
  // agree, and a saved choice lands without a hydration mismatch.
  const view = useSyncExternalStore<View>(subscribeView, readView, () => "warroom")

  const choose = (next: View) => {
    try {
      window.localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Private mode: the choice still holds for this visit.
    }
    window.dispatchEvent(new Event("holdco-command-view"))
  }

  return (
    <div>
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-border/70 bg-card/30 px-2.5 py-1.5">
        <StatusPip tone="up" live label="Session live" />
        <Classification>View</Classification>
        <div className="flex border border-border">
          {([
            ["warroom", "War Room"],
            ["desk", "Desk"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => choose(value)}
              className={cn(
                "px-2 py-1 font-mono text-[10px] tracking-[0.14em] uppercase",
                view === value ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="hidden font-mono text-[9.5px] text-muted-foreground sm:inline">
          War Room is the situation-room layout. Desk is the original command desk, unchanged.
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <OpsLink href="/operations/who">Unit board</OpsLink>
          {holdcoWide ? <OpsLink href="/capital">Capital cockpit</OpsLink> : null}
          <Link
            href="/styles"
            className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber/50 hover:text-amber"
          >
            Look
          </Link>
        </div>
      </div>
      {view === "warroom" ? <WarRoom /> : <CommandDesk />}
    </div>
  )
}
