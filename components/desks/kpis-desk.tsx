"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { Meter, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { OpsLink } from "@/components/warroom/kit"
import { kpiBoard } from "@/lib/kpi-board"
import { monthLabel, pct } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import { usePortfolio } from "@/lib/store"
import { useSavedViews } from "@/lib/views-hook"
import { live } from "@/lib/archive"

/**
 * KPI definitions.
 *
 * The Scorecard owns the readings: actual against target for every KPI. This desk
 * owns the *meaning* — what the KPI is, where its number comes from, who is
 * answerable, and how far off target it has to drift before it raises an alert.
 *
 * A definition is joined to its reading by company and name, so a KPI with no
 * definition still shows on the Scorecard and is listed here as undefined rather
 * than silently ignored.
 */
export function KpisDesk() {
  const book = useScopedBook()
  const updateKpiDef = usePortfolio((state) => state.updateKpiDef)
  const [threshold, setThreshold] = useState<Record<string, string>>({})
  const [sheet, setSheet] = useState<{ record: Record<string, unknown> | null } | null>(null)
  const views = useSavedViews("/kpis")

  const board = useMemo(() => kpiBoard({ ...book, kpis: live(book.kpis), kpiDefs: live(book.kpiDefs) }), [book])
  const alerting = board.filter((row) => row.alerts)
  const undefinedRows = board.filter((row) => !row.definition)

  return (
    <div>
      <PageHead
        kicker={`Close ${monthLabel(book.asOf)}`}
        title="KPI definitions"
        job="What each KPI means, where the number comes from, and when it should alert."
        lede="The Scorecard carries the readings. This carries the definitions, so a target has a reason rather than just a number."
        meta={
          <>
            <span>{board.length} KPIs</span>
            <span>·</span>
            <span>{board.length - undefinedRows.length} defined</span>
            <span>·</span>
            <span className={alerting.length ? "text-down" : ""}>{alerting.length} alerting</span>
          </>
        }
        actions={
          <span className="flex items-center gap-1.5">
            <EditButton collection="kpiDefs" label="Define a KPI" size="sm" variant="outline" onClick={() => setSheet({ record: null })} />
            <OpsLink href="/scorecard">Scorecard</OpsLink>
          </span>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="KPIs" value={String(board.length)} sub="on the scorecard" />
          <Stat label="Defined" value={String(board.length - undefinedRows.length)} sub="with a meaning and a source" />
          <Stat label="Undefined" value={<span className={undefinedRows.length ? "font-mono text-amber" : "font-mono"}>{undefinedRows.length}</span>} sub="no definition yet" />
          <Stat label="Alerting" value={<span className={alerting.length ? "font-mono text-down" : "font-mono"}>{alerting.length}</span>} sub="past its threshold" />
          <Stat label="With a threshold" value={String(board.filter((row) => row.alertAt !== null).length)} sub="will raise a signal" />
          <Stat label="Off target" value={String(board.filter((row) => row.offSide).length)} sub="on the wrong side" />
        </StatStrip>

        <Panel title="Definitions" sub="Edit the threshold as a percentage of target; blank disables the alert." bodyClassName="p-0">
          <TermTable
            rows={board}
            getKey={(row) => row.kpi.id}
            empty="No KPIs on the register yet."
            dense
            maxHeight={520}
            exportName="kpi-definitions"
            search={{ placeholder: "Filter by KPI or company", keys: (row) => `${row.kpi.name} ${row.definition?.source ?? ""}` }}
            views={views}
            filters={[
              { label: "Undefined", test: (row) => !row.definition },
              { label: "Alerting", test: (row) => row.alerts },
              { label: "Off target", test: (row) => row.offSide },
            ]}
            columns={[
              {
                key: "kpi",
                header: "KPI",
                render: (row) => (
                  <div className="min-w-0">
                    <div className="truncate">{row.kpi.name}</div>
                    <div className="truncate font-mono text-[9.5px] text-muted-foreground">
                      {book.companies.find((company) => company.id === row.kpi.companyId)?.name}
                    </div>
                  </div>
                ),
              },
              {
                key: "def",
                header: "Definition",
                render: (row) =>
                  row.definition ? (
                    <span className="block max-w-[24rem] text-muted-foreground">{row.definition.definition}</span>
                  ) : (
                    <Tag tone="warn">undefined</Tag>
                  ),
              },
              { key: "src", header: "Source", render: (row) => <span className="text-muted-foreground">{row.definition?.source ?? "—"}</span> },
              {
                key: "reading",
                header: "Actual / target",
                align: "right",
                sort: (row) => row.gap,
                render: (row) => (
                  <span className={row.offSide ? "font-mono text-down" : "font-mono text-up"}>
                    {row.kpi.actual} {row.kpi.unit} <span className="text-muted-foreground">/ {row.kpi.target}</span>
                  </span>
                ),
              },
              {
                key: "gap",
                header: "Gap",
                align: "right",
                render: (row) => (
                  <span className={row.offSide ? "font-mono text-down" : "font-mono text-up"}>
                    {row.offSide ? "−" : "+"}
                    {Math.abs(row.gap).toFixed(1)}
                  </span>
                ),
              },
              {
                key: "at",
                header: "Alert at",
                align: "right",
                render: (row) => {
                  if (!row.definition) return <span className="text-muted-foreground">—</span>
                  const value = threshold[row.definition.id] ?? (row.alertAt === null ? "" : String(Math.round(row.alertAt * 100)))
                  return (
                    <input
                      value={value}
                      onChange={(event) => setThreshold((current) => ({ ...current, [row.definition!.id]: event.target.value }))}
                      onBlur={() => {
                        const raw = threshold[row.definition!.id]
                        if (raw === undefined) return
                        const next = raw.trim() === "" ? null : Math.max(0, Number(raw) / 100)
                        updateKpiDef(row.definition!.id, { alertAt: next !== null && Number.isFinite(next) ? next : null })
                      }}
                      placeholder="off"
                      aria-label={`Alert threshold for ${row.kpi.name}`}
                      className="h-6 w-14 border border-border bg-background px-1 text-right font-mono text-[11px] outline-none focus:border-amber"
                    />
                  )
                },
              },
              {
                key: "signal",
                header: "Signal",
                render: (row) =>
                  row.alerts ? (
                    <Tag tone="down">alerting</Tag>
                  ) : row.offSide ? (
                    <span className="font-mono text-[9.5px] text-amber">off target</span>
                  ) : (
                    <span className="font-mono text-[9.5px] text-up">on target</span>
                  ),
              },
              {
                key: "owner",
                header: "Owner",
                render: (row) => <span className="text-muted-foreground">{book.people.find((person) => person.id === row.definition?.ownerId)?.name ?? "—"}</span>,
              },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <EditButton
                    collection="kpiDefs"
                    companyId={row.kpi.companyId}
                    label={row.definition ? "Edit" : "Define"}
                    onClick={() => setSheet({ record: row.definition ? { ...row.definition } : null })}
                  />
                ),
              },
            ]}
          />
        </Panel>

        {alerting.length ? (
          <Panel title={`Alerting · ${alerting.length}`} sub="Off target by more than the definition's own threshold." bodyClassName="p-0">
            <ul>
              {alerting.map((row) => (
                <li key={row.kpi.id} className="border-b border-border/60 px-2 py-1.5 text-xs last:border-b-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block truncate">{row.kpi.name}</span>
                      <span className="block truncate font-mono text-[9.5px] text-muted-foreground">
                        {book.companies.find((company) => company.id === row.kpi.companyId)?.name} · {row.kpi.actual} {row.kpi.unit} against {row.kpi.target}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-down">{pct(row.relative)} past target</span>
                  </div>
                  <div className="mt-1">
                    <Meter value={Math.min(100, row.relative * 100)} tone="down" height={3} />
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}

        {sheet ? (
          <RecordSheet
            open
            onOpenChange={() => setSheet(null)}
            collection="kpiDefs"
            record={sheet.record}
            companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
            singular="KPI definition"
            description="A definition says what the number means, where it comes from, and how far off target it has to drift before it alerts."
            order={["name", "definition", "source", "alertAt", "ownerId"]}
          />
        ) : null}

        <p className="font-mono text-[9.5px] text-muted-foreground">
          A KPI with no definition still reads on the{" "}
          <Link href="/scorecard" className="underline hover:text-amber">
            Scorecard
          </Link>
          ; it simply cannot alert, because nothing has said how far is too far.
        </p>
      </div>
    </div>
  )
}
