"use client"

import Link from "next/link"
import { useMemo, useState } from "react"
import { cn } from "cn"
import { TermHBar, usePalette } from "@/components/charts/charts"
import { Meter, Num, Panel, Tag, TermTable } from "@/components/terminal/kit"
import { compactMoney, money, pct } from "@/lib/format"
import type { Grade, OperatorRow, OperatorScore } from "@/lib/capital/types"
import { GradeBadge, gradeColor } from "./kit"

/**
 * The standardised SaaS operating scorecard.
 *
 * One league table over every operating company, ranked on the readings a serial
 * acquirer actually compares: ARR, growth, net revenue retention, gross margin, the
 * Rule of 40, CAC payback, churn, revenue per employee, free cash flow conversion and
 * an overall operator grade.
 *
 * A row expands to show the factors behind its grade, so a reader can disagree with a
 * specific weight rather than with a black box. The row also links to the company's
 * own desk, because the scorecard is a reading of that page and not a replacement for
 * it.
 */

type Scored = OperatorRow & OperatorScore

export function Scorecard({
  operators,
  currency = "USD",
}: {
  operators: Scored[]
  currency?: string
}) {
  const palette = usePalette()
  const [openId, setOpenId] = useState<string | null>(null)
  const [sortKey, setSortKey] = useState<"score" | "arr" | "growth" | "nrr">("score")

  const rows = useMemo(() => {
    const sorted = [...operators]
    sorted.sort((left, right) => {
      if (sortKey === "arr") return right.arr - left.arr
      if (sortKey === "growth") return right.yoyGrowth - left.yoyGrowth
      if (sortKey === "nrr") return right.nrr - left.nrr
      return right.score - left.score
    })
    return sorted
  }, [operators, sortKey])

  const gradeCounts = useMemo(() => {
    const counts: Record<Grade, number> = { S: 0, A: 0, B: 0, C: 0 }
    for (const row of operators) counts[row.grade] += 1
    return counts
  }, [operators])

  const arrChart = useMemo(
    () => rows.map((row, index) => ({ name: row.code, value: row.arr, color: gradeColor(row.grade) ?? palette[index % palette.length] })),
    [palette, rows],
  )

  return (
    <Panel
      title="Standardised SaaS operating scorecard"
      sub="One league table, one set of readings. Click a row to see the factors behind its grade, or open the company."
      action={
        <div className="flex flex-wrap gap-1">
          {(["score", "arr", "growth", "nrr"] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSortKey(key)}
              aria-pressed={sortKey === key}
              className={cn(
                "border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] uppercase",
                sortKey === key ? "border-amber bg-amber/15 text-amber" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {key === "nrr" ? "NRR" : key}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {(["S", "A", "B", "C"] as Grade[]).map((grade) => (
            <span key={grade} className="inline-flex items-center gap-1.5">
              <GradeBadge grade={grade} size="sm" />
              <span className="font-mono text-[10px] text-muted-foreground">{gradeCounts[grade]}</span>
            </span>
          ))}
          <span className="ml-auto font-mono text-[9.5px] text-muted-foreground">
            {operators.length} operators · {compactMoney(operators.reduce((sum, row) => sum + row.arr, 0), currency)} ARR
          </span>
        </div>

        <div className="border border-border">
          <TermTable
            rows={rows}
            empty="No operating company runs on a software model yet."
            getKey={(row) => row.id}
            dense
            exportName="operator-scorecard"
            onRow={(row) => setOpenId(openId === row.id ? null : row.id)}
            columns={[
              {
                key: "op",
                header: "Operator",
                render: (row) => (
                  <div className="flex items-center gap-1.5">
                    <span className="w-8 font-mono text-[10px] text-amber">{row.code}</span>
                    <span className="truncate">{row.name}</span>
                    {row.source === "incubation" ? <Tag tone="warn">studio</Tag> : null}
                    {!row.subscriptionModel ? <Tag tone="neutral">contract</Tag> : null}
                  </div>
                ),
                sort: (row) => row.name,
              },
              { key: "arr", header: "ARR", align: "right", render: (row) => <span className="font-mono tabular-nums">{compactMoney(row.arr, currency)}</span>, sort: (row) => row.arr },
              {
                key: "growth",
                header: "YoY",
                align: "right",
                render: (row) => (
                  <span className={cn("font-mono tabular-nums", row.yoyGrowth > 0 ? "text-up" : row.yoyGrowth < 0 ? "text-down" : "text-muted-foreground")}>
                    {pct(row.yoyGrowth, 1)}
                  </span>
                ),
                sort: (row) => row.yoyGrowth,
              },
              {
                key: "nrr",
                header: "NRR",
                align: "right",
                render: (row) => (
                  <span className={cn("font-mono tabular-nums", row.nrr >= 1 ? "text-up" : "text-down")}>{pct(row.nrr, 1)}</span>
                ),
                sort: (row) => row.nrr,
              },
              {
                key: "gm",
                header: "Gross margin",
                align: "right",
                render: (row) => <span className="font-mono tabular-nums">{pct(row.grossMargin, 1)}</span>,
                sort: (row) => row.grossMargin,
              },
              {
                key: "r40",
                header: "Rule of 40",
                align: "right",
                render: (row) => (
                  <span className={cn("font-mono tabular-nums", row.ruleOf40 >= 0.4 ? "text-up" : row.ruleOf40 < 0.1 ? "text-down" : "")}>
                    {pct(row.ruleOf40, 1)}
                  </span>
                ),
                sort: (row) => row.ruleOf40,
              },
              {
                key: "cac",
                header: "CAC payback",
                align: "right",
                render: (row) => <span className="font-mono tabular-nums">{row.cacPaybackMonths.toFixed(1)} mo</span>,
                sort: (row) => row.cacPaybackMonths,
              },
              {
                key: "churn",
                header: "Monthly churn",
                align: "right",
                render: (row) => (
                  <span className={cn("font-mono tabular-nums", row.monthlyChurn <= 0.015 ? "text-up" : row.monthlyChurn > 0.03 ? "text-down" : "")}>
                    {pct(row.monthlyChurn, 2)}
                  </span>
                ),
                sort: (row) => row.monthlyChurn,
              },
              {
                key: "rpe",
                header: "Rev / employee",
                align: "right",
                render: (row) => <span className="font-mono tabular-nums">{row.revenuePerEmployee === null ? "—" : compactMoney(row.revenuePerEmployee, currency)}</span>,
                sort: (row) => row.revenuePerEmployee ?? 0,
              },
              {
                key: "fcf",
                header: "FCF conversion",
                align: "right",
                render: (row) => <span className="font-mono tabular-nums">{pct(row.fcfConversion, 1)}</span>,
                sort: (row) => row.fcfConversion,
              },
              {
                key: "grade",
                header: "Grade",
                align: "right",
                render: (row) => <GradeBadge grade={row.grade} score={row.score} />,
                sort: (row) => row.score,
              },
            ]}
          />
        </div>

        {openId ? <Expanded row={rows.find((row) => row.id === openId)} /> : null}

        <div className="grid gap-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="border border-border p-2">
            <div className="mb-1 font-mono text-[10px] tracking-[0.16em] text-amber uppercase">ARR by operator, coloured by grade</div>
            <TermHBar data={arrChart} perPointColors moneyAxis height="h-44" currency={currency} />
          </div>
          <div className="border border-border p-2">
            <div className="mb-1 font-mono text-[10px] tracking-[0.16em] text-amber uppercase">Owner earnings on capital employed</div>
            <div className="grid gap-1.5">
              {rows.map((row) => {
                const roic = row.capitalEmployed > 0 ? row.ownerEarnings / row.capitalEmployed : null
                return (
                  <div key={row.id} className="grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2">
                    <span className="font-mono text-[10px] text-muted-foreground">{row.code}</span>
                    <Meter value={roic === null ? 0 : Math.min(100, Math.max(0, roic * 200))} tone={roic !== null && roic >= 0.2 ? "up" : "warn"} title={`${row.name} ROIC`} />
                    <span className="w-16 text-right font-mono text-[10px] tabular-nums">{roic === null ? "—" : pct(roic, 1)}</span>
                  </div>
                )
              })}
            </div>
            <p className="mt-1 font-mono text-[9px] text-muted-foreground">The bar fills at 50% ROIC. Owner earnings annualised over equity plus debt.</p>
          </div>
        </div>
      </div>
    </Panel>
  )
}

function Expanded({ row }: { row: Scored | undefined }) {
  if (!row) return null
  return (
    <div className="border border-amber/40 bg-amber/[0.04] p-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <GradeBadge grade={row.grade} score={row.score} size="lg" />
          <div>
            <div className="text-sm">{row.name}</div>
            <div className="font-mono text-[10px] text-muted-foreground">
              {money(row.arr)} ARR · {money(row.ownerEarnings)} owner earnings · {money(row.capitalEmployed)} capital employed
            </div>
          </div>
        </div>
        {row.companyId ? (
          <Link
            href={`/companies/${row.companyId}`}
            className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber"
          >
            Open company
          </Link>
        ) : null}
      </div>
      <div className="mt-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
        {row.factors.map((factor) => (
          <div key={factor.label} className="border border-border bg-card px-2 py-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[10px] text-muted-foreground">{factor.label}</span>
              <span className="font-mono text-[10px] tabular-nums">
                {factor.points.toFixed(0)}/{factor.max}
              </span>
            </div>
            <Meter value={(factor.points / factor.max) * 100} tone={factor.points / factor.max >= 0.6 ? "up" : "warn"} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono text-[9.5px] text-muted-foreground">
        <span>Rule of 40 at {pct(row.ruleOf40, 1)}</span>
        <span>FCF margin {pct(row.fcfMargin, 1)}</span>
        <span>Headcount {row.headcount}</span>
        <span>
          Revenue per employee <Num value={row.revenuePerEmployee} kind="compact" />
        </span>
      </div>
      {!row.subscriptionModel ? (
        <p className="mt-1 font-mono text-[9px] text-muted-foreground">
          A contract business: retention and CAC payback are the recorded estimate for this model, not a subscription reading. The earnings, ARR and
          capital beside them come from the closed month.
        </p>
      ) : null}
    </div>
  )
}
