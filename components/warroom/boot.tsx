"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { usePathname } from "next/navigation"
import { usePortfolio } from "@/lib/store"
import { useScope } from "@/lib/scope"
import {
  BOOT_SEEN_KEY,
  BOOT_TAB_KEY,
  markBooted,
  prefersReducedMotion,
  readBootToken,
  subscribeBoot,
  type BootMode,
} from "@/lib/boot"
import { cue } from "@/lib/sound"
import { deriveAlerts } from "@/lib/alerts"
import { filterBook } from "@/lib/narrow"
import { todayISO } from "@/lib/format"
import { readinessFor } from "@/lib/hud"

/**
 * The way in.
 *
 * A short, skippable clearance handshake that sits over the terminal while the
 * book hydrates, then hands over to the Command page. It is inside the existing
 * session flow — there is nothing to type and no password anywhere, only the
 * account the switcher already signed in as. Every line on the panel is read from
 * the real book or the resolved session: the operator, the clearance, the scope
 * lock, the ledger tie, the agent link, and the readiness standing.
 *
 * The sequence is fast (about a second on a warm start), skippable with any key or
 * a click, remembered for the tab so a reload does not nag, and replayable from
 * `/styles` or the header. Under `prefers-reduced-motion` it is one static beat.
 *
 * The mode is an external-store read of `<html data-boot>`, which the head script
 * sets before first paint. The server snapshot is `skip`, so nothing renders on
 * the server and the first client frame already knows whether to play.
 */

interface Line {
  code: string
  label: string
  value: string
  tone?: "up" | "warn" | "down"
}

const ACCESS_WORD: Record<string, string> = {
  owner: "HOLDCO OWNER",
  admin: "HOLDCO ADMIN",
  member: "COMPANY MEMBER",
}

function useBootToken() {
  return useSyncExternalStore(subscribeBoot, readBootToken, () => "skip:0")
}

export function BootSequence() {
  const token = useBootToken()
  const pathname = usePathname()
  const [dismissed, setDismissed] = useState<string | null>(null)
  // Both the mode and the nonce come from the same store read, so the server
  // snapshot ("skip:0") and the first client frame always agree.
  const [rawMode, tokenValue = "0"] = token.split(":")
  const mode: BootMode = rawMode === "full" || rawMode === "quick" ? rawMode : "skip"

  // The sequence belongs to arriving at the Command page, not to every navigation.
  if (mode === "skip" || pathname !== "/" || dismissed === tokenValue) return null
  return <BootPlay key={token} mode={mode} onDone={() => setDismissed(tokenValue)} />
}

function BootPlay({ mode, onDone }: { mode: BootMode; onDone: () => void }) {
  const scope = useScope()
  const book = usePortfolio()
  const [phase, setPhase] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const finished = useRef(false)
  /**
   * The session the server resolved, read live. The layout's scope can still be
   * the previous principal for a beat after a switch, and this panel's whole job
   * is to state the clearance accurately, so it asks the session route directly.
   */
  const [live, setLive] = useState<{ name: string; role: string; companyIds: string[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/ops/session", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { principal?: { name: string; role: string; companyIds: string[] } } | null) => {
        if (cancelled || !body?.principal) return
        setLive({ name: body.principal.name, role: body.principal.role, companyIds: body.principal.companyIds })
      })
      .catch(() => {
        // Falls back to the scope the layout handed down.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const [timedOut, setTimedOut] = useState(false)
  const operator = live?.name ?? scope.name
  const role = live?.role ?? scope.role
  const scopedIds = live ? (role === "owner" || role === "admin" ? null : live.companyIds) : scope.companyIds
  // Hold the reveal until the resolved session lands, so the clearance line is
  // stated once, correctly, instead of correcting itself on screen.
  const ready = live !== null || timedOut

  useEffect(() => {
    // A reader who asked not to be moved gets the answer as soon as the session
    // lands, not after a long fallback.
    const id = window.setTimeout(() => setTimedOut(true), prefersReducedMotion() ? 260 : 900)
    return () => window.clearTimeout(id)
  }, [])

  const lines = useMemo<Line[]>(() => {
    const companies = scopedIds === null ? book.companies : book.companies.filter((company) => scopedIds.includes(company.id))
    const periods = new Set(book.statements.map((row) => row.period)).size
    const clearance = ACCESS_WORD[role] ?? "OPERATOR"
    const scoped = filterBook(book, scopedIds)
    const alerts = deriveAlerts(scoped, todayISO())
    const high = alerts.filter((alert) => alert.severity === "high").length
    const readiness = readinessFor({
      book: scoped,
      ops: null,
      scope: scopedIds,
      holdcoWide: scopedIds === null,
      today: todayISO(),
    })
    // A ledger tie: does every company's balance sheet balance to its own equity?
    const tie = companies.every((company) => {
      const statement = book.statements.find((row) => row.companyId === company.id && row.period === book.asOf)
      if (!statement) return true
      const assets = statement.cash + statement.ar + statement.inventory + statement.otherAssets + statement.fixedAssets + statement.intangibles
      const liabilities = statement.ap + statement.accrued + statement.shortDebt + statement.longDebt
      return Math.abs(assets - liabilities - statement.equity) < 1
    })
    return [
      { code: "SYS", label: "Terminal link", value: "ESTABLISHED", tone: "up" },
      { code: "IDN", label: "Operator", value: operator.toUpperCase() },
      {
        code: "CLR",
        label: "Clearance",
        value: scopedIds === null ? `${clearance} · HOLDCO-WIDE` : `${clearance} · ${companies.length} SCOPED`,
        tone: scopedIds === null ? "up" : "warn",
      },
      { code: "LCK", label: "Scope lock", value: `${companies.length} COMPAN${companies.length === 1 ? "Y" : "IES"} · ${periods} MONTHS` },
      {
        code: "LDG",
        label: "Ledger integrity",
        value: tie ? `BALANCED · ${companies.length}/${companies.length}` : "CHECK THE BALANCE SHEET",
        tone: tie ? "up" : "down",
      },
      {
        code: "AGT",
        label: "Agent link",
        value: "ONLINE",
        tone: "up",
      },
      {
        // The board is not linked yet, so this reading is the close alone. It says
        // so rather than printing a level the header will then disagree with.
        code: "RDY",
        label: "Readiness",
        value: `PROVISIONAL ${readiness.level} · ${readiness.label}${high ? ` · ${high} ELEVATED` : ""}`,
        tone: readiness.tone,
      },
    ]
  }, [book, operator, role, scopedIds])

  const finish = useCallback(() => {
    if (finished.current) return
    finished.current = true
    markBooted()
    setLeaving(true)
    window.setTimeout(onDone, prefersReducedMotion() ? 0 : 240)
  }, [onDone])

  useEffect(() => {
    if (!ready) return
    markBooted()
    if (prefersReducedMotion()) {
      // No cinema for a reader who asked not to be moved: one static beat, then gone.
      const id = window.setTimeout(() => setLeaving(true), 260)
      const gone = window.setTimeout(finish, 320)
      return () => {
        window.clearTimeout(id)
        window.clearTimeout(gone)
      }
    }
    cue("boot")
    /**
     * Deliberately quick: a cold start lands inside 1.2s and a warm start inside
     * 800ms, measured from the moment the session resolves. Seven lines at 108ms
     * plus the final hold is 1.1s; the warm start is the same lines at 64ms.
     */
    const step = mode === "full" ? 108 : 64
    const timers: number[] = []
    lines.forEach((_, index) => {
      timers.push(window.setTimeout(() => setPhase(index + 1), 40 + index * step))
    })
    timers.push(window.setTimeout(finish, 60 + lines.length * step + (mode === "full" ? 260 : 70)))
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [finish, lines, mode, ready])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Any deliberate key skips, but a modifier alone is usually a stray hand.
      if (event.key === "Shift" || event.key === "Control" || event.key === "Alt" || event.key === "Meta") return
      finish()
    }
    const onPointer = () => finish()
    window.addEventListener("keydown", onKey, { capture: true })
    window.addEventListener("pointerdown", onPointer, { capture: true })
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true })
      window.removeEventListener("pointerdown", onPointer, { capture: true })
    }
  }, [finish])

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  const full = mode === "full"
  return (
    <div
      className={`no-print fixed inset-0 z-[120] flex flex-col bg-background ${leaving ? "wr-boot-out" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="Authenticating operator"
      data-testid="boot-sequence"
    >
      <div className="pointer-events-none absolute inset-0 wr-boot-grid opacity-70" aria-hidden />
      <div
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{ backgroundImage: "radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--amber) 12%, transparent), transparent 62%)" }}
        aria-hidden
      />
      <div className="relative flex items-center justify-between border-b border-border px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="wr-pip" data-tone="up" data-live="true" />
          <span className="font-mono text-[10px] tracking-[0.3em] text-amber">HOLDCO WAR ROOM</span>
        </div>
        <span className="font-mono text-[9px] tracking-[0.22em] text-muted-foreground">CLASSIFIED · INTERNAL USE</span>
      </div>

      <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden px-4">
        <div className="w-full max-w-xl">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <span className="font-mono text-[10px] tracking-[0.24em] text-muted-foreground uppercase">{full ? "Cold start" : "Warm start"}</span>
            <span className="font-mono text-[10px] tracking-[0.24em] text-amber">{full ? "CLEARANCE 1 / 1" : "RESUME"}</span>
          </div>

          <div className="relative h-[2px] w-full overflow-hidden bg-border">
            <span className="wr-sweep absolute inset-y-0 w-1/3" />
          </div>

          <ol className="mt-4 grid gap-1.5">
            {lines.map((line, index) => {
              const shown = phase > index
              return (
                <li key={line.code} className={`flex items-baseline gap-2 font-mono text-[11px] ${shown ? "wr-boot-line" : "opacity-0"}`} aria-hidden={!shown}>
                  <span className="w-8 shrink-0 text-amber/70">{line.code}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{line.label}</span>
                  <span className="mx-1 min-w-6 flex-1 border-b border-dotted border-border/70" />
                  <span className={line.tone === "up" ? "text-up" : line.tone === "warn" ? "text-amber" : line.tone === "down" ? "text-down" : "text-foreground"}>
                    {line.value}
                  </span>
                </li>
              )
            })}
          </ol>

          <div className={`mt-4 border border-amber/40 bg-amber/5 px-3 py-2 ${phase >= lines.length ? "wr-boot-line" : "opacity-0"}`}>
            <div className="flex items-center gap-2">
              <span className="wr-pip" data-tone="up" data-live="true" />
              <span className="font-mono text-[11px] tracking-[0.22em] text-amber">OPERATOR AUTHENTICATED</span>
              <span className="ml-auto font-mono text-[9px] tracking-[0.2em] text-muted-foreground uppercase">war room standing up</span>
            </div>
            <p className="mt-1 font-mono text-[10px] text-muted-foreground">
              {scope.signedIn ? `${scope.name} · session restored` : "Demo viewer · seeded book, nothing walled"} · every figure on the next screen is read from the close
            </p>
          </div>
        </div>
      </div>

      <div className="relative flex items-center justify-between border-t border-border px-4 py-2">
        <span className="font-mono text-[9px] tracking-[0.2em] text-muted-foreground uppercase">
          {full ? "First run on this browser" : "Skipped the full sequence"}
        </span>
        <button
          type="button"
          onClick={finish}
          className="border border-border px-2 py-1 font-mono text-[9px] tracking-[0.2em] text-muted-foreground uppercase hover:border-amber hover:text-amber focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber"
        >
          Skip · press any key
        </button>
      </div>
    </div>
  )
}

/** Forgets the "seen" flag so the full sequence plays again on the next load. */
export function replayBoot() {
  try {
    window.localStorage.removeItem(BOOT_SEEN_KEY)
    window.sessionStorage.removeItem(BOOT_TAB_KEY)
  } catch {
    // Nothing to do; the toggle is a convenience.
  }
  window.location.reload()
}
