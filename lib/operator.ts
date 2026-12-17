"use client"

import { create } from "zustand"
import { persist } from "zustand/middleware"
import { EMPTY_OPERATOR, clearMission, logFocus, type Mission, type OperatorState } from "@/lib/missions"

/**
 * The operator's own telemetry.
 *
 * Deliberately kept apart from the book: this is a scoreboard for the person at
 * the keyboard, never a financial record. It persists under its own localStorage
 * key and is bucketed by actor id, so two people on the same browser do not share
 * a streak, and a book reset never touches it.
 *
 * The store holds only what the operator did. The mission queue itself is
 * recomputed from the book and the board every time it is read, so a mission that
 * resolves on the book stops being offered.
 */

export const OPERATOR_KEY = "holdco-operator-v1"

export interface OperatorBucket extends OperatorState {
  /** The last day the operator opened the terminal, for the session-focus clock. */
  lastSeenOn: string | null
}

/**
 * One frozen empty bucket, shared by every read of an actor with no record yet.
 * `operatorFor` is a store selector, so it has to return the *same* object for the
 * same state or React reads a new snapshot on every render and loops.
 */
export const BLANK_OPERATOR: OperatorBucket = Object.freeze({
  ...EMPTY_OPERATOR,
  cleared: Object.freeze({}) as Record<string, string>,
  focusMinutes: Object.freeze({}) as Record<string, number>,
  lastSeenOn: null,
})

function blank(): OperatorBucket {
  return { ...EMPTY_OPERATOR, cleared: {}, focusMinutes: {}, lastSeenOn: null }
}

interface OperatorStore {
  /** Keyed by actor id; `demo` for a signed-out viewer. */
  byActor: Record<string, OperatorBucket>
  clear: (actorId: string | null, mission: Mission | null, today: string) => { gained: number; already: boolean }
  focus: (actorId: string | null, minutes: number, today: string) => void
  markSeen: (actorId: string | null, today: string) => void
  reset: (actorId: string | null) => void
}

export function operatorFor(state: { byActor: Record<string, OperatorBucket> }, actorId: string | null): OperatorBucket {
  return state.byActor[actorId ?? "demo"] ?? BLANK_OPERATOR
}

export const useOperator = create<OperatorStore>()(
  persist(
    (set, get) => ({
      byActor: {},
      clear: (actorId, mission, today) => {
        if (!mission) return { gained: 0, already: false }
        const key = actorId || "demo"
        const current = get().byActor[key] ?? blank()
        const result = clearMission(current, mission, today)
        if (result.already) return { gained: 0, already: true }
        const next: OperatorBucket = { ...current, ...result.state }
        set((state) => ({ byActor: { ...state.byActor, [key]: next } }))
        return { gained: result.gained, already: false }
      },
      focus: (actorId, minutes, today) => {
        const key = actorId || "demo"
        const current = get().byActor[key] ?? blank()
        const next: OperatorBucket = { ...current, ...logFocus(current, minutes, today) }
        set((state) => ({ byActor: { ...state.byActor, [key]: next } }))
      },
      markSeen: (actorId, today) => {
        const key = actorId || "demo"
        const current = get().byActor[key] ?? blank()
        if (current.lastSeenOn === today) return
        set((state) => ({ byActor: { ...state.byActor, [key]: { ...current, lastSeenOn: today } } }))
      },
      reset: (actorId) => {
        const key = actorId || "demo"
        set((state) => ({ byActor: { ...state.byActor, [key]: blank() } }))
      },
    }),
    {
      name: OPERATOR_KEY,
      // Only the scoreboard is persisted; the actions are re-created on load.
      partialize: (state) => ({ byActor: state.byActor }) as unknown as OperatorStore,
    },
  ),
)
