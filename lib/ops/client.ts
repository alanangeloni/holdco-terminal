"use client"

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { useRouter } from "next/navigation"
import { requestBoot } from "@/lib/boot"
import type {
  Actor,
  AgentTokenSummary,
  Channel,
  OpsActivity,
  Post,
  Task,
  TaskComment,
} from "@/lib/ops/types"

export interface OpsPrincipal {
  actorId: string
  name: string
  kind: "human" | "agent"
  role: "owner" | "admin" | "member"
  companyIds: string[]
  via: "session" | "token"
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message = typeof body?.error === "string" ? body.error : `Request failed (${response.status})`
    throw new Error(message)
  }
  return body as T
}

/** A tiny fetch-with-revalidate hook; the ops pages are all server-backed. */
export function useOpsData<T>(path: string, key: string) {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null })
  const [nonce, setNonce] = useState(0)
  const loading = state.data === null && state.error === null

  useEffect(() => {
    let cancelled = false
    api<T>(path)
      .then((body) => {
        if (!cancelled) setState({ data: body, error: null })
      })
      .catch((problem: Error) => {
        if (!cancelled) setState({ data: null, error: problem.message })
      })
    return () => {
      cancelled = true
    }
  }, [path, nonce, key])

  const refresh = useCallback(() => setNonce((value) => value + 1), [])
  return { data: state.data, error: state.error, loading, refresh }
}

const clockListeners = new Set<() => void>()
let clockTimer: ReturnType<typeof setInterval> | null = null

function subscribeClock(listener: () => void) {
  clockListeners.add(listener)
  if (!clockTimer) {
    clockTimer = setInterval(() => {
      for (const notify of clockListeners) notify()
    }, 30_000)
  }
  return () => {
    clockListeners.delete(listener)
    if (clockListeners.size === 0 && clockTimer) {
      clearInterval(clockTimer)
      clockTimer = null
    }
  }
}

/**
 * "Now" as an external store, so a render never reads the clock itself and the
 * staleness flags still tick forward while a page is open.
 */
export function useNow() {
  return useSyncExternalStore(subscribeClock, () => Date.now(), () => 0)
}

export function useOpsRoster() {
  // `null` key keeps members from re-reading a list the server already pruned.
  return useOpsData<{ actors: Actor[]; canSeeHoldco: boolean }>("/api/ops/actors", "roster")
}

export function useOpsTasks(companyId?: string | null) {
  const search = companyId ? `?companyId=${encodeURIComponent(companyId)}` : ""
  return useOpsData<{ tasks: Task[] }>(`/api/ops/tasks${search}`, `tasks:${companyId ?? "all"}`)
}

export function useOpsActivity(filters: { companyId?: string | null; kind?: string; actorId?: string } = {}) {
  const params = new URLSearchParams()
  if (filters.companyId) params.set("companyId", filters.companyId)
  if (filters.kind) params.set("kind", filters.kind)
  if (filters.actorId) params.set("actor", filters.actorId)
  const search = params.toString()
  return useOpsData<{ events: OpsActivity[] }>(`/api/ops/activity${search ? `?${search}` : ""}`, `activity:${search}`)
}

export function useOpsChannels() {
  return useOpsData<{ channels: Channel[]; posts: Post[] }>("/api/ops/collab", "collab")
}

export function useOpsTokens() {
  return useOpsData<{ tokens: AgentTokenSummary[] }>("/api/ops/tokens", "tokens")
}

export async function commentOnTask(taskId: string, body: string) {
  return api<{ comment: TaskComment }>("/api/ops/tasks", { method: "POST", body: JSON.stringify({ commentOn: taskId, body }) })
}

export function useSessionSwitcher() {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const switchTo = async (actorId: string) => {
    setBusy(actorId)
    setError(null)
    try {
      await api("/api/ops/session", { method: "POST", body: JSON.stringify({ actorId }) })
      /**
       * Switching principal is a session change, not a page change: the server
       * component tree, the scope context and every cached route payload all have
       * to be resolved again under the new cookie. A document navigation is the
       * one way to be certain every desk re-reads its wall rather than replaying a
       * payload prefetched for the previous session. The boot sequence then plays
       * over the fresh document with the clearance the server just resolved.
       */
      requestBoot()
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a session change must re-resolve every server component
      window.location.assign("/")
    } catch (problem) {
      setError((problem as Error).message)
      setBusy(null)
    }
  }
  const signOut = async () => {
    setBusy("out")
    try {
      await api("/api/ops/session", { method: "DELETE" })
      router.refresh()
      router.push("/switch")
    } finally {
      setBusy(null)
    }
  }
  return { switchTo, signOut, busy, error }
}

export function useDemoAccounts() {
  return useOpsData<{
    accounts: { id: string; name: string; kind: "human" | "agent"; role: "owner" | "admin" | "member"; jobTitle: string; platform: string | null; companyIds: string[] }[]
    principal: OpsPrincipal | null
  }>("/api/ops/session", "session")
}

export function useGroupedTasks(tasks: Task[]) {
  return useMemo(() => {
    const groups = new Map<string, Task[]>()
    for (const task of tasks) {
      const key = task.assigneeActorId ?? "unassigned"
      const list = groups.get(key) ?? []
      list.push(task)
      groups.set(key, list)
    }
    return groups
  }, [tasks])
}
