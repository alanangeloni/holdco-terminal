"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useScope } from "@/lib/scope"
import type { CrmSnapshot } from "@/lib/crm/repo"
import type { Account, ActivityEntry, AutomationRule, AutomationRun, BoardItem, Deal } from "@/lib/crm/model"

/**
 * The CRM's browser side.
 *
 * The desk never reads a table: every figure comes from `/api/crm`, which narrows
 * on the server before it answers. That is the whole reason the CRM is server-backed
 * rather than another localStorage book — a wall that only exists in the browser is
 * not a wall.
 *
 * The hook keeps one snapshot and a small set of writes that re-read it. A write is
 * optimistic only in the sense that the desk disables the control while it runs; the
 * row that comes back is the server's, so a weighted pipeline can never be computed
 * from a value the client invented.
 */

export async function crmApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = typeof (body as { error?: string })?.error === "string" ? (body as { error: string }).error : `Request failed (${response.status})`
    throw new Error(message)
  }
  return body as T
}

export interface CrmState {
  snapshot: CrmSnapshot | null
  error: string | null
  loading: boolean
  busy: boolean
  refresh: () => void
  /** Narrow to one company inside the session's scope. `null` is the whole scope. */
  focus: string | null
  setFocus: (companyId: string | null) => void
  createAccount: (input: Record<string, unknown>) => Promise<Account | null>
  updateAccount: (id: string, input: Record<string, unknown>) => Promise<Account | null>
  createDeal: (input: Record<string, unknown>) => Promise<Deal | null>
  updateDeal: (id: string, input: Record<string, unknown>) => Promise<Deal | null>
  moveDeal: (id: string, stage: string) => Promise<Deal | null>
  logActivity: (input: Record<string, unknown>) => Promise<ActivityEntry | null>
  createBoardItem: (input: Record<string, unknown>) => Promise<BoardItem | null>
  updateBoardItem: (id: string, input: Record<string, unknown>) => Promise<BoardItem | null>
  reassign: (id: string, ownerActorId: string) => Promise<BoardItem | null>
  escalate: (id: string, flag?: boolean) => Promise<BoardItem | null>
  createRule: (input: Record<string, unknown>) => Promise<AutomationRule | null>
  updateRule: (id: string, input: Record<string, unknown>) => Promise<AutomationRule | null>
  deleteRule: (id: string) => Promise<void>
  runRule: (id: string) => Promise<AutomationRun[]>
  runAllRules: () => Promise<AutomationRun[]>
}

export function useCrm(): CrmState {
  const scope = useScope()
  const [snapshot, setSnapshot] = useState<CrmSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const [busy, setBusy] = useState(false)
  const loading = snapshot === null && error === null

  useEffect(() => {
    let cancelled = false
    const path = focus ? `/api/crm?companyId=${encodeURIComponent(focus)}` : "/api/crm"
    crmApi<CrmSnapshot>(path)
      .then((body) => {
        if (!cancelled) {
          setSnapshot(body)
          setError(null)
        }
      })
      .catch((problem: Error) => {
        if (!cancelled) {
          setSnapshot(null)
          setError(problem.message)
        }
      })
    return () => {
      cancelled = true
    }
    // A scope change is a different book; re-read it rather than reusing the last.
  }, [focus, nonce, scope.actorId, scope.companyIds])

  const refresh = useCallback(() => setNonce((value) => value + 1), [])

  /** One write wrapper: busy, then re-read so every derived figure is the server's. */
  const write = useCallback(
    async <T,>(run: () => Promise<T>): Promise<T | null> => {
      setBusy(true)
      try {
        const result = await run()
        setNonce((value) => value + 1)
        return result
      } catch (problem) {
        setError((problem as Error).message)
        return null
      } finally {
        setBusy(false)
      }
    },
    [],
  )

  const state = useMemo<CrmState>(() => {
    const post = <T,>(path: string, body: unknown) =>
      crmApi<T>(path, { method: "POST", body: JSON.stringify(body) })
    const patch = <T,>(path: string, body: unknown) =>
      crmApi<T>(path, { method: "PATCH", body: JSON.stringify(body) })
    return {
      snapshot,
      error,
      loading,
      busy,
      refresh,
      focus,
      setFocus,
      createAccount: (input) => write(async () => (await post<{ account: Account }>("/api/crm", input)).account),
      updateAccount: (id, input) => write(async () => (await patch<{ account: Account }>("/api/crm", { id, ...input })).account),
      createDeal: (input) => write(async () => (await post<{ deal: Deal }>("/api/crm/deals", input)).deal),
      updateDeal: (id, input) => write(async () => (await patch<{ deal: Deal }>("/api/crm/deals", { id, ...input })).deal),
      moveDeal: (id, stage) => write(async () => (await patch<{ deal: Deal }>("/api/crm/deals", { id, stage, move: true })).deal),
      logActivity: (input) => write(async () => (await post<{ activity: ActivityEntry }>("/api/crm/activity", input)).activity),
      createBoardItem: (input) => write(async () => (await post<{ item: BoardItem }>("/api/crm/board", input)).item),
      updateBoardItem: (id, input) => write(async () => (await patch<{ item: BoardItem }>("/api/crm/board", { id, ...input })).item),
      reassign: (id, ownerActorId) =>
        write(async () => (await patch<{ item: BoardItem }>("/api/crm/board", { id, action: "reassign", ownerActorId })).item),
      escalate: (id, flag = true) =>
        write(async () => (await patch<{ item: BoardItem }>("/api/crm/board", { id, action: "escalate", flag })).item),
      createRule: (input) => write(async () => (await post<{ rule: AutomationRule }>("/api/crm/rules", input)).rule),
      updateRule: (id, input) => write(async () => (await patch<{ rule: AutomationRule }>("/api/crm/rules", { id, ...input })).rule),
      deleteRule: async (id) => {
        await write(async () => crmApi<{ deleted: string }>(`/api/crm/rules?id=${encodeURIComponent(id)}`, { method: "DELETE" }))
      },
      runRule: async (id) => {
        const result = await write(async () => (await post<{ runs: AutomationRun[] }>("/api/crm/rules", { run: id })).runs)
        return result ?? []
      },
      runAllRules: async () => {
        const result = await write(async () => (await post<{ runs: AutomationRun[] }>("/api/crm/rules", { runAll: true })).runs)
        return result ?? []
      },
    }
  }, [snapshot, error, loading, busy, refresh, focus, write])

  return state
}
