"use client"

import { useCallback, useMemo, useRef, useState } from "react"
import { api, useOpsData, useNow } from "@/lib/ops/client"
import type { WorkspacePayload } from "@/lib/ops/workspace"
import type { DocRecord, Subtask, Task, TaskEffort, TaskPriority, TaskStatus } from "@/lib/ops/types"
import type { Doc } from "@/lib/ops/doc"
import { parseDoc, serializeDoc } from "@/lib/ops/doc"

/**
 * The workspace client.
 *
 * One payload, one optimistic copy, and a write path that always refreshes from
 * the server after it lands. A drag is applied locally first so the card follows
 * the pointer without a round trip, and the server's answer replaces the local
 * guess: if the write is refused the card snaps back to where the server says it
 * is, rather than lying about work that did not happen.
 */

export interface WorkspaceState {
  payload: WorkspacePayload | null
  tasks: Task[]
  docs: DocRecord[]
  loading: boolean
  error: string | null
  refresh: () => void
  /** Apply a lane move locally, then write it. Returns the shipped task, if it shipped. */
  move: (id: string, toStatus: TaskStatus, toIndex: number) => Promise<Task | null>
  /** Patch one card. */
  update: (id: string, patch: Partial<Task>) => Promise<Task | null>
  create: (input: Partial<Task> & { title: string }) => Promise<Task | null>
  /** Tick a checklist item. */
  toggleSubtask: (taskId: string, subtaskId: string, done?: boolean) => Promise<void>
  addSubtask: (taskId: string, title: string) => Promise<void>
  removeSubtask: (taskId: string, subtaskId: string) => Promise<void>
  renameSubtask: (taskId: string, subtaskId: string, title: string) => Promise<void>
  saveDoc: (id: string, patch: { title?: string; body?: string; kind?: DocRecord["kind"]; pinned?: boolean; parentId?: string | null }) => Promise<void>
  createDoc: (input: { title: string; body?: string; companyId?: string | null; kind?: DocRecord["kind"]; template?: string; parentId?: string | null }) => Promise<DocRecord | null>
  archiveDoc: (id: string, archived: boolean) => Promise<void>
  /** The last ship, so the HUD can pulse once for it. */
  lastShip: { id: string; xp: number; at: number } | null
  clearLastShip: () => void
}

function patchList(tasks: Task[], id: string, patch: Partial<Task>) {
  return tasks.map((task) => (task.id === id ? { ...task, ...patch } : task))
}

export function useWorkspace(): WorkspaceState {
  const source = useOpsData<WorkspacePayload>("/api/ops/workspace", "workspace")
  const [localTasks, setLocalTasks] = useState<Task[] | null>(null)
  const [localDocs, setLocalDocs] = useState<DocRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [lastShip, setLastShip] = useState<{ id: string; xp: number; at: number } | null>(null)
  const localRef = useRef<Task[] | null>(null)

  const tasks = localTasks ?? source.data?.tasks ?? []
  const docs = localDocs ?? source.data?.docs ?? []

  const setTasks = useCallback((next: Task[]) => {
    localRef.current = next
    setLocalTasks(next)
  }, [])

  const refresh = useCallback(() => {
    localRef.current = null
    setLocalTasks(null)
    setLocalDocs(null)
    source.refresh()
  }, [source])

  const move = useCallback(
    async (id: string, toStatus: TaskStatus, toIndex: number) => {
      const before = localRef.current ?? source.data?.tasks ?? []
      const card = before.find((task) => task.id === id)
      if (!card) return null
      // Local first: lift the card out, then splice it in at the index the
      // pointer saw. The rank is a guess until the server answers.
      const rest = before.filter((task) => task.id !== id)
      const lane = rest.filter((task) => task.status === toStatus)
      const at = Math.max(0, Math.min(lane.length, toIndex))
      const neighbour = lane[at]
      const prior = lane[at - 1]
      const guessedRank = prior && neighbour ? Math.floor((prior.rank + neighbour.rank) / 2) : neighbour ? neighbour.rank - 1000 : prior ? prior.rank + 1000 : 1000
      setTasks(
        before.map((task) =>
          task.id === id
            ? { ...task, status: toStatus, rank: guessedRank, completedAt: toStatus === "done" ? new Date().toISOString() : task.completedAt }
            : task,
        ),
      )
      try {
        const body = await api<{ task: Task }>("/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id, move: true, status: toStatus, index: at }) })
        setTasks((localRef.current ?? before).map((task) => (task.id === id ? body.task : task)))
        if (body.task.status === "done" && card.status !== "done") {
          setLastShip({ id, xp: 0, at: Date.now() })
        }
        return body.task
      } catch (problem) {
        setError((problem as Error).message)
        // Snap back to the server's truth rather than the local guess.
        source.refresh()
        return null
      }
    },
    [source, setTasks],
  )

  const update = useCallback(
    async (id: string, patch: Partial<Task>) => {
      const before = localRef.current ?? source.data?.tasks ?? []
      setTasks(patchList(before, id, patch))
      try {
        const body = await api<{ task: Task }>("/api/ops/tasks", { method: "PATCH", body: JSON.stringify({ id, ...patch }) })
        setTasks((localRef.current ?? before).map((task) => (task.id === id ? body.task : task)))
        return body.task
      } catch (problem) {
        setError((problem as Error).message)
        setTasks(before)
        return null
      }
    },
    [source, setTasks],
  )

  const create = useCallback(
    async (input: Partial<Task> & { title: string }) => {
      try {
        const body = await api<{ task: Task }>("/api/ops/tasks", { method: "POST", body: JSON.stringify(input) })
        const before = localRef.current ?? source.data?.tasks ?? []
        setTasks([...before, body.task])
        return body.task
      } catch (problem) {
        setError((problem as Error).message)
        return null
      }
    },
    [source, setTasks],
  )

  const writeSubtask = useCallback(
    async (path: "POST" | "PATCH" | "DELETE", body: Record<string, unknown>) => {
      const before = localRef.current ?? source.data?.tasks ?? []
      try {
        const answer = await api<{ task: Task }>(path === "DELETE" ? `/api/ops/tasks?id=${encodeURIComponent(String(body.id))}&subtask=${encodeURIComponent(String(body.subtask))}` : "/api/ops/tasks", {
          method: path,
          body: path === "DELETE" ? undefined : JSON.stringify(body),
        })
        setTasks(before.map((task) => (task.id === answer.task.id ? answer.task : task)))
      } catch (problem) {
        setError((problem as Error).message)
      }
    },
    [source, setTasks],
  )

  const toggleSubtask = useCallback(
    async (taskId: string, subtaskId: string, done?: boolean) => {
      // Optimistic tick, so the bar moves under the pointer.
      const before = localRef.current ?? source.data?.tasks ?? []
      setTasks(
        before.map((task) =>
          task.id === taskId
            ? { ...task, subtasks: task.subtasks.map((item: Subtask) => (item.id === subtaskId ? { ...item, done: done ?? !item.done } : item)) }
            : task,
        ),
      )
      await writeSubtask("PATCH", { id: taskId, subtask: subtaskId, done })
    },
    [source, setTasks, writeSubtask],
  )

  const addSubtask = useCallback(
    async (taskId: string, title: string) => {
      if (!title.trim()) return
      await writeSubtask("POST", { id: taskId, subtaskOn: taskId, title })
    },
    [writeSubtask],
  )

  const removeSubtask = useCallback(
    async (taskId: string, subtaskId: string) => {
      await writeSubtask("DELETE", { id: taskId, subtask: subtaskId })
    },
    [writeSubtask],
  )

  const renameSubtask = useCallback(
    async (taskId: string, subtaskId: string, title: string) => {
      await writeSubtask("PATCH", { id: taskId, renameSubtask: subtaskId, title })
    },
    [writeSubtask],
  )

  const saveDoc = useCallback(
    async (id: string, patch: { title?: string; body?: string; kind?: DocRecord["kind"]; pinned?: boolean; parentId?: string | null }) => {
      const before = localDocs ?? source.data?.docs ?? []
      setLocalDocs(before.map((doc) => (doc.id === id ? { ...doc, ...patch, updatedAt: new Date().toISOString() } : doc)))
      try {
        const body = await api<{ doc: DocRecord }>("/api/ops/docs", { method: "PATCH", body: JSON.stringify({ id, ...patch }) })
        setLocalDocs((current) => (current ?? before).map((doc) => (doc.id === id ? body.doc : doc)))
      } catch (problem) {
        setError((problem as Error).message)
        setLocalDocs(before)
      }
    },
    [localDocs, source.data],
  )

  const createDoc = useCallback(
    async (input: { title: string; body?: string; companyId?: string | null; kind?: DocRecord["kind"]; template?: string; parentId?: string | null }) => {
      try {
        const body = await api<{ doc: DocRecord }>("/api/ops/docs", { method: "POST", body: JSON.stringify(input) })
        setLocalDocs([body.doc, ...(localDocs ?? source.data?.docs ?? [])])
        return body.doc
      } catch (problem) {
        setError((problem as Error).message)
        return null
      }
    },
    [localDocs, source.data],
  )

  const archiveDoc = useCallback(
    async (id: string, archived: boolean) => {
      try {
        await api<{ doc: DocRecord }>("/api/ops/docs", { method: "PATCH", body: JSON.stringify({ id, action: archived ? "archive" : "restore" }) })
        setLocalDocs((localDocs ?? source.data?.docs ?? []).filter((doc) => (archived ? doc.id !== id : true)))
      } catch (problem) {
        setError((problem as Error).message)
      }
    },
    [localDocs, source.data],
  )

  return {
    payload: source.data,
    tasks,
    docs,
    loading: source.loading,
    error: error ?? source.error,
    refresh,
    move,
    update,
    create,
    toggleSubtask,
    addSubtask,
    removeSubtask,
    renameSubtask,
    saveDoc,
    createDoc,
    archiveDoc,
    lastShip,
    clearLastShip: () => setLastShip(null),
  }
}

/** A doc as blocks, kept in local state so typing never re-serializes on a keystroke. */
export function useDocEditor(record: DocRecord | null) {
  const [doc, setDoc] = useState<Doc>(() => parseDoc(record?.body ?? ""))
  const [dirty, setDirty] = useState(false)
  // The id the editor's local blocks belong to. Switching pages resets the
  // editor during the render of the new page, which is where a reset belongs.
  const [editedId, setEditedId] = useState<string | null>(record?.id ?? null)

  if (record && record.id !== editedId) {
    setEditedId(record.id)
    setDoc(parseDoc(record.body))
    setDirty(false)
  }

  const change = useCallback((next: Doc) => {
    setDoc(next)
    setDirty(true)
  }, [])

  const serialized = useMemo(() => serializeDoc(doc), [doc])
  return { doc, change, serialized, dirty, reset: (value: string) => { setDoc(parseDoc(value)); setDirty(false) } }
}

/** "Now", so a due chip and a streak tick forward while the desk is open. */
export function useWorkspaceClock() {
  return useNow()
}

export type { Task, TaskEffort, TaskPriority, TaskStatus }
