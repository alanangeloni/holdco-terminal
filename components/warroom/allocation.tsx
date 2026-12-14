"use client"

import Link from "next/link"
import { useState } from "react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { ConvictionMeter, DataRow, OpsLink, OpsPanel, SectionRule } from "@/components/warroom/kit"
import { allocationOptions, decisionFor, paybackSentence } from "@/lib/alloc"
import { RECOMMENDATION_LABEL } from "@/lib/capital"
import { compactMoney, money, pct, todayISO } from "@/lib/format"
import { usePortfolio } from "@/lib/store"
import type { Book } from "@/lib/types"

/**
 * The cockpit, cut down to the one decision it is asking: where does the next
 * dollar go. Every number is the ask, the company's closed month, or the holdco
 * hurdle — see `lib/alloc.ts`.
 */
export function AllocationDesk({
  book,
  currency,
  holdcoWide,
  options,
  title = "Allocation cockpit",
  sub,
  limit = 3,
}: {
  book: Book
  currency: string
  holdcoWide: boolean
  options: ReturnType<typeof allocationOptions>
  title?: string
  sub?: string
  /** How many options to lay side by side. The cockpit desk shows them all. */
  limit?: number
}) {
  const updateAsk = usePortfolio((state) => state.updateAsk)
  const [armed, setArmed] = useState<string | null>(null)
  const leader = options[0] ?? null

  const commit = (askId: string, action: "kill" | "park" | "double") => {
    const ask = book.asks.find((row) => row.id === askId)
    if (!ask) return
    const next = decisionFor(action)
    updateAsk(askId, { ...next, decidedAt: todayISO() })
    setArmed(null)
  }

  const decided = book.asks.filter((ask) => ask.status !== "open").slice(0, 5)

  return (
    <OpsPanel
      code="DEC"
      title={title}
      sub={sub ?? `${options.length} live options · ${money(book.capital.deployableCash, currency)} dry powder`}
      tone={leader && leader.conviction < 45 ? "critical" : "neutral"}
      action={<OpsLink href="/capital" tone="amber">Full desk</OpsLink>}
      power
    >
      {options.length === 0 ? (
        <p className="px-1 py-3 text-[11px] text-muted-foreground">No open ask. Log one on the capital desk and it appears here.</p>
      ) : (
        <div className="grid gap-1.5 md:grid-cols-2 xl:grid-cols-3">
          {options.slice(0, limit).map((option) => {
            const armedHere = armed === option.ask.id
            return (
              <div
                key={option.ask.id}
                className={cn(
                  "flex flex-col border border-border/70 bg-background/40 p-2",
                  option.clearsHurdle === false ? "border-l-2 border-l-down" : option.conviction >= 70 ? "border-amber/40" : "",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-medium">{option.ask.title}</div>
                    <div className="truncate font-mono text-[9px] tracking-[0.1em] text-muted-foreground uppercase">{option.company?.name ?? "Holdco"}</div>
                  </div>
                  <span className="shrink-0 border border-border px-1 font-mono text-[8.5px] tracking-[0.14em] text-amber uppercase">
                    {RECOMMENDATION_LABEL[option.ask.recommendation]}
                  </span>
                </div>

                <div className="mt-1.5 grid grid-cols-2 gap-1 font-mono text-[10px]">
                  <div>
                    <div className="text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">Ask</div>
                    <div className="tabular-nums">{option.ask.kind === "cash" ? money(option.ask.cashAmount ?? 0, currency) : "attention"}</div>
                  </div>
                  <div>
                    <div className="text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">Yield / $</div>
                    <div className="tabular-nums">{option.yieldOnDollar === null ? "—" : `${option.yieldOnDollar.toFixed(2)}x`}</div>
                  </div>
                  <div>
                    <div className="text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">Owner / mo</div>
                    <div className="tabular-nums">{option.monthlyOwnerEarnings === null ? "—" : compactMoney(option.monthlyOwnerEarnings, currency)}</div>
                  </div>
                  <div>
                    <div className="text-[8.5px] tracking-[0.12em] text-muted-foreground uppercase">Return</div>
                    <div className={option.clearsHurdle === false ? "text-down" : option.clearsHurdle ? "text-up" : "text-muted-foreground"}>
                      {option.returnOnCapital === null ? "—" : pct(option.returnOnCapital)}
                    </div>
                  </div>
                </div>

                <p className="mt-1 text-[10px] text-muted-foreground">{paybackSentence(option, (value) => money(value, currency))}</p>

                <div className="mt-1.5">
                  <ConvictionMeter value={option.conviction} />
                </div>

                <div className="mt-auto flex flex-wrap items-center gap-1 pt-1.5">
                  {armedHere ? (
                    <>
                      <Button size="xs" variant="destructive" onClick={() => commit(option.ask.id, "kill")}>
                        Confirm kill
                      </Button>
                      <Button size="xs" variant="outline" onClick={() => setArmed(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button size="xs" variant="ghost" className="text-down" onClick={() => setArmed(option.ask.id)}>
                        Kill
                      </Button>
                      <Button size="xs" variant="ghost" onClick={() => commit(option.ask.id, "park")}>
                        Park
                      </Button>
                      <Button size="xs" variant="ghost" className="text-up" onClick={() => commit(option.ask.id, "double")}>
                        Double down
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <div className="mt-2 grid gap-1.5 md:grid-cols-[1fr_1fr]">
        <div>
          <SectionRule right={<span className="font-mono text-[9px] text-muted-foreground">last {decided.length}</span>}>Decision log</SectionRule>
          {decided.length === 0 ? <p className="px-1 py-2 text-[11px] text-muted-foreground">Nothing decided yet.</p> : null}
          {decided.map((ask) => (
            <div key={ask.id} className="flex items-baseline justify-between gap-2 border-b border-border/50 py-1 last:border-b-0">
              <span className="min-w-0 truncate text-[10.5px]">{ask.title}</span>
              <span
                className={cn(
                  "shrink-0 font-mono text-[9px] tracking-[0.12em] uppercase",
                  ask.recommendation === "do" ? "text-up" : ask.recommendation === "dont" ? "text-down" : "text-amber",
                )}
              >
                {ask.status === "parked" ? "PARK" : RECOMMENDATION_LABEL[ask.recommendation]}
              </span>
            </div>
          ))}
        </div>
        <div>
          <SectionRule>Desk state</SectionRule>
          <DataRow label="Dry powder" value={money(book.capital.deployableCash, currency)} />
          <DataRow label="#1 priority" value={book.companies.find((company) => company.id === book.capital.priorityCompanyId)?.name ?? "None"} tone="warn" />
          <DataRow label="Call date" value={book.capital.callDate || "—"} />
          {holdcoWide ? <DataRow label="Full desk" value={<Link href="/capital" className="text-amber hover:underline">Open capital</Link>} /> : null}
        </div>
      </div>
    </OpsPanel>
  )
}
