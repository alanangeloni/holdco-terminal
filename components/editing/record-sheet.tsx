"use client"

import { useMemo, useState, type ReactNode } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { ARCHIVABLE, ruleFor, type FieldRule } from "@/lib/ops/edit"
import { useEditForm } from "@/lib/ops/edit-client"
import { useRecordWrite } from "./use-record-write"
import { useCanWrite } from "@/lib/ops/edit-client"

/**
 * The one form.
 *
 * Every editable record in the app opens in this sheet: a title, the fields its
 * collection declares, inline validation under the field that failed, a save that
 * asks the server before it writes, and a footer that is always in the same place.
 * Nothing here knows what a work item or a scenario is — the column, the fields and
 * the validation all come from `lib/ops/edit`, which is the same table the server
 * checks the write against.
 *
 * A computed figure never appears as an input. Where a record has one, the sheet
 * prints it with a link to the desk that owns its inputs instead.
 */

export interface RecordSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The collection, as named in `lib/ops/edit`. */
  collection: string
  /** The record being edited, or `null` for a new one. */
  record?: Record<string, unknown> | null
  /** The company a new record belongs to. */
  companyId?: string | null
  /** What to call one of these in the sheet header. */
  singular?: string
  /** Options for a field whose value is an id. */
  options?: Record<string, { value: string; label: string }[]>
  /** Extra copy under the title, e.g. where a number comes from. */
  description?: ReactNode
  /** Fields to leave out, e.g. a company the desk has already fixed. */
  omit?: string[]
  /** Fields to show first, in this order. */
  order?: string[]
  /**
   * Companies the record may belong to. When the sheet is not already fixed to one,
   * the company becomes the first field, because a company-scoped row without a
   * company cannot be saved.
   */
  companies?: { value: string; label: string }[]
  onSaved?: (id: string | undefined) => void
  onArchived?: () => void
}

/** Text the record's own name should default to, so a new row is never `Untitled`. */
function placeholderFor(field: FieldRule) {
  if (field.type === "enum") return "Choose"
  if (field.type === "date") return "YYYY-MM-DD"
  if (field.type === "period") return "YYYY-MM"
  if (field.type === "number" || field.type === "integer") return "0"
  if (field.type === "list") return "One per line"
  return field.required ? `The ${field.label.toLowerCase()}` : "Optional"
}

export function RecordSheet({ collection, record, companyId, ...rest }: RecordSheetProps) {
  // The form is keyed on the record it is editing, so opening a second row never
  // shows the first row's values and never carries a validation message across.
  return (
    <RecordSheetBody
      key={`${collection}:${String(record?.id ?? "new")}:${companyId ?? ""}`}
      collection={collection}
      record={record}
      companyId={companyId}
      {...rest}
    />
  )
}

function RecordSheetBody({
  open,
  onOpenChange,
  collection,
  record,
  companyId,
  singular,
  options = {},
  description,
  omit = [],
  order = [],
  companies,
  onSaved,
  onArchived,
}: RecordSheetProps) {
  const rule = ruleFor(collection)
  const { create, update, archive } = useRecordWrite(collection)
  const access = useCanWrite(collection, companyId ?? null)
  const initial = useMemo(() => ({ ...(record ?? {}), ...(companyId ? { companyId } : {}) }), [record, companyId])
  const { fields: allFields, values, set, issueFor, busy, error, submit, setError } = useEditForm(rule, initial)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [pickedCompany, setPickedCompany] = useState<string>(companyId ?? "")
  const needsCompany = rule.company && !companyId && (companies?.length ?? 0) > 0
  const targetCompany = companyId ?? (pickedCompany || companies?.[0]?.value || null)

  const fields = useMemo(() => {
    const kept = allFields.filter((field) => !omit.includes(field.key) && !(field.key === "companyId"))
    if (!order.length) return kept
    const rank = (key: string) => {
      const index = order.indexOf(key)
      return index < 0 ? order.length : index
    }
    return [...kept].sort((a, b) => rank(a.key) - rank(b.key))
  }, [allFields, omit, order])

  const editing = Boolean(record?.id)
  const noun = singular ?? rule.noun.replace(/^(a|an) /, "")
  const computed = (rule.computed ?? []).filter((key) => record && record[key] !== undefined)

  /**
   * Save is two steps on purpose: ask the server first, and only then write.
   *
   * `submit` runs the same validation the server runs and returns the cleaned
   * values the server approved. `create`/`update` then hand those values to the
   * store action, which is what writes the row — so the audit line, the activity
   * note and the undo slot all fire exactly as they do for a seeded write.
   */
  const save = async () => {
    setSaveError(null)
    if (needsCompany && !targetCompany) {
      setSaveError("Choose the company this record belongs to.")
      return
    }
    const answer = editing
      ? await submit({ collection, kind: "update", id: String(record?.id), companyId: targetCompany })
      : await submit({ collection, kind: "create", companyId: targetCompany })
    if (!answer.ok) return
    // The company is a property of the row, not a field of the form, so it is added
    // to the values the applier receives rather than asked for twice.
    const values = targetCompany ? { ...answer.values, companyId: targetCompany } : answer.values
    const outcome = editing ? await update(String(record?.id), values, targetCompany) : await create(values, targetCompany)
    if (!outcome.ok) {
      setSaveError(outcome.error ?? `That ${noun} could not be saved.`)
      return
    }
    onSaved?.(editing ? String(record?.id) : outcome.id)
    onOpenChange(false)
  }

  const remove = async () => {
    if (!record?.id) return
    setError(null)
    setSaveError(null)
    const outcome = await archive(String(record.id), targetCompany)
    if (!outcome.ok) {
      setSaveError(outcome.error ?? "That record could not be archived.")
      return
    }
    onArchived?.()
    onOpenChange(false)
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
        <SheetHeader className="border-b border-border px-4 py-3">
          <div className="font-mono text-[9px] tracking-[0.18em] text-amber uppercase">
            {editing ? "Edit" : "New"} · {collection}
          </div>
          <SheetTitle className="text-base font-medium">
            {editing ? `Edit ${noun}` : `Add ${noun}`}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {description ?? (editing ? "Changes are written to the ledger and recorded in the audit log." : `A new ${noun} on the register. It can be archived later, never deleted.`)}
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
              {needsCompany ? (
                <label className="grid gap-1">
                  <span className="text-[10px] tracking-[0.14em] text-amber uppercase">
                    Company<span className="ml-1 text-down">*</span>
                  </span>
                  <Select value={targetCompany ?? ""} onValueChange={setPickedCompany}>
                    <SelectTrigger className="w-full font-mono text-xs">
                      <SelectValue placeholder="Choose a company" />
                    </SelectTrigger>
                    <SelectContent>
                      {(companies ?? []).map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </label>
              ) : null}
              {fields.map((field) => {
                const message = issueFor(field.key)
                const list = options[field.key]
                return (
                  <label key={field.key} className="grid gap-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-[10px] tracking-[0.14em] text-amber uppercase">
                        {field.label}
                        {field.required ? <span className="ml-1 text-down">*</span> : null}
                      </span>
                      {field.type === "number" || field.type === "integer" ? (
                        <span className="font-mono text-[9px] text-muted-foreground">
                          {field.min !== undefined ? `min ${field.min}` : ""}
                          {field.min !== undefined && field.max !== undefined ? " · " : ""}
                          {field.max !== undefined ? `max ${field.max}` : ""}
                        </span>
                      ) : null}
                    </span>
                    {field.type === "enum" && !list ? (
                      <Select value={values[field.key] ?? ""} onValueChange={(value) => set(field.key, value)}>
                        <SelectTrigger className={cn("w-full font-mono text-xs", message ? "border-down" : "")} aria-invalid={Boolean(message)}>
                          <SelectValue placeholder={placeholderFor(field)} />
                        </SelectTrigger>
                        <SelectContent>
                          {(field.values ?? []).map((value) => (
                            <SelectItem key={value} value={value}>
                              {value}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : field.type === "enum" && list ? (
                      <Select value={values[field.key] ?? ""} onValueChange={(value) => set(field.key, value)}>
                        <SelectTrigger className={cn("w-full font-mono text-xs", message ? "border-down" : "")} aria-invalid={Boolean(message)}>
                          <SelectValue placeholder={placeholderFor(field)} />
                        </SelectTrigger>
                        <SelectContent>
                          {list.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : list ? (
                      <Select value={values[field.key] ?? ""} onValueChange={(value) => set(field.key, value)}>
                        <SelectTrigger className={cn("w-full font-mono text-xs", message ? "border-down" : "")} aria-invalid={Boolean(message)}>
                          <SelectValue placeholder={placeholderFor(field)} />
                        </SelectTrigger>
                        <SelectContent>
                          {list.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : field.type === "list" || field.key === "notes" || field.key === "body" || field.key === "mitigation" || field.key === "definition" ? (
                      <Textarea
                        value={values[field.key] ?? ""}
                        onChange={(event) => set(field.key, event.target.value)}
                        placeholder={placeholderFor(field)}
                        aria-invalid={Boolean(message)}
                        className={cn("min-h-20 font-mono text-xs", message ? "border-down" : "")}
                      />
                    ) : (
                      <Input
                        value={values[field.key] ?? ""}
                        type={field.type === "date" ? "date" : field.type === "number" || field.type === "integer" ? "number" : field.type === "period" ? "month" : "text"}
                        step={field.type === "number" ? "any" : undefined}
                        onChange={(event) => set(field.key, event.target.value)}
                        placeholder={placeholderFor(field)}
                        aria-invalid={Boolean(message)}
                        aria-describedby={message ? `${field.key}-error` : undefined}
                        className={cn("h-8 font-mono text-xs", message ? "border-down" : "")}
                      />
                    )}
                    {message ? (
                      <span id={`${field.key}-error`} role="alert" className="font-mono text-[10px] text-down">
                        {message}
                      </span>
                    ) : null}
                  </label>
                )
              })}

              {computed.length ? (
                <div className="mt-1 border border-dashed border-border px-2 py-1.5">
                  <div className="font-mono text-[9px] tracking-[0.14em] text-muted-foreground uppercase">Computed · read only</div>
                  <div className="mt-1 grid gap-1">
                    {computed.map((key) => (
                      <div key={key} className="flex items-baseline justify-between gap-2 font-mono text-[10.5px]">
                        <span className="text-muted-foreground">{key}</span>
                        <span className="tabular-nums">{String(record?.[key] ?? "—")}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    A computed figure is never editable. Change the inputs on the desk that owns them.
                  </p>
                </div>
              ) : null}

              {error || saveError ? (
                <p role="alert" className="border border-down/40 bg-down/10 px-2 py-1.5 font-mono text-[10.5px] text-down">
                  {error ?? saveError}
                </p>
              ) : null}

              {!access.loading && !access.allowed ? (
                <p className="border border-amber/40 bg-amber/10 px-2 py-1.5 font-mono text-[10.5px] text-amber">
                  This account can read this record but not change it.
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
            <div>
              {editing && ARCHIVABLE.has(collection) ? (
                <Button type="button" size="sm" variant="ghost" className="text-down" onClick={() => void remove()} disabled={busy}>
                  Archive
                </Button>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy || (!access.loading && !access.allowed)}>
                {busy ? "Saving" : editing ? "Save" : `Add ${noun}`}
              </Button>
            </div>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  )
}

/**
 * The button that opens a sheet.
 *
 * Kept separate so a desk writes one line per editable thing and the permission
 * check is impossible to forget. The button always holds its place — a toolbar that
 * loses a control for one reader is worse than one that disables it — but a reader
 * who may not write the collection gets a disabled control that says why, and the
 * server refuses the write anyway if one is forced.
 */
export function EditButton({
  collection,
  companyId,
  onClick,
  label = "Edit",
  size = "xs",
  variant = "ghost",
  className,
}: {
  collection: string
  companyId?: string | null
  onClick: (event: React.MouseEvent) => void
  label?: string
  size?: "xs" | "sm" | "default"
  variant?: "ghost" | "outline" | "default"
  className?: string
}) {
  const access = useCanWrite(collection, companyId ?? null)
  const blocked = !access.loading && !access.allowed
  return (
    <Button
      type="button"
      size={size}
      variant={variant}
      className={className}
      disabled={blocked}
      aria-disabled={blocked}
      title={blocked ? "This account can read this record but not change it." : undefined}
      onClick={(event) => {
        event.stopPropagation()
        onClick(event)
      }}
    >
      {label}
    </Button>
  )
}
