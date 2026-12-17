"use client"

import { useCallback, useEffect, useState } from "react"
import { validateWrite, type CollectionRule, type ValidationIssue, type WriteKind } from "@/lib/ops/edit"
import { api } from "@/lib/ops/client"

/**
 * The client half of the edit wall.
 *
 * A write is not applied to the store until this has asked the server whether it
 * is allowed. The server also re-validates and returns the cleaned values, so the
 * row that lands is the row the server checked — not the shape a form happened to
 * produce.
 */

export interface WriteAnswer {
  ok: boolean
  values: Record<string, unknown>
  issues: ValidationIssue[]
  /** Set when the server refused the write outright, e.g. across a company wall. */
  error?: string
}

export async function requestWrite(input: {
  collection: string
  kind: WriteKind
  id?: string | null
  companyId?: string | null
  values?: Record<string, unknown>
}): Promise<WriteAnswer> {
  try {
    const body = await api<{ ok?: boolean; values?: Record<string, unknown>; issues?: ValidationIssue[] }>("/api/ops/edit", {
      method: "POST",
      body: JSON.stringify(input),
    })
    return { ok: body.ok !== false && !(body.issues ?? []).length, values: body.values ?? {}, issues: body.issues ?? [] }
  } catch (problem) {
    return { ok: false, values: {}, issues: [], error: (problem as Error).message }
  }
}

export interface WriteAccess {
  holdcoWide: boolean
  /** `null` means every company. */
  companies: string[] | null
  writable: Record<string, string[]>
  loading: boolean
}

let cached: WriteAccess | null = null

/** What this session may write. Cached for the tab: the wall does not move. */
export function useWriteAccess() {
  const [access, setAccess] = useState<WriteAccess>(cached ?? { holdcoWide: false, companies: [], writable: {}, loading: true })
  useEffect(() => {
    if (cached) return
    let live = true
    api<{ holdcoWide: boolean; companies: string[] | null; writable: Record<string, string[]> }>("/api/ops/edit")
      .then((body) => {
        cached = { ...body, loading: false }
        if (live) setAccess(cached)
      })
      .catch(() => {
        if (live) setAccess({ holdcoWide: false, companies: [], writable: {}, loading: false })
      })
    return () => {
      live = false
    }
  }, [])
  return access
}

/** Whether a desk should offer an edit for this collection at all. */
export function useCanWrite(collection: string, companyId?: string | null) {
  const access = useWriteAccess()
  const known = Object.prototype.hasOwnProperty.call(access.writable, collection)
  if (access.loading) return { allowed: false, loading: true as const }
  if (!known) return { allowed: false, loading: false as const }
  if (access.holdcoWide) return { allowed: true, loading: false as const }
  if (!companyId) return { allowed: false, loading: false as const }
  return { allowed: access.companies?.includes(companyId) ?? false, loading: false as const }
}

/**
 * The form state for one record.
 *
 * Validation runs on the same rule table the server uses, so a field that fails
 * here fails there for the same reason and with the same sentence. The first
 * submit marks every field as touched, so a form opens quiet and only starts
 * complaining once the reader has tried to save.
 */
export function useEditForm(rule: CollectionRule, initial: Record<string, unknown>) {
  const fields = rule.fields.filter((field) => !(rule.computed ?? []).includes(field.key))
  // The form is mounted fresh per record (the sheet keys it), so the seed is read
  // once in the initialiser rather than synchronised in an effect.
  const [values, setValues] = useState<Record<string, string>>(() => {
    const next: Record<string, string> = {}
    // A new record starts from the field's own default, so a form never opens on a
    // value its own range rejects (a 0-month horizon, at a 1-month minimum).
    const creating = !initial.id
    for (const field of fields) {
      const raw = initial[field.key]
      if (Array.isArray(raw)) next[field.key] = raw.join("\n")
      else if (raw === null || raw === undefined) next[field.key] = creating && field.default !== undefined ? String(field.default) : ""
      else next[field.key] = String(raw)
    }
    return next
  })
  const [touched, setTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [serverIssues, setServerIssues] = useState<ValidationIssue[]>([])
  const [error, setError] = useState<string | null>(null)

  const set = useCallback((key: string, value: string) => {
    setValues((current) => ({ ...current, [key]: value }))
  }, [])

  const candidate = useCallback(() => {
    const out: Record<string, unknown> = {}
    for (const field of fields) {
      const raw = values[field.key] ?? ""
      if (field.type === "list") {
        out[field.key] = raw
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
        continue
      }
      if (raw === "") continue
      out[field.key] = field.type === "number" || field.type === "integer" ? Number(raw.replace(/[,$%\s]/g, "")) : raw
    }
    return out
  }, [fields, values])

  const local = validateWrite({ ...rule, fields }, candidate(), { partial: Boolean(initial.id) })
  const issues = serverIssues.length ? serverIssues : touched ? local.issues : []
  const issueFor = (key: string) => issues.find((issue) => issue.field === key)?.message

  const submit = useCallback(
    async (input: { collection: string; kind: WriteKind; id?: string | null; companyId?: string | null }) => {
      setTouched(true)
      setBusy(true)
      setServerIssues([])
      setError(null)
      try {
        const answer = await requestWrite({ ...input, values: candidate() })
        if (!answer.ok) {
          if (answer.error) setError(answer.error)
          else setServerIssues(answer.issues)
          return { ok: false as const }
        }
        return { ok: true as const, values: answer.values }
      } finally {
        setBusy(false)
      }
    },
    [candidate],
  )

  return { fields, values, set, issues, issueFor, touched, busy, error, submit, setError }
}
