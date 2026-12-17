"use client"

import { useCallback, useMemo } from "react"
import { usePortfolio } from "@/lib/store"
import type { SavedTableView } from "@/components/ui/shared-table"

/**
 * Saved views for one desk.
 *
 * A view is a name, the search text, the filter chip and the sort, kept on the
 * book against the desk's own path so two desks never share a namespace. The store
 * already owns the rows, the audit line and the undo slot, so this hook only shapes
 * them for a table.
 */
export function useSavedViews(href: string) {
  const saved = usePortfolio((state) => state.savedViews)
  const saveView = usePortfolio((state) => state.saveView)
  const deleteView = usePortfolio((state) => state.deleteView)

  const mine = useMemo(
    () =>
      saved
        .filter((view) => view.href === href)
        .map<SavedTableView>((view) => {
          const params = new URLSearchParams(view.query.replace(/^\?/, ""))
          return {
            id: view.id,
            name: view.name,
            query: params.get("q") ?? "",
            filter: params.get("f"),
            sort: params.get("s"),
          }
        }),
    [saved, href],
  )

  const onSave = useCallback(
    (view: { name: string; query: string; filter?: string | null; sort?: string | null }) => {
      const params = new URLSearchParams()
      if (view.query) params.set("q", view.query)
      if (view.filter) params.set("f", view.filter)
      if (view.sort) params.set("s", view.sort)
      saveView({ href, name: view.name, query: params.toString() })
    },
    [href, saveView],
  )

  const onDelete = useCallback((id: string) => deleteView(id), [deleteView])

  return { saved: mine, onSave, onDelete }
}
