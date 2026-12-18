"use client"

import { useActionState, useId, useState, type ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "cn"
import { Tag } from "@/components/terminal/kit"
import type { ActionState } from "@/lib/books/actions"

/**
 * A form wired to a Books server action.
 *
 * The action receives `(state, formData)` and re-checks the wall on the server, so
 * this wrapper is only about showing the result. A success clears the form; a
 * failure keeps what was typed, because re-entering a journal because of one bad
 * account is a needless way to lose work.
 */
export type BooksAction = (state: ActionState, data: FormData) => Promise<ActionState>

const EMPTY: ActionState = { ok: true, message: "" }

export function ActionForm({
  action,
  children,
  submit,
  className,
  resetOnSuccess = true,
  compact,
}: {
  action: BooksAction
  children: ReactNode
  submit: string
  className?: string
  resetOnSuccess?: boolean
  compact?: boolean
}) {
  const [state, formAction, pending] = useActionState(async (previous: ActionState, data: FormData) => action(previous, data), EMPTY)
  return (
    <form action={formAction} className={cn("flex flex-col gap-2", className)} key={resetOnSuccess && state.ok && state.message ? state.message : undefined}>
      {children}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Working…" : submit}
        </Button>
        {state.message ? (
          <Tag tone={state.ok ? "up" : "down"} className={compact ? "" : "max-w-full"}>
            {state.message}
          </Tag>
        ) : null}
      </div>
    </form>
  )
}

/** A labelled input. The label is tied to the field so a screen reader announces it. */
export function FieldInput({
  name,
  label,
  type = "text",
  defaultValue,
  placeholder,
  required,
  step,
  min,
  hint,
  className,
}: {
  name: string
  label: string
  type?: string
  defaultValue?: string | number
  placeholder?: string
  required?: boolean
  step?: string
  min?: string
  hint?: string
  className?: string
}) {
  const id = useId()
  return (
    <div className={cn("min-w-0", className)}>
      <Label htmlFor={id} className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">
        {label}
      </Label>
      <Input id={id} name={name} type={type} defaultValue={defaultValue} placeholder={placeholder} required={required} step={step} min={min} className="mt-0.5 h-7 font-mono text-xs" />
      {hint ? <p className="mt-0.5 text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

/** A labelled native select, kept native so it submits without JavaScript state. */
export function FieldSelect({
  name,
  label,
  options,
  defaultValue,
  required,
  hint,
  className,
}: {
  name: string
  label: string
  options: { value: string; label: string }[]
  defaultValue?: string
  required?: boolean
  hint?: string
  className?: string
}) {
  const id = useId()
  return (
    <div className={cn("min-w-0", className)}>
      <Label htmlFor={id} className="text-[9.5px] tracking-[0.14em] text-muted-foreground uppercase">
        {label}
      </Label>
      <select
        id={id}
        name={name}
        defaultValue={defaultValue}
        required={required}
        className="mt-0.5 h-7 w-full border border-border bg-card px-1.5 font-mono text-xs text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint ? <p className="mt-0.5 text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

/** A collapsible panel, so the dense screens stay readable until a form is wanted. */
export function Disclose({ label, children, open: initial = false }: { label: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial)
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber"
      >
        {open ? "− " : "+ "}
        {label}
      </button>
      {open ? <div className="mt-2">{children}</div> : null}
    </div>
  )
}

/** A row of line inputs for a journal or an invoice. Add and remove without a round trip. */
export function LineRows({
  accounts,
  rows = 3,
  priceMode = "amount",
  labels,
  taxRates,
  items,
  classes,
}: {
  accounts: { value: string; label: string }[]
  rows?: number
  priceMode?: "amount" | "debit_credit"
  labels?: { description?: string; qty?: string; price?: string; account?: string }
  /** When supplied, each line gets a tax rate picker and submits `lineTaxRate`. */
  taxRates?: { value: string; label: string }[]
  /** When supplied, each line gets an item picker that submits `lineItem`. */
  items?: { value: string; label: string }[]
  /** When supplied, each line gets a class picker that submits `lineClass`. */
  classes?: { value: string; label: string }[]
}) {
  const [count, setCount] = useState(rows)
  const text = labels ?? {}
  const grid = priceMode === "amount" ? (taxRates || items || classes ? "grid-cols-[minmax(0,2fr)_64px_96px_minmax(0,1.2fr)_minmax(0,1fr)]" : "grid-cols-[minmax(0,2fr)_70px_100px_minmax(0,1.4fr)]") : "grid-cols-[minmax(0,1fr)_100px_100px]"
  return (
    <div className="flex flex-col gap-1">
      <div className={cn("grid gap-1 text-[9px] tracking-[0.12em] text-muted-foreground uppercase", grid)}>
        {priceMode === "amount" ? (
          <>
            <span>{text.description ?? "Description"}</span>
            <span>{text.qty ?? "Qty"}</span>
            <span>{text.price ?? "Price"}</span>
            <span>{text.account ?? "Account"}</span>
            {taxRates || items || classes ? <span>Tax / class</span> : null}
          </>
        ) : (
          <>
            <span>{text.account ?? "Account"}</span>
            <span>Debit</span>
            <span>Credit</span>
          </>
        )}
      </div>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={cn("grid gap-1", grid)}>
          {priceMode === "amount" ? (
            <>
              <Input name="lineDescription" className="h-7 font-mono text-xs" placeholder="What was delivered" />
              <Input name="lineQty" type="number" step="0.01" min="0" defaultValue="1" className="h-7 font-mono text-xs" />
              <Input name="linePrice" type="number" step="0.01" min="0" defaultValue="0.00" className="h-7 font-mono text-xs" />
              <select name="lineAccount" className="h-7 w-full border border-border bg-card px-1 font-mono text-[11px]">
                <option value="">Default</option>
                {accounts.map((account) => (
                  <option key={account.value} value={account.value}>
                    {account.label}
                  </option>
                ))}
              </select>
              {taxRates || items || classes ? (
                <div className="flex gap-1">
                  {taxRates ? (
                    <select name="lineTaxRate" className="h-7 w-full border border-border bg-card px-1 font-mono text-[10px]">
                      <option value="">No tax</option>
                      {taxRates.map((rate) => (
                        <option key={rate.value} value={rate.value}>
                          {rate.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {items ? (
                    <select name="lineItem" className="h-7 w-full border border-border bg-card px-1 font-mono text-[10px]">
                      <option value="">No item</option>
                      {items.map((item) => (
                        <option key={item.value} value={item.value}>
                          {item.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {classes ? (
                    <select name="lineClass" className="h-7 w-full border border-border bg-card px-1 font-mono text-[10px]">
                      <option value="">No class</option>
                      {classes.map((row) => (
                        <option key={row.value} value={row.value}>
                          {row.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            <>
              <select name="lineAccount" className="h-7 w-full border border-border bg-card px-1 font-mono text-[11px]">
                <option value="">Choose an account</option>
                {accounts.map((account) => (
                  <option key={account.value} value={account.value}>
                    {account.label}
                  </option>
                ))}
              </select>
              <Input name="lineDebit" type="number" step="0.01" min="0" placeholder="0.00" className="h-7 font-mono text-xs" />
              <Input name="lineCredit" type="number" step="0.01" min="0" placeholder="0.00" className="h-7 font-mono text-xs" />
            </>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" size="xs" variant="ghost" onClick={() => setCount((value) => value + 1)}>
          Add line
        </Button>
        {count > 2 ? (
          <Button type="button" size="xs" variant="ghost" onClick={() => setCount((value) => Math.max(2, value - 1))}>
            Remove line
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/**
 * The split rows for a bank line.
 *
 * A split is not a document line: it carries an account, an amount, and a memo,
 * and the parts have to add to the statement amount. It submits `splitAccount`,
 * `splitAmount`, and `splitMemo`, which is exactly what the server action reads.
 */
export function SplitRows({ accounts, rows = 2 }: { accounts: { value: string; label: string }[]; rows?: number }) {
  const [count, setCount] = useState(rows)
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[minmax(0,1.4fr)_110px_minmax(0,1.6fr)] gap-1 text-[9px] tracking-[0.12em] text-muted-foreground uppercase">
        <span>Account</span>
        <span>Part amount</span>
        <span>Memo</span>
      </div>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="grid grid-cols-[minmax(0,1.4fr)_110px_minmax(0,1.6fr)] gap-1">
          <select name="splitAccount" className="h-7 w-full border border-border bg-card px-1 font-mono text-[11px]">
            <option value="">Choose an account</option>
            {accounts.map((account) => (
              <option key={account.value} value={account.value}>
                {account.label}
              </option>
            ))}
          </select>
          <Input name="splitAmount" type="number" step="0.01" min="0" placeholder="0.00" className="h-7 font-mono text-xs" />
          <Input name="splitMemo" className="h-7 font-mono text-xs" placeholder="What this part was for" />
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" size="xs" variant="ghost" onClick={() => setCount((value) => value + 1)}>
          Add part
        </Button>
        {count > 2 ? (
          <Button type="button" size="xs" variant="ghost" onClick={() => setCount((value) => Math.max(2, value - 1))}>
            Remove part
          </Button>
        ) : null}
      </div>
    </div>
  )
}
