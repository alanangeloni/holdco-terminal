"use client"

import { useMemo, useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { ENTITY_TYPE_LABEL, METHOD_BAND, METHOD_LABEL, methodForPct, type NodeRollup } from "@/lib/hierarchy"
import type { HierarchyEntity, HierarchyEntityType, OwnershipEdge } from "@/lib/types"
import { parentChoices } from "@/lib/corporate/view"

/**
 * The structure editor, as the app's slide-out side-sheet.
 *
 * It is the same sheet shape every other editable record in the terminal opens in:
 * a title, the fields, inline validation under the field that failed, a save that
 * asks the server before it writes, and a footer in a fixed place.
 *
 * Two things it does that a generic record sheet cannot, and both are why it is
 * its own component:
 *
 *  - the consolidation method is shown, not chosen. It follows the ownership
 *    percentage, so a reader can see that 35% means the equity method before they
 *    save rather than after;
 *  - the parent list excludes the entity's own subtree. A cycle is refused on the
 *    server as well, but a form that offers a move the server will reject is a form
 *    that wastes the reader's time.
 */
export function StructureEditor({
  open,
  mode,
  entity,
  presetParentId,
  entities,
  edges,
  nodes,
  canEdit,
  busy,
  onOpenChange,
  onSubmit,
}: {
  open: boolean
  mode: "add" | "edit"
  entity?: HierarchyEntity
  /** The parent to preselect when adding under the selected holdco. */
  presetParentId?: string
  entities: HierarchyEntity[]
  edges: OwnershipEdge[]
  nodes: NodeRollup[]
  canEdit: boolean
  busy: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (body: Record<string, unknown>) => Promise<boolean>
}) {
  const editing = mode === "edit" && Boolean(entity)
  const edge = entity ? edges.find((row) => row.childId === entity.id) : undefined
  const node = entity ? nodes.find((row) => row.id === entity.id) : undefined

  const [name, setName] = useState(entity?.name ?? "")
  const [code, setCode] = useState(entity?.code ?? "")
  const [entityType, setEntityType] = useState<HierarchyEntityType>(entity?.entityType ?? "OPERATING_CO")
  const [jurisdiction, setJurisdiction] = useState(entity?.jurisdiction ?? "Delaware LLC")
  const [parentId, setParentId] = useState(
    edge?.parentId ?? presetParentId ?? entities.find((row) => row.entityType === "APEX_HOLDCO")?.id ?? "",
  )
  const [ownershipPct, setOwnershipPct] = useState(String(edge?.ownershipPct ?? 100))
  const [votingPct, setVotingPct] = useState(String(edge?.votingPct ?? 100))
  const [note, setNote] = useState(entity?.intercompanyNote ?? "")
  const [error, setError] = useState<string | null>(null)
  const [touched, setTouched] = useState(false)

  // A move is only offered where it is legal: never under the entity's own subtree.
  const parents = useMemo(() => {
    if (editing && entity) return parentChoices(entities, edges, entity.id)
    return entities.filter((row) => !row.archived && (row.entityType === "APEX_HOLDCO" || row.entityType === "SUB_HOLDCO"))
  }, [editing, entity, entities, edges])

  const ownership = Number(ownershipPct.replace(/[%,$ ]/g, ""))
  const voting = Number(votingPct.replace(/[%,$ ]/g, ""))
  const method = methodForPct(Number.isFinite(ownership) ? ownership : 0)

  const issues: { field: string; message: string }[] = []
  if (!name.trim()) issues.push({ field: "name", message: "An entity needs a name." })
  if (!editing) {
    if (!code.trim()) issues.push({ field: "code", message: "An entity needs a short ticker." })
    else if (!/^[A-Za-z0-9]{2,6}$/.test(code.trim())) issues.push({ field: "code", message: "A ticker is 2 to 6 letters or digits." })
  }
  if (!parentId) issues.push({ field: "parentId", message: "Choose the parent this entity sits under." })
  if (!Number.isFinite(ownership) || ownership < 0 || ownership > 100) issues.push({ field: "ownershipPct", message: "Ownership must sit between 0% and 100%." })
  if (!Number.isFinite(voting) || voting < 0 || voting > 100) issues.push({ field: "votingPct", message: "Voting must sit between 0% and 100%." })
  if (editing && entity?.entityType === "APEX_HOLDCO") issues.push({ field: "parentId", message: "The apex has no owner to edit." })
  const issueFor = (field: string) => (touched ? issues.find((issue) => issue.field === field)?.message : undefined)
  const blocked = issues.length > 0 || !canEdit

  const save = async () => {
    setTouched(true)
    setError(null)
    if (issues.length) return
    const body = editing
      ? {
          action: "edit",
          id: entity?.id,
          name: name.trim(),
          jurisdiction: jurisdiction.trim(),
          parentId,
          ownershipPct: ownership,
          votingPct: voting,
          intercompanyNote: note,
        }
      : {
          action: "add",
          name: name.trim(),
          code: code.trim().toUpperCase(),
          entityType,
          jurisdiction: jurisdiction.trim(),
          parentId,
          ownershipPct: ownership,
          votingPct: voting,
          intercompanyNote: note,
        }
    const ok = await onSubmit(body)
    if (!ok) setError("That change could not be saved. The server's reason is on the desk behind this sheet.")
  }

  const noun = editing ? "entity" : "entity"

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border px-4 py-3">
          <div className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">{editing ? "Edit" : "New"} · corporate structure</div>
          <SheetTitle className="text-base font-medium">{editing ? `Edit ${entity?.name ?? noun}` : "Add entity"}</SheetTitle>
          <SheetDescription className="text-xs">
            {editing
              ? "Changes the ownership record and the audit log. No company's own figures move."
              : "A new entity under an existing holdco. Its method follows its ownership percentage."}
          </SheetDescription>
        </SheetHeader>

        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(event) => {
            event.preventDefault()
            void save()
          }}
        >
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
            <div className="grid gap-3">
              <Field label="Name" required message={issueFor("name")}>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Northgate Consumer Holdings"
                  aria-invalid={Boolean(issueFor("name"))}
                  className={cn("h-8 font-mono text-xs", issueFor("name") ? "border-down" : "")}
                />
              </Field>

              {editing ? null : (
                <Field label="Ticker" required message={issueFor("code")} hint="2 to 6 letters or digits, unique on the record">
                  <Input
                    value={code}
                    onChange={(event) => setCode(event.target.value.toUpperCase())}
                    placeholder="CON"
                    maxLength={6}
                    aria-invalid={Boolean(issueFor("code"))}
                    className={cn("h-8 font-mono text-xs uppercase", issueFor("code") ? "border-down" : "")}
                  />
                </Field>
              )}

              {editing ? null : (
                <Field label="Entity type" required>
                  <Select
                    value={entityType}
                    onValueChange={(value) => setEntityType(value as HierarchyEntityType)}
                  >
                    <SelectTrigger className="w-full font-mono text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(["SUB_HOLDCO", "OPERATING_CO", "SPV"] as HierarchyEntityType[]).map((type) => (
                        <SelectItem key={type} value={type}>
                          {ENTITY_TYPE_LABEL[type]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}

              <Field label="Jurisdiction" hint="Delaware LLC, Delaware C-Corp, and so on">
                <Input
                  value={jurisdiction}
                  onChange={(event) => setJurisdiction(event.target.value)}
                  placeholder="Delaware LLC"
                  className="h-8 font-mono text-xs"
                />
              </Field>

              <Field label="Parent" required message={issueFor("parentId")} hint="Only a holdco may own another entity">
                <Select value={parentId} onValueChange={setParentId}>
                  <SelectTrigger className={cn("w-full font-mono text-xs", issueFor("parentId") ? "border-down" : "")}>
                    <SelectValue placeholder="Choose a parent" />
                  </SelectTrigger>
                  <SelectContent>
                    {parents.map((row) => (
                      <SelectItem key={row.id} value={row.id}>
                        {row.name} · {row.code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Ownership %" required message={issueFor("ownershipPct")}>
                  <Input
                    value={ownershipPct}
                    onChange={(event) => setOwnershipPct(event.target.value)}
                    inputMode="decimal"
                    aria-invalid={Boolean(issueFor("ownershipPct"))}
                    className={cn("h-8 font-mono text-xs", issueFor("ownershipPct") ? "border-down" : "")}
                  />
                </Field>
                <Field label="Voting %" required message={issueFor("votingPct")}>
                  <Input
                    value={votingPct}
                    onChange={(event) => setVotingPct(event.target.value)}
                    inputMode="decimal"
                    aria-invalid={Boolean(issueFor("votingPct"))}
                    className={cn("h-8 font-mono text-xs", issueFor("votingPct") ? "border-down" : "")}
                  />
                </Field>
              </div>

              <div className="border border-dashed border-border px-2 py-1.5">
                <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Consolidation method · from the percentage</div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className={cn("font-mono text-[12px]", method === "FULL" ? "text-foreground" : method === "EQUITY_METHOD" ? "text-amber" : "text-muted-foreground")}>
                    {METHOD_LABEL[method]}
                  </span>
                  <span className="text-right text-[10px] text-muted-foreground">{METHOD_BAND[method]}</span>
                </div>
                <p className="mt-1 text-[10px] text-muted-foreground">A method is never typed. It follows the ownership percentage, so the two cannot disagree.</p>
              </div>

              <Field label="Intercompany note">
                <Textarea
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Pays the group management fee. A minority sits with the founders."
                  className="min-h-16 font-mono text-xs"
                />
              </Field>

              {node ? (
                <div className="border border-dashed border-border px-2 py-1.5">
                  <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Where this entity sits now</div>
                  <div className="mt-1 grid gap-1 font-mono text-[10.5px]">
                    <Row label="Tier" value={String(node.tier)} />
                    <Row label="Effective from apex" value={node.effectiveKnown ? `${node.effectivePct.toFixed(2)}%` : "outside the wall"} />
                    <Row label="Consolidated net income" value={String(node.consolidated.netIncome)} />
                    <Row label="Minority interest" value={String(node.nci)} />
                  </div>
                </div>
              ) : null}

              {error ? (
                <p role="alert" className="border border-down/40 bg-down/10 px-2 py-1.5 font-mono text-[10.5px] text-down">
                  {error}
                </p>
              ) : null}

              {!canEdit ? (
                <p className="border border-amber/40 bg-amber/10 px-2 py-1.5 font-mono text-[10.5px] text-amber">
                  This account can read the ownership record but not change it.
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
            <span className="font-mono text-[9.5px] text-muted-foreground">
              {editing ? "A move that would create a cycle is refused by the server." : "The new entity starts with no intercompany flows."}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy || (touched && blocked) || !canEdit}>
                {busy ? "Saving" : editing ? "Save" : "Add entity"}
              </Button>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  )
}

function Field({
  label,
  children,
  required,
  message,
  hint,
}: {
  label: string
  children: React.ReactNode
  required?: boolean
  message?: string
  hint?: string
}) {
  return (
    <label className="grid gap-1">
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] tracking-[0.14em] text-amber uppercase">
          {label}
          {required ? <span className="ml-1 text-down">*</span> : null}
        </span>
        {hint ? <span className="font-mono text-[9px] text-muted-foreground">{hint}</span> : null}
      </span>
      {children}
      {message ? (
        <span role="alert" className="font-mono text-[10px] text-down">
          {message}
        </span>
      ) : null}
    </label>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}
