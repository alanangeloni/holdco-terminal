"use client"

import { useCallback, useMemo } from "react"
import { usePortfolio, captureUndo, snapshotData } from "@/lib/store"
import { requestWrite } from "@/lib/ops/edit-client"
import { EDITABLE, ruleFor, type WriteKind } from "@/lib/ops/edit"

/**
 * Applying a write.
 *
 * The one path every edit takes: ask the server, and only if it says yes, apply the
 * row it sent back to the store. The store's own actions are what write, so the
 * audit log, the activity feed and the undo slot all fire exactly as they do for a
 * seeded write — this module only decides *whether* to call them.
 *
 * An archive is a soft delete. It sets the row's archive flag rather than removing
 * it, keeps the row readable, and leaves an undo slot holding the book as it was,
 * so the toast can put it back. Nothing here ever hard-deletes a seeded row.
 */

export interface WriteOutcome {
  ok: boolean
  id?: string
  error?: string
  issues?: { field: string; message: string }[]
}

type Applier = (values: Record<string, unknown>, id: string | null, companyId: string | null) => string | null

/** Which store action writes which collection, and what shape the row takes. */
function useAppliers(): Record<string, Applier> {
  const state = usePortfolio()
  return useMemo(() => {
    const now = () => new Date().toISOString().slice(0, 10)
    return {
      work: (values, id) => {
        if (id) {
          state.updateWork(id, values)
          return id
        }
        return state.addWork({
          companyId: String(values.companyId ?? ""),
          title: String(values.title ?? "Untitled"),
          assigneeId: (values.assigneeId as string) || null,
          status: (values.status as "backlog" | "doing" | "blocked" | "done") ?? "backlog",
          due: (values.due as string) || null,
          notes: String(values.notes ?? ""),
          priority: Number(values.priority ?? 2),
          doneNote: String(values.doneNote ?? ""),
          nextNote: String(values.nextNote ?? ""),
          stuckNote: String(values.stuckNote ?? ""),
        } as never)
      },
      objectives: (values, id) => {
        if (id) {
          state.updateObjective(id, values as never)
          return id
        }
        return state.addObjective({
          companyId: String(values.companyId ?? ""),
          quarter: String(values.quarter ?? ""),
          title: String(values.title ?? "Untitled"),
          ownerId: (values.ownerId as string) || null,
          progress: Number(values.progress ?? 0),
          keyResults: (values.keyResults as string[]) ?? [],
        })
      },
      kpis: (values, id) => {
        if (id) {
          state.updateKpi(id, values as never)
          return id
        }
        return state.addKpi({
          companyId: String(values.companyId ?? ""),
          name: String(values.name ?? "New KPI"),
          unit: String(values.unit ?? ""),
          target: Number(values.target ?? 0),
          actual: Number(values.actual ?? 0),
          direction: (values.direction as "up" | "down") ?? "up",
          kind: (values.kind as "input" | "output") ?? "output",
        })
      },
      kpiDefs: (values, id) => {
        if (id) {
          state.updateKpiDef(id, values as never)
          return id
        }
        return state.addKpiDef({
          companyId: String(values.companyId ?? ""),
          name: String(values.name ?? ""),
          definition: String(values.definition ?? ""),
          source: String(values.source ?? ""),
          alertAt: values.alertAt === undefined ? null : Number(values.alertAt),
          ownerId: (values.ownerId as string) || null,
        })
      },
      meetings: (values, id) => {
        if (id) {
          state.updateMeeting(id, values as never)
          return id
        }
        return state.addMeeting({
          companyId: String(values.companyId ?? ""),
          title: String(values.title ?? "Meeting"),
          kind: (values.kind as never) ?? "operating",
          at: String(values.at ?? now()),
          attendees: (values.attendees as string[]) ?? [],
          notes: String(values.notes ?? ""),
        })
      },
      documents: (values, id) => {
        if (id) {
          state.updateDocument(id, values as never)
          return id
        }
        return state.addDocument({
          companyId: String(values.companyId ?? ""),
          name: String(values.name ?? "Document"),
          kind: (values.kind as never) ?? "other",
          location: String(values.location ?? ""),
          added: now(),
          addedBy: "Operator",
          note: String(values.note ?? ""),
        })
      },
      routines: (values, id) => {
        if (id) {
          state.updateRoutine(id, values as never)
          return id
        }
        return state.addRoutine({
          companyId: String(values.companyId ?? ""),
          title: String(values.title ?? "Routine"),
          cadence: (values.cadence as never) ?? "weekly",
          ownerId: (values.ownerId as string) || null,
          nextDue: String(values.nextDue ?? now()),
          lastDone: null,
          steps: (values.steps as string[]) ?? [],
          checkId: null,
        })
      },
      candidates: (values, id) => {
        if (id) {
          state.updateCandidate(id, values as never)
          return id
        }
        return state.addCandidate({
          roleId: String(values.roleId ?? ""),
          name: String(values.name ?? "Candidate"),
          stage: (values.stage as never) ?? "sourced",
          source: String(values.source ?? "Manual"),
          updated: now(),
          note: String(values.note ?? ""),
        })
      },
      roles: (values, id) => {
        if (id) {
          state.updateRole(id, values as never)
          return id
        }
        return state.addRole({
          companyId: String(values.companyId ?? ""),
          title: String(values.title ?? "Role"),
          status: (values.status as never) ?? "open",
        })
      },
      deals: (values, id) => {
        if (id) {
          state.updateDeal(id, values as never)
          return id
        }
        return state.addDeal({
          companyId: String(values.companyId ?? ""),
          name: String(values.name ?? "Deal"),
          customerName: String(values.customerName ?? ""),
          stage: (values.stage as never) ?? "lead",
          amount: Number(values.amount ?? 0),
          expectedClose: String(values.expectedClose ?? now()),
          ownerId: (values.ownerId as string) || null,
          probability: values.probability === undefined ? undefined : Number(values.probability),
        })
      },
      allocations: (values, id) => {
        if (id) {
          state.updateAllocation(id, values as never)
          return id
        }
        return state.addAllocation({
          companyId: String(values.companyId ?? ""),
          personId: String(values.personId ?? ""),
          percent: Number(values.percent ?? 0),
        })
      },
      people: (values, id) => {
        if (id) {
          state.updatePerson(id, values as never)
          return id
        }
        return state.addPerson({
          name: String(values.name ?? "Person"),
          kind: (values.kind as "person" | "agent") ?? "person",
          role: String(values.role ?? ""),
          status: (values.status as "active" | "inactive") ?? "active",
          reportsToId: (values.reportsToId as string) || null,
          annualCost: Number(values.annualCost ?? 0),
          homeCompanyId: String(values.companyId ?? ""),
          runtime: "",
          monthlyRuns: 0,
        })
      },
      scenarios: (values, id) => {
        if (id) {
          state.updateScenario(id, values as never)
          return id
        }
        return state.addScenario({
          name: String(values.name ?? "Scenario"),
          note: String(values.note ?? ""),
          revenueDelta: Number(values.revenueDelta ?? 0),
          costDelta: Number(values.costDelta ?? 0),
          horizon: Number(values.horizon ?? 12),
        })
      },
      invoices: (values, id) => {
        if (id) {
          state.updateInvoice(id, values as never)
          return id
        }
        return state.addInvoice({
          companyId: String(values.companyId ?? ""),
          customerId: String(values.customerId ?? ""),
          number: String(values.number ?? "INV-NEW"),
          issue: String(values.issue ?? now()),
          due: String(values.due ?? now()),
          amount: Number(values.amount ?? 0),
          status: (values.status as never) ?? "open",
        })
      },
      bills: (values, id) => {
        if (id) {
          state.updateBill(id, values as never)
          return id
        }
        return state.addBill({
          companyId: String(values.companyId ?? ""),
          vendorId: String(values.vendorId ?? ""),
          number: String(values.number ?? "BILL-NEW"),
          issue: String(values.issue ?? now()),
          due: String(values.due ?? now()),
          amount: Number(values.amount ?? 0),
          status: (values.status as never) ?? "open",
          category: String(values.category ?? ""),
        })
      },
      customers: (values, id) => {
        if (id) {
          state.updateCustomer(id, values as never)
          return id
        }
        return state.addCustomer({
          companyId: String(values.companyId ?? ""),
          name: String(values.name ?? "Customer"),
          segment: String(values.segment ?? ""),
          since: String(values.since ?? now()),
        })
      },
      vendors: (values, id) => {
        if (id) {
          state.updateVendor(id, values as never)
          return id
        }
        return state.addVendor({
          companyId: String(values.companyId ?? ""),
          name: String(values.name ?? "Vendor"),
          category: String(values.category ?? ""),
        })
      },
      assets: (values, id) => {
        if (id) {
          state.updateAsset(id, values as never)
          return id
        }
        return state.addAsset({
          companyId: String(values.companyId ?? ""),
          name: String(values.name ?? "Asset"),
          category: (values.category as never) ?? "other",
          bookValue: Number(values.bookValue ?? 0),
          acquired: String(values.acquired ?? now()),
          location: String(values.location ?? ""),
          notes: String(values.notes ?? ""),
        })
      },
      risks: (values, id) => {
        if (id) {
          state.updateRisk(id, values as never)
          return id
        }
        return state.addRisk({
          companyId: String(values.companyId ?? ""),
          title: String(values.title ?? "Risk"),
          severity: Number(values.severity ?? 3),
          likelihood: Number(values.likelihood ?? 3),
          ownerId: (values.ownerId as string) || null,
          mitigation: String(values.mitigation ?? ""),
          status: (values.status as never) ?? "open",
        })
      },
      events: (values, id) => {
        if (id) {
          state.updateEvent(id, values as never)
          return id
        }
        return state.addEvent({
          companyId: String(values.companyId ?? ""),
          title: String(values.title ?? "Date"),
          kind: (values.kind as never) ?? "filing",
          due: String(values.due ?? now()),
          status: (values.status as never) ?? "upcoming",
        })
      },
      pages: (values, id) => {
        if (id) {
          state.updatePage(id, values as never)
          return id
        }
        return state.addPage({
          companyId: String(values.companyId ?? ""),
          title: String(values.title ?? "Page"),
          kind: (values.kind as never) ?? "brief",
          body: String(values.body ?? ""),
          reviewDate: (values.reviewDate as string) || undefined,
        })
      },
      companies: (values, id) => {
        if (id) {
          state.updateCompany(id, values as never)
          return id
        }
        return null
      },
    } as Record<string, Applier>
  }, [state])
}

/** The collections whose rows carry an archive flag this interface can set. */
const ARCHIVABLE = new Set([
  "work",
  "objectives",
  "kpis",
  "kpiDefs",
  "routines",
  "candidates",
  "roles",
  "deals",
  "customers",
  "vendors",
  "assets",
  "risks",
  "documents",
  "people",
  "invoices",
  "bills",
])

export function useRecordWrite(collection: string) {
  const apply = useAppliers()
  const rule = ruleFor(collection)

  const commit = useCallback(
    async (
      kind: WriteKind,
      input: { id?: string | null; companyId?: string | null; values?: Record<string, unknown> },
    ): Promise<WriteOutcome> => {
      const answer = await requestWrite({
        collection,
        kind,
        id: input.id ?? null,
        companyId: input.companyId ?? (input.values?.companyId as string | undefined) ?? null,
        values: input.values,
      })
      if (!answer.ok) return { ok: false, error: answer.error, issues: answer.issues }
      const applier = apply[collection]
      if (!applier) return { ok: false, error: `“${rule.noun}” cannot be written from this desk.` }
      const merged = { ...(input.values ?? {}), ...answer.values }
      const id = applier(merged, input.id ?? null, input.companyId ?? null)
      return { ok: true, id: id ?? input.id ?? undefined }
    },
    [apply, collection, rule.noun],
  )

  const create = useCallback(
    (values: Record<string, unknown>, companyId?: string | null) => commit("create", { values, companyId }),
    [commit],
  )
  const update = useCallback(
    (id: string, values: Record<string, unknown>, companyId?: string | null) => commit("update", { id, values, companyId }),
    [commit],
  )

  /**
   * Archive rather than delete. The row keeps its place in the book, the undo slot
   * holds the book as it was, and the toast offers to put it back.
   */
  const archive = useCallback(
    async (id: string, companyId?: string | null) => {
      if (!ARCHIVABLE.has(collection)) {
        return { ok: false, error: `${rule.noun} cannot be archived.` } as WriteOutcome
      }
      const before = captureUndoSnapshot()
      const answer = await requestWrite({ collection, kind: "archive", id, companyId: companyId ?? null })
      if (!answer.ok) return { ok: false, error: answer.error, issues: answer.issues } as WriteOutcome
      const archived = { archived: true, archivedAt: new Date().toISOString() }
      const applier = apply[collection]
      if (!applier) return { ok: false, error: `“${rule.noun}” cannot be archived from this desk.` } as WriteOutcome
      applier(archived, id, companyId ?? null)
      const label = `Archived ${rule.noun}`
      captureUndo(label, before)
      return { ok: true, id } as WriteOutcome
    },
    [apply, collection, rule.noun],
  )

  return { create, update, archive, rule, collection }
}

/** The book, as it stands, for an undo slot. */
function captureUndoSnapshot() {
  return snapshotData(usePortfolio.getState())
}

export const EDITABLE_COLLECTIONS = Object.keys(EDITABLE)
