"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Empty, Meter, Num, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { pct } from "@/lib/format"
import { kpiMiss } from "@/lib/alerts"
import {
  customerShares,
  periodRevenue,
  retainedRevenue,
  stageProbability,
  vendorShares,
  periodCost,
  largestShare,
  weightedPipeline,
} from "@/lib/additions"
import { usePortfolio } from "@/lib/store"
import { useScopedBook } from "@/lib/scope"

export function CustomerDesk() {
  const book = useScopedBook()
  const saveMemo = usePortfolio((state) => state.saveMemo)
  const memo = book.memos.find((item) => item.period === book.asOf)
  const [changed, setChanged] = useState(memo?.changed ?? "")
  const [doing, setDoing] = useState(memo?.doing ?? "")
  const [notDoing, setNotDoing] = useState(memo?.notDoing ?? "")
  const revenue = periodRevenue(book)
  const cost = periodCost(book)
  const customers = customerShares(book).slice(0, 8)
  const vendors = vendorShares(book).slice(0, 8)
  const retained = retainedRevenue(book)
  const inputs = book.kpis.filter((kpi) => (kpi.kind ?? "output") === "input")
  const outputs = book.kpis.filter((kpi) => (kpi.kind ?? "output") === "output")
  const decisions = book.pages.filter((page) => page.kind === "decision")

  return (
    <div>
      <PageHead
        kicker={`Close ${book.asOf}`}
        title="Customer Concentration & Retention"
        job="See who the revenue depends on, and write the memo for the close."
        lede="Concentration, retention, input metrics, and the note of what changed. The board pack still prints beside this."
        meta={
          <>
            <span>{customers.length} customers</span>
            <span>·</span>
            <span>{vendors.length} vendors</span>
            <span>·</span>
            <span>{decisions.length} decisions on the record</span>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Revenue" value={<Num value={revenue} />} sub="this close" />
          <Stat label="Cost" value={<Num value={cost} />} sub="cogs and opex" />
          <Stat label="Largest customer" value={pct(largestShare(customerShares(book), revenue).share)} sub={largestShare(customerShares(book), revenue).name} />
          <Stat label="Largest vendor" value={pct(largestShare(vendorShares(book), cost).share)} sub={largestShare(vendorShares(book), cost).name} />
          <Stat label="Retained" value={pct(retained.share)} sub={`${retained.customers} customers from last year`} />
          <Stat label="Weighted pipeline" value={<Num value={weightedPipeline(book)} />} sub={`${book.deals.filter((deal) => deal.stage !== "lost").length} open deals`} />
        </StatStrip>
        {/* The largest customer and vendor are in the strip above, and the full
            customer list is the table below. The two single-figure panels that used
            to sit here were a third copy of the same two numbers. */}
        <Panel title="Retained from last year's customers" sub="A customer counts as retained when they were buying a year before this close.">
          <Num value={retained.invoiced} />
          <div className="font-mono text-xs text-muted-foreground">
            {pct(retained.share)} of this close · {retained.customers} customers
          </div>
        </Panel>
        <Panel
          title="Customer concentration"
          sub="Invoiced value, not contracted value. This is the one full list; the vendors desk carries the payable side."
          bodyClassName="p-0"
          action={
            <Link href="/customers" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Customers
            </Link>
          }
        >
          <TermTable
            rows={customers}
            empty="No invoices."
            getKey={(row) => row.name}
            dense
            columns={[
              { key: "name", header: "Customer", render: (row) => row.name },
              { key: "amt", header: "Invoiced", align: "right", render: (row) => <Num value={row.amount} /> },
              { key: "share", header: "Share", align: "right", render: (row) => pct(revenue ? row.amount / revenue : 0) },
              {
                key: "bar",
                header: "",
                width: "8rem",
                render: (row) => <Meter value={revenue ? (row.amount / revenue) * 100 : 0} tone={revenue && row.amount / revenue > 0.25 ? "warn" : "info"} />,
              },
            ]}
          />
        </Panel>
        <Panel
          title="Inputs and outputs"
          sub="The Scorecard is the one home for a KPI's actual, target, direction and gap. This is a compact read of the same rows."
          action={
            <Link href="/scorecard" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Full table on the Scorecard
            </Link>
          }
        >
          <div className="grid gap-2 lg:grid-cols-2">
            <KpiGlance label="Inputs the team controls" rows={inputs} />
            <KpiGlance label="Outputs that follow" rows={outputs} />
          </div>
        </Panel>
        <Panel title="Close memo" sub="What changed, what we are doing about it, and what we are deliberately not doing.">
          <form
            className="grid gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              saveMemo(book.asOf, { changed, doing, notDoing })
            }}
          >
            <MemoField label="What changed" value={changed} onChange={setChanged} />
            <MemoField label="What we are doing" value={doing} onChange={setDoing} />
            <MemoField label="What we are not doing" value={notDoing} onChange={setNotDoing} />
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] text-muted-foreground">
                {memo?.signedBy ? `Signed by ${memo.signedBy}${memo.signedAt ? ` on ${memo.signedAt}` : ""}` : "Not signed"}
              </span>
              <Button size="sm" type="submit">Save memo</Button>
            </div>
          </form>
        </Panel>
        <Panel
          title="Pipeline, probability weighted"
          sub="The deal register itself lives on each company's Revenue tab. This is the rollup."
          action={
            <Link href="/holdings" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Companies
            </Link>
          }
        >
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-sm"><Num value={weightedPipeline(book)} /></span>
            <span className="font-mono text-[10px] text-muted-foreground">
              across {book.deals.filter((deal) => deal.stage !== "lost").length} open deals
            </span>
          </div>
          <div className="mt-2 grid gap-1 text-xs">
            {[...book.deals]
              .filter((deal) => deal.stage !== "lost")
              .sort((a, b) => b.amount - a.amount)
              .slice(0, 3)
              .map((deal) => (
                <div key={deal.id} className="flex justify-between gap-3 border-b border-border/70 py-1 last:border-b-0">
                  <span className="min-w-0 truncate">{deal.name}</span>
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {pct(deal.probability ?? stageProbability(deal.stage))} · <Num value={deal.amount * (deal.probability ?? stageProbability(deal.stage))} />
                  </span>
                </div>
              ))}
          </div>
        </Panel>
        <Panel
          title="Decisions"
          sub="A decision page keeps its reversibility and its review date. The Wiki owns the long form; this is the index."
          action={
            <Link href="/wiki" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Wiki
            </Link>
          }
        >
          {decisions.length === 0 ? (
            <Empty>No decisions yet.</Empty>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-2 text-xs">
                <span className="font-mono text-[15px] tabular-nums">{decisions.length}</span>
                <span className="text-muted-foreground">decisions on the record</span>
              </div>
              <ul className="mt-1 grid gap-1">
                {decisions.slice(0, 3).map((page) => (
                  <li key={page.id} className="flex items-baseline justify-between gap-2 text-xs">
                    <Link className="min-w-0 truncate hover:text-amber" href={`/companies/${page.companyId}?tab=wiki`}>
                      {page.title}
                    </Link>
                    <Tag tone={page.reversible === false ? "down" : page.reversible ? "up" : "neutral"}>
                      {page.reversible === undefined ? "open" : page.reversible ? "reversible" : "one way"}
                    </Tag>
                  </li>
                ))}
              </ul>
              {decisions.length > 3 ? (
                <p className="mt-1 font-mono text-[9.5px] text-muted-foreground">and {decisions.length - 3} more</p>
              ) : null}
              <p className="mt-1.5 border-t border-border pt-1.5 font-mono text-[9.5px] text-muted-foreground">
                A decision taken in a meeting is recorded on{" "}
                <Link href="/meetings" className="underline hover:text-amber">
                  Meetings &amp; decisions
                </Link>
                , with its owner and follow-through date.
              </p>
            </>
          )}
        </Panel>
      </div>
    </div>
  )
}

function MemoField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="grid gap-1">
      <span className="text-[10px] tracking-wider text-amber uppercase">{label}</span>
      <Textarea value={value} onChange={(event) => onChange(event.target.value)} className="min-h-16 font-mono text-xs" />
    </label>
  )
}

/**
 * A compact read of the KPI rows.
 *
 * The Scorecard is the one canonical home for a KPI: it prints every row with its
 * actual, target, direction and gap. The Customer Concentration & Retention desk needs the same
 * facts, so rather than re-rendering that table it shows the count, the rows that
 * are off target, and a link. Nothing is removed — the full table is one click
 * away and the off-target figures are still printed here.
 */
function KpiGlance({
  label,
  rows,
}: {
  label: string
  rows: { id: string; companyId: string; name: string; actual: number; target: number; unit: string; direction: "up" | "down" }[]
}) {
  const book = useScopedBook()
  const missed = rows.filter((kpi) => kpiMiss(kpi.direction, kpi.actual, kpi.target))
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 border-b border-border/70 px-2 py-1">
        <span className="text-[10px] tracking-[0.14em] text-amber uppercase">{label}</span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {rows.length - missed.length}/{rows.length} on target
        </span>
      </div>
      {rows.length === 0 ? <p className="px-2 py-2 text-xs text-muted-foreground">None tagged.</p> : null}
      {missed.length === 0 && rows.length > 0 ? (
        <p className="px-2 py-2 text-xs text-up">Every {label.toLowerCase().replace(" the team controls", "").replace(" that follow", "")} KPI is at or better than target.</p>
      ) : null}
      {missed.map((kpi) => (
        <div key={kpi.id} className="flex justify-between gap-3 border-b border-border/70 px-2 py-1 text-xs last:border-b-0">
          <span className="min-w-0 truncate">
            {book.companies.find((company) => company.id === kpi.companyId)?.name} · {kpi.name}
          </span>
          <span className="shrink-0 font-mono text-down">
            {kpi.actual} {kpi.unit} <span className="text-muted-foreground">vs {kpi.target}</span>
          </span>
        </div>
      ))}
    </div>
  )
}
