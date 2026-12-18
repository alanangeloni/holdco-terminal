"use client"

import { useCallback, useEffect, useState } from "react"
import { api } from "@/lib/ops/client"
import type { RollUp, Timeframe, TrailingReturn } from "@/lib/investments/nav"
import type {
  CashAccount,
  FundPosition,
  Liability,
  NavSnapshot,
  OperatingPosition,
  PublicHolding,
  RealAsset,
  ValuationMark,
  VentureHolding,
} from "@/lib/investments/types"
import type { OperatingMark } from "@/lib/investments/nav"

/**
 * The portfolio's client data.
 *
 * One fetch of `/api/investments` gives the desk its whole reading: the live roll-up,
 * the persisted NAV series, every trailing return and the mark ledger. Writes go
 * through their own endpoint and then refetch, so the desk always shows the row the
 * server actually wrote rather than an optimistic guess that might disagree with the
 * ledger.
 *
 * Nothing here computes a figure. The roll-up is the server's, from the same module
 * the unit tests exercise, so the KPI strip and the API can never disagree.
 */

export interface PortfolioPayload {
  asOf: string
  rollUp: RollUp
  series: { date: string; navCents: number }[]
  snapshots: NavSnapshot[]
  returns: TrailingReturn[]
  dates: string[]
  ledger: ValuationMark[]
  flows: {
    operatingCashCents: number
    incomeCents: number
    inflowCents: number
    publicDeployedCents: number
    ventureDeployedCents: number
    incubatingCents: number
    debtServiceCents: number
    reserveCents: number
  }
  counts: Record<string, number>
}

export interface OperatingRow extends OperatingPosition {
  mark: OperatingMark
  description: string
  history: ValuationMark[]
}

export interface PublicRow extends PublicHolding {
  marketValueCents: number
  costCents: number
  gainCents: number
  gainPct: number | null
  annualIncomeCents: number
  weightBps: number
}

export interface VentureRow extends VentureHolding {
  valueCents: number
  moic: number | null
  history: ValuationMark[]
}

export interface VenturePayload {
  rows: VentureRow[]
  metrics: {
    deployedCents: number
    markedCents: number
    distributedCents: number
    totalValueCents: number
    moic: number | null
    dpi: number | null
    rvpi: number | null
    tvpi: number | null
    active: number
    exited: number
    writtenOff: number
  }
  byStage: { key: string; valueCents: number; count: number; deployedCents: number }[]
  byInstrument: { key: string; valueCents: number; count: number; deployedCents: number }[]
  byVintage: { key: number; valueCents: number; count: number; deployedCents: number }[]
}

export interface PublicPayload {
  rows: PublicRow[]
  totalCents: number
}

/** The main portfolio reading, refreshed on every write. */
export function usePortfolio() {
  const [state, setState] = useState<{ data: PortfolioPayload | null; error: string | null }>({ data: null, error: null })
  const [nonce, setNonce] = useState(0)
  const loading = state.data === null && state.error === null

  useEffect(() => {
    let cancelled = false
    api<PortfolioPayload>("/api/investments")
      .then((body) => {
        if (!cancelled) setState({ data: body, error: null })
      })
      .catch((problem: Error) => {
        if (!cancelled) setState({ data: null, error: problem.message })
      })
    return () => {
      cancelled = true
    }
  }, [nonce])

  const refresh = useCallback(() => setNonce((value) => value + 1), [])
  return { data: state.data, error: state.error, loading, refresh }
}

export function useOperating(refreshKey = 0) {
  return useSleeve<{ rows: OperatingRow[] }>("/api/investments/operating", refreshKey)
}

export function usePublic(refreshKey = 0) {
  return useSleeve<PublicPayload>("/api/investments/public", refreshKey)
}

export function useVenture(refreshKey = 0) {
  return useSleeve<VenturePayload>("/api/investments/venture", refreshKey)
}

function useSleeve<T>(path: string, refreshKey: number) {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null })
  const [loadedFor, setLoadedFor] = useState("")
  const key = `${path}:${refreshKey}`
  useEffect(() => {
    let cancelled = false
    api<T>(path)
      .then((body) => {
        if (cancelled) return
        setState({ data: body, error: null })
        setLoadedFor(key)
      })
      .catch((problem: Error) => {
        if (cancelled) return
        setState({ data: null, error: problem.message })
        setLoadedFor(key)
      })
    return () => {
      cancelled = true
    }
  }, [path, key])
  // A stale payload from the previous filter is reported as loading rather than
  // drawn, so a sleeve never flashes the rows of the last query.
  const stale = loadedFor !== key
  return { data: stale ? null : state.data, error: stale ? null : state.error, loading: stale || (state.data === null && state.error === null) }
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

export async function recordSnapshot(date?: string) {
  return api<{ snapshot: NavSnapshot; rollUp: RollUp }>("/api/investments/snapshots", {
    method: "POST",
    body: JSON.stringify({ date, source: "manual" }),
  })
}

export async function updateOperatingMethod(id: string, patch: Record<string, unknown>) {
  return api<{ row: OperatingPosition }>(`/api/investments/operating?id=${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({ id, ...patch }),
  })
}

export async function markPublicHolding(id: string, input: { markCents: number; markAt?: string; source?: string; note?: string }) {
  return api<{ mark: ValuationMark }>("/api/investments/public", { method: "PATCH", body: JSON.stringify({ id, ...input }) })
}

export async function savePublicHolding(row: Record<string, unknown>) {
  return api<{ row: PublicHolding }>("/api/investments/public", { method: "PUT", body: JSON.stringify(row) })
}

export async function markVentureHolding(id: string, input: { currentMarkCents: number; at?: string; basis?: string; note?: string }) {
  return api<{ mark: ValuationMark }>("/api/investments/venture", { method: "PATCH", body: JSON.stringify({ id, ...input }) })
}

export async function saveVentureHolding(row: Record<string, unknown>) {
  return api<{ row: VentureHolding }>("/api/investments/venture", { method: "PUT", body: JSON.stringify(row) })
}

export async function deleteHolding(sleeve: string, id: string) {
  return api<{ ok: boolean; rollUp: RollUp }>(`/api/investments/import?sleeve=${sleeve}&id=${encodeURIComponent(id)}`, {
    method: "DELETE",
  })
}

export async function previewImport(kind: "public" | "venture", csv: string) {
  return api<{
    preview: { rows: Record<string, unknown>[]; issues: { line: number; column: string; message: string }[]; columns: string[]; total: number; clean: boolean }
    written: number
    error?: string
  }>("/api/investments/import", { method: "POST", body: JSON.stringify({ kind, csv }) })
}

export async function commitImport(kind: "public" | "venture", csv: string) {
  return api<{
    preview: { rows: Record<string, unknown>[]; issues: { line: number; column: string; message: string }[]; columns: string[]; total: number; clean: boolean }
    written: number
    ids?: string[]
    error?: string
  }>("/api/investments/import", { method: "POST", body: JSON.stringify({ kind, csv, commit: true }) })
}

export type { CashAccount, FundPosition, Liability, RealAsset, Timeframe }
