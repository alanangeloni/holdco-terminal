"use client"

import { useCallback, useEffect, useSyncExternalStore } from "react"
import { clearUndoSlot, subscribeUndo, undoSnapshot, usePortfolio } from "@/lib/store"

/**
 * The undo toast.
 *
 * A destructive action in this app is a delete, a reset or a CSV import. The store
 * keeps a before-image of the book for exactly that case, in a slot that lives in
 * memory rather than in the persisted state — an undo that survived a reload would
 * fight the user's own later edits.
 *
 * This surfaces the slot. It subscribes to the store's own notification, so the
 * toast appears the moment a destructive action leaves a slot behind and vanishes
 * when the slot is spent. The window is short on purpose: undo is a reflex, not a
 * feature to browse.
 */
export function UndoToast() {
  const snapshot = useSyncExternalStore(subscribeUndo, undoSnapshot, () => "")
  const undo = usePortfolio((state) => state.undo)

  // When the window closes, retire the slot for real, which notifies and
  // re-renders the toast away. No polling, no stray event.
  useEffect(() => {
    if (!snapshot) return
    const id = window.setTimeout(() => clearUndoSlot(), 12_200)
    return () => window.clearTimeout(id)
  }, [snapshot])

  const putBack = useCallback(() => {
    undo()
  }, [undo])

  if (!snapshot) return null
  const label = snapshot.split(":").slice(1).join(":")

  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-8 z-[130] flex justify-center px-3">
      <div
        role="status"
        aria-live="polite"
        className="wr-panel wr-corners-4 pointer-events-auto flex max-w-lg items-center gap-3 border-amber/40 bg-card px-3 py-2 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)]"
      >
        <span className="min-w-0 flex-1 truncate text-xs">
          <span className="mr-1.5 font-mono text-[9px] tracking-[0.14em] text-amber uppercase">Undo</span>
          {label}
        </span>
        <button
          type="button"
          onClick={putBack}
          className="shrink-0 border border-amber/50 px-2 py-1 font-mono text-[10px] tracking-wider text-amber uppercase hover:bg-amber/10"
        >
          Put it back
        </button>
        <button
          type="button"
          onClick={() => clearUndoSlot()}
          aria-label="Dismiss"
          className="shrink-0 font-mono text-[10px] text-muted-foreground hover:text-foreground"
        >
          ✕
        </button>
      </div>
    </div>
  )
}
