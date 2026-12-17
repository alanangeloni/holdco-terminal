"use client"

import { useEffect } from "react"
import { StatusPip } from "@/components/warroom/kit"
import { HOTKEY_GROUPS } from "@/lib/hotkeys"

/**
 * The keyboard sheet.
 *
 * One place that lists every hotkey the terminal answers to, grouped by what the
 * operator is doing. It reads no state: the keys are the keys, and a sheet that
 * drifted from the code would be worse than no sheet, so `lib/hotkeys.ts` is the
 * single table and this component only draws it.
 */
export function ShortcutsHud({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || (event.key === "?" && !event.metaKey && !event.ctrlKey)) {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div className="no-print fixed inset-0 z-[118] flex items-start justify-center px-3 pt-[7vh]" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
      <button type="button" aria-label="Close the shortcuts" className="absolute inset-0 cursor-default bg-background/75 backdrop-blur-[2px]" onClick={onClose} />
      <div className="wr-panel wr-corners-4 relative max-h-[86vh] w-full max-w-3xl overflow-y-auto border-amber/30 shadow-[0_30px_80px_-40px_rgba(0,0,0,0.9)]">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-border/80 bg-card px-3 py-2">
          <StatusPip tone="up" live label="Keys ready" />
          <span className="font-mono text-[10px] tracking-[0.24em] text-amber uppercase">Keyboard</span>
          <span className="font-mono text-[9px] tracking-[0.16em] text-muted-foreground uppercase">every hotkey the terminal answers to</span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto border border-border px-2 py-0.5 font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase hover:border-amber hover:text-amber"
          >
            close esc
          </button>
        </header>
        <div className="grid gap-3 p-3 sm:grid-cols-2">
          {HOTKEY_GROUPS.map((group) => (
            <section key={group.title} className="min-w-0">
              <div className="flex items-baseline gap-2 border-b border-border/70 pb-1">
                <h2 className="font-mono text-[10px] tracking-[0.18em] text-amber uppercase">{group.title}</h2>
                <span className="truncate font-mono text-[9px] text-muted-foreground">{group.blurb}</span>
              </div>
              <dl className="mt-1 grid gap-0.5">
                {group.rows.map((row, index) => (
                  <div key={`${group.title}-${index}-${row.keys.join("+")}`} className="flex items-baseline gap-2 py-0.5">
                    <dd className="flex shrink-0 items-center gap-1">
                      {row.keys.map((key) => (
                        <kbd
                          key={key}
                          className="inline-flex h-4 min-w-4 items-center justify-center border border-border bg-muted/60 px-1 font-mono text-[9px] text-foreground/90"
                        >
                          {key}
                        </kbd>
                      ))}
                    </dd>
                    <dt className="min-w-0 flex-1 truncate text-[11px]">{row.label}</dt>
                    {row.note ? <span className="shrink-0 font-mono text-[8.5px] text-muted-foreground">{row.note}</span> : null}
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <footer className="border-t border-border/70 px-3 py-1.5 font-mono text-[9px] text-muted-foreground">
          A desk jump is two keys: press <span className="text-amber">G</span> then the letter, inside a second.
        </footer>
      </div>
    </div>
  )
}
