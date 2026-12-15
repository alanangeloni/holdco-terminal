import type { Book } from "./types"

/**
 * A KPI's reading, its definition, and whether it should be raising an alert.
 *
 * The Scorecard owns the reading (actual against target). The definitions desk owns
 * the meaning, the source, the owner and the alert threshold. This joins them by
 * company and name, so a KPI that has no definition is reported as undefined
 * rather than quietly skipped — a target with no definition is exactly the thing
 * worth surfacing.
 */
export interface KpiBoardRow {
  kpi: Book["kpis"][number]
  definition: Book["kpiDefs"][number] | null
  /** Actual less target, in the KPI's own unit. */
  gap: number
  /** True when the reading is on the wrong side of the target. */
  offSide: boolean
  /** The gap as a fraction of the target. */
  relative: number
  /** The threshold from the definition, or null when it has none. */
  alertAt: number | null
  /** True when the miss is wider than the definition's own threshold. */
  alerts: boolean
}

export function kpiBoard(book: Pick<Book, "kpis" | "kpiDefs">): KpiBoardRow[] {
  return book.kpis.map((kpi) => {
    const definition = book.kpiDefs.find((row) => row.companyId === kpi.companyId && row.name === kpi.name) ?? null
    const gap = kpi.actual - kpi.target
    const offSide = kpi.direction === "up" ? gap < 0 : gap > 0
    const relative = kpi.target ? Math.abs(gap) / Math.abs(kpi.target) : 0
    const threshold = definition?.alertAt ?? null
    return {
      kpi,
      definition,
      gap,
      offSide,
      relative,
      alertAt: threshold,
      alerts: threshold !== null && offSide && relative > threshold,
    }
  })
}

/** Only the rows a definition says are worth an alert. */
export function kpiAlerts(book: Pick<Book, "kpis" | "kpiDefs">) {
  return kpiBoard(book).filter((row) => row.alerts)
}

/** Definitions that no KPI row matches, which is a stale definition. */
export function orphanDefinitions(book: Pick<Book, "kpis" | "kpiDefs">) {
  return book.kpiDefs.filter(
    (definition) => !book.kpis.some((kpi) => kpi.companyId === definition.companyId && kpi.name === definition.name),
  )
}
