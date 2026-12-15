"use client"

import { BiDesk } from "@/components/bi/desk"

/**
 * The /bi route.
 *
 * The desk fills the page rather than opening over it, so the analyst can be
 * bookmarked and tabbed like any other desk. The overlay form the hotkey opens is
 * the same component with a close control.
 */
export function BiDeskPage() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <BiDesk inline />
    </div>
  )
}
