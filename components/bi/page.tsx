"use client"

import { useSearchParams } from "next/navigation"
import { BiDesk } from "@/components/bi/desk"

/**
 * The /bi route.
 *
 * The desk fills the page rather than opening over it, so the analyst can be
 * tabbed and bookmarked like any other desk. The overlay form the hotkey opens is
 * the same component with a close control.
 *
 * `?q=` carries a question in from the global search palette, so "Ask BI: …" lands
 * here with the question already asked rather than with an empty box.
 */
export function BiDeskPage() {
  const params = useSearchParams()
  const question = params.get("q")?.trim() || null
  return (
    <div className="flex h-full min-h-0 flex-col">
      <BiDesk inline initialQuestion={question} />
    </div>
  )
}
