"use client"

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { usePathname, useRouter } from "next/navigation"
import { openBiDesk } from "@/components/bi/open"
import { cue } from "@/lib/sound"
import { todayISO } from "@/lib/format"
import { JUMP_MAP, JUMP_WINDOW_MS } from "@/lib/hotkeys"
import { rankFor, type PriorityItem } from "@/lib/missions"
import type { HudPayload } from "@/lib/ops/hud"
import { operatorFor, useOperator, type OperatorBucket } from "@/lib/operator"
import { useScope } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"

/**
 * The desk HUD, mounted once for the session.
 *
 * One fetch of `/api/ops/hud` gives the shell the portfolio health reading, the
 * portfolio pulse, the radar nodes, the priority queue and the operations feed —
 * all of it already narrowed to the session's companies on the server. The
 * provider also owns the three pieces of client state the HUD needs: the Lock-In
 * overlay, the shortcut sheet, and the desk's own scoreboard.
 *
 * The scoreboard is the only thing written locally. Clearing a priority item is a
 * real action against the book or the board first, and the local write is the
 * receipt.
 */

export type LockInReason = "hotkey" | "header" | "item"

interface HudState {
  payload: HudPayload | null
  loading: boolean
  error: string | null
  refresh: () => void
  /** The desk's own telemetry for this actor. */
  operator: OperatorBucket
  /** Item ids already cleared, so the queue can be filtered without a refetch. */
  cleared: Record<string, string>
  /** Clear one item: pays its points, plays the cue, and writes to the record it names. */
  complete: (item: PriorityItem | null) => Promise<{ gained: number; already: boolean }>
  /** Acknowledge an alert from the feed. */
  ack: (alertId: string, xp?: number) => void
  lockIn: boolean
  lockInReason: LockInReason
  setLockIn: (open: boolean, reason?: LockInReason) => void
  shortcuts: boolean
  setShortcuts: (open: boolean) => void
}

const HudContext = createContext<HudState | null>(null)

export function useHud() {
  const value = useContext(HudContext)
  if (!value) throw new Error("useHud must be used inside HudProvider")
  return value
}

/** Tolerant read for the header, which renders before the provider has data. */
export function useHudOptional() {
  return useContext(HudContext)
}

export function HudProvider({ children }: { children: ReactNode }) {
  const scope = useScope()
  const router = useRouter()
  const pathname = usePathname()
  const [payload, setPayload] = useState<HudPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [nonce, setNonce] = useState(0)
  const [lockInPath, setLockInPath] = useState<string | null>(null)
  const [lockInReason, setLockInReason] = useState<LockInReason>("header")
  const [shortcuts, setShortcuts] = useState(false)
  const [, setAcked] = useState<Record<string, true>>({})

  const bucket = useOperator((state) => operatorFor(state, scope.actorId))
  const clearItemInStore = useOperator((state) => state.clear)
  // The book writes a close check and a routine need live here, beside the board
  // write, so a cleared item always wrote to the record it named first.
  const toggleCheck = usePortfolio((state) => state.toggleCheck)
  const completeRoutine = usePortfolio((state) => state.completeRoutine)
  const today = todayISO()

  useEffect(() => {
    let cancelled = false
    fetch("/api/ops/hud", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HUD request failed (${response.status})`)
        return (await response.json()) as HudPayload
      })
      .then((body) => {
        if (cancelled) return
        setPayload(body)
        setError(null)
      })
      .catch((problem: Error) => {
        if (!cancelled) setError(problem.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [nonce, scope.actorId])

  const refresh = useCallback(() => setNonce((value) => value + 1), [])

  /**
   * Write the action the item names, then pay for it. A write that the server
   * refuses is not paid for: the desk keeps the item and the error shows.
   */
  const complete = useCallback(
    async (item: PriorityItem | null) => {
      if (!item) return { gained: 0, already: true }
      if (bucket.cleared[item.id]) return { gained: 0, already: true }
      try {
        if (item.kind === "overdue" && item.targetId) {
          const response = await fetch("/api/ops/tasks", {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: item.targetId, status: "done" }),
          })
          // A refused write is not work done, so it is not paid for either.
          if (!response.ok) return { gained: 0, already: true }
        }
        if (item.kind === "check" && item.targetId) {
          toggleCheck(item.targetId)
        }
        if (item.kind === "routine" && item.targetId) {
          completeRoutine(item.targetId)
        }
        if (item.kind === "alert") {
          setAcked((current) => ({ ...current, [item.id]: true }))
        }
      } catch {
        // The board is a convenience here: a refused write leaves the item in place
        // rather than paying for work that did not happen.
        return { gained: 0, already: true }
      }
      const result = clearItemInStore(scope.actorId, item, today)
      if (!result.already) {
        cue("clear")
        void refresh()
      }
      return result
    },
    [bucket.cleared, clearItemInStore, completeRoutine, refresh, scope.actorId, today, toggleCheck],
  )

  const ack = useCallback(
    (alertId: string, xp = 20) => {
      const itemId = alertId.startsWith("alert:") ? alertId : `alert:${alertId}`
      if (bucket.cleared[itemId]) return
      setAcked((current) => ({ ...current, [itemId]: true }))
      clearItemInStore(
        scope.actorId,
        {
          id: itemId,
          kind: "alert",
          title: "Alert acknowledged",
          detail: "",
          companyId: null,
          companyName: null,
          href: "/alerts",
          action: "ack",
          targetId: alertId,
          tone: "down",
          xp,
          weight: 100,
          code: "ALR",
        },
        today,
      )
      cue("tick")
    },
    [bucket.cleared, clearItemInStore, scope.actorId, today],
  )

  const setLockIn = useCallback(
    (open: boolean, reason: LockInReason = "header") => {
      setLockInPath(open ? pathname : null)
      setLockInReason(reason)
      if (open) {
        cue("lockin")
      } else {
        cue("release")
      }
    },
    [pathname],
  )

  /**
   * Lock-In is a place you go, not a mode that follows you: the overlay is only
   * open while the operator is still on the desk they engaged it from. A
   * navigation therefore closes it without an effect writing state on every route.
   */
  const lockIn = lockInPath !== null && lockInPath === pathname

  const value = useMemo<HudState>(
    () => ({
      payload,
      loading,
      error,
      refresh,
      operator: bucket,
      cleared: bucket.cleared,
      complete,
      ack,
      lockIn,
      lockInReason,
      setLockIn,
      shortcuts,
      setShortcuts,
    }),
    [ack, bucket, complete, error, loading, lockIn, lockInReason, payload, refresh, setLockIn, shortcuts],
  )

  /**
   * Global hotkeys the shell owns: Shift+L for Lock-In, `?` for the sheet, and the
   * `G`-then-letter desk jumps. A bare key is ignored while the operator is typing.
   */
  const pending = useRef<{ until: number } | null>(null)
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const node = target as HTMLElement | null
      return Boolean(node && (node.tagName === "INPUT" || node.tagName === "TEXTAREA" || node.isContentEditable || node.tagName === "SELECT"))
    }
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target)) return
      const key = event.key.toLowerCase()
      if (event.shiftKey && key === "l" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        setLockIn(!lockIn, "hotkey")
        return
      }
      if (event.key === "?" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        setShortcuts(!shortcuts)
        return
      }
      if (event.key === "Escape") {
        if (shortcuts) setShortcuts(false)
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (pending.current && Date.now() <= pending.current.until) {
        const href = JUMP_MAP[key]
        pending.current = null
        if (href) {
          event.preventDefault()
          cue("open")
          router.push(href)
        }
        return
      }
      if (key === "g") {
        pending.current = { until: Date.now() + JUMP_WINDOW_MS }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [lockIn, router, setLockIn, shortcuts])

  return <HudContext.Provider value={value}>{children}</HudContext.Provider>
}

/** The progression band for the current user, for the header and Lock-In. */
export function useOperatorRank() {
  const { operator } = useHud()
  return rankFor(operator.xp)
}

export function useOpenBi() {
  return openBiDesk
}
