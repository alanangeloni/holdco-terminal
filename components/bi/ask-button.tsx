"use client"

import { openBiDesk } from "@/components/bi/open"

/**
 * The one-line drop-in a page uses to hand the operator to the analyst with the
 * page's own context already filled in.
 *
 * Keep the call site small: `<BiAskButton question="…" />` in a page header is the
 * whole integration.
 */
export function BiAskButton({
  question,
  label = "Ask BI",
  className,
}: {
  question: string
  label?: string
  className?: string
}) {
  // The trailing "BI" is the accent, so the chip reads as one control rather than
  // a badge sitting beside a word.
  const accent = label.trim().toUpperCase().endsWith("BI")
  const head = accent ? label.trim().slice(0, label.trim().length - 2) : label
  return (
    <button
      type="button"
      onClick={() => openBiDesk(question)}
      data-bi-ask="true"
      title={`Ask the BI analyst: ${question}`}
      className={
        className ??
        "inline-flex items-center gap-1 border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase transition-colors hover:border-amber/60 hover:text-amber"
      }
    >
      {head.trim()}
      {accent ? <span className="text-amber">BI</span> : null}
    </button>
  )
}
