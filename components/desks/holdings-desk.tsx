"use client"

import Link from "next/link"
import { useState } from "react"
import { Spark, usePalette } from "@/components/charts/charts"
import { CompanyDialog, ConfirmDialog, HoldcoDialog } from "@/components/dialogs/editors"
import { Button } from "@/components/ui/button"
import { BarList, Empty, FilterChip, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { deriveAlerts } from "@/lib/alerts"
import { HEALTH_LABEL, HEALTH_ORDER, compareHealth } from "@/lib/capital"
import { money, pct, todayISO } from "@/lib/format"
import { derivePnl, runway, statementAt } from "@/lib/metrics"
import { usePortfolio } from "@/lib/store"
import { useScopedBook } from "@/lib/scope"
import type { Company, HealthTier, HoldingCompany } from "@/lib/types"
import { sparkline } from "@/lib/view"

function CompanyRow({ company, depth, compact }: { company: Company; depth: number; compact?: boolean }) {
  const book = useScopedBook()
  const statement = statementAt(book.statements, company.id, book.asOf)
  const pnl = statement ? derivePnl(statement) : null
  const months = runway(book.statements, company.id, book.asOf)
  const palette = usePalette()
  const alert = deriveAlerts(book, todayISO()).some((item) => item.companyId === company.id)
  const children = book.companies.filter((item) => item.parentCompanyId === company.id)
  return (
    <>
      <div
        className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 border-b border-border/70 px-2 py-1.5 text-xs transition-colors hover:bg-muted sm:grid-cols-[auto_minmax(0,1fr)_repeat(2,auto)_auto] lg:grid-cols-[auto_minmax(0,1fr)_repeat(4,auto)_auto]"
        style={{ paddingLeft: 8 + depth * 16 }}
      >
        {alert ? <span className="size-1.5 shrink-0 rounded-full bg-down" title="This company has an alert" /> : <span className="size-1.5 shrink-0" />}
        <Link href={`/companies/${company.id}`} className="min-w-0 truncate hover:text-amber">
          {company.name}
        </Link>
        <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">{company.ownershipPct}%</span>
        <span className="hidden font-mono text-[10px] text-muted-foreground md:inline">
          <Tag tone={company.health === "grow" ? "up" : company.health === "hold" ? "info" : company.health === "fix" ? "warn" : "down"}>
            {HEALTH_LABEL[company.health]}
          </Tag>
        </span>
        {company.marketplace ? (
          <span className="hidden font-mono text-[10px] text-steel lg:inline">
            {company.marketplace.liveListings}/{company.marketplace.listingGoal} lst
          </span>
        ) : (
          <span className="hidden lg:inline" />
        )}
        {!compact ? (
          <span className="hidden text-right font-mono text-[10px] text-steel xl:inline">{pnl ? pct(pnl.netMargin) : "—"}</span>
        ) : (
          <span className="hidden xl:inline" />
        )}
        <span className="hidden text-right font-mono text-[10px] text-muted-foreground lg:inline">{months === null ? "n/m" : `${months.toFixed(1)} mo`}</span>
        <Spark data={sparkline(book, company.id)} color={pnl && pnl.netIncome < 0 ? palette[4] : palette[1]} />
      </div>
      {children.map((child) => (
        <CompanyRow key={child.id} company={child} depth={depth + 1} compact={compact} />
      ))}
    </>
  )
}

export function HoldingsTree({ compact = false }: { compact?: boolean }) {
  const book = useScopedBook()
  if (!book.holdcos.length && !book.companies.length) {
    return <Empty>No holdings yet. Open a holding company or add a standalone.</Empty>
  }
  return (
    <div>
      {book.holdcos.map((holdco) => {
        const roots = book.companies.filter((company) => company.holdcoId === holdco.id && !company.parentCompanyId)
        return (
          <div key={holdco.id}>
            <Link
              href={`/holdings/${holdco.id}`}
              className="flex items-center justify-between border-b border-border bg-muted px-2 py-1.5 text-xs transition-colors hover:text-amber"
            >
              <span className="font-medium tracking-wide uppercase">{holdco.name}</span>
              <span className="font-mono text-[10px] text-muted-foreground">{roots.length} companies</span>
            </Link>
            {roots.length === 0 ? <Empty>No subsidiaries under {holdco.name}.</Empty> : null}
            {roots.map((company) => (
              <CompanyRow key={company.id} company={company} depth={0} compact={compact} />
            ))}
          </div>
        )
      })}
      <div className="border-b border-border bg-muted px-2 py-1.5 text-xs tracking-wide uppercase">Standalone</div>
      {book.companies.filter((company) => !company.holdcoId).length === 0 ? <Empty>No standalone companies.</Empty> : null}
      {book.companies
        .filter((company) => !company.holdcoId && !company.parentCompanyId)
        .map((company) => (
          <CompanyRow key={company.id} company={company} depth={0} compact={compact} />
        ))}
    </div>
  )
}

export function HoldingsDesk() {
  const book = useScopedBook()
  const removeHoldco = usePortfolio((state) => state.deleteHoldco)
  const removeCompany = usePortfolio((state) => state.deleteCompany)
  const [holdcoOpen, setHoldcoOpen] = useState(false)
  const [companyOpen, setCompanyOpen] = useState(false)
  const [preset, setPreset] = useState<Partial<Company> | null>(null)
  const [editHoldco, setEditHoldco] = useState<HoldingCompany | null>(null)
  const [confirm, setConfirm] = useState<{ title: string; body: string; run: () => void } | null>(null)
  const [health, setHealth] = useState<HealthTier | "all">("all")
  const matches = (company: Company) => health === "all" || company.health === health
  const listed = book.companies.filter(matches).sort((a, b) => compareHealth(a.health, b.health) || a.name.localeCompare(b.name))
  const revenue = listed.reduce((sum, company) => {
    const statement = statementAt(book.statements, company.id, book.asOf)
    return sum + (statement?.revenue ?? 0)
  }, 0)
  const net = listed.reduce((sum, company) => {
    const statement = statementAt(book.statements, company.id, book.asOf)
    return sum + (statement ? derivePnl(statement).netIncome : 0)
  }, 0)

  return (
    <div>
      <PageHead
        kicker="Structure"
        title="Holdings"
        job="See who owns whom."
        lede="Holding companies, the subsidiaries under them, and companies that stand alone."
        meta={
          <>
            <span>{book.companies.length} companies</span>
            <span>·</span>
            <span>{book.holdcos.length} holding companies</span>
            <span>·</span>
            <span>{book.companies.filter((company) => !company.holdcoId).length} standalone</span>
          </>
        }
        actions={
          <>
            <Button
              size="sm"
              onClick={() => {
                setEditHoldco(null)
                setHoldcoOpen(true)
              }}
            >
              New holding company
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setPreset({ holdcoId: null, ownershipPct: 100 })
                setCompanyOpen(true)
              }}
            >
              New standalone
            </Button>
          </>
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Companies" value={String(book.companies.length)} sub={`${book.companies.filter((company) => !company.holdcoId).length} standalone`} />
          <Stat label="Revenue" value={<span className="font-mono tabular-nums">{money(revenue)}</span>} sub="this close" />
          <Stat label="Net income" value={<span className="font-mono tabular-nums">{money(net)}</span>} sub={`${pct(revenue ? net / revenue : 0)} margin`} />
          <Stat label="Alerts" value={String(deriveAlerts(book, todayISO()).length)} sub="across the portfolio" />
          <Stat label="Needs fixing" value={String(book.companies.filter((company) => company.health === "fix" || company.health === "stop").length)} sub="fix or stop" />
          <Stat label="Book value" value={<span className="font-mono tabular-nums">{money(book.assets.reduce((sum, asset) => sum + asset.bookValue, 0))}</span>} sub="assets on the register" />
        </StatStrip>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            <FilterChip on={health === "all"} onClick={() => setHealth("all")} label="All" />
            {HEALTH_ORDER.map((tier) => (
              <FilterChip key={tier} on={health === tier} onClick={() => setHealth(tier)} label={HEALTH_LABEL[tier]} />
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {HEALTH_ORDER.map((tier) => (
              <Tag key={tier} tone={tier === "grow" ? "up" : tier === "hold" ? "info" : tier === "fix" ? "warn" : "down"}>
                {HEALTH_LABEL[tier]} {book.companies.filter((company) => company.health === tier).length}
              </Tag>
            ))}
          </div>
        </div>

        {book.holdcos.map((holdco) => (
          <section key={holdco.id} className="border border-border bg-card">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-2.5 py-1.5">
              <div className="min-w-0">
                <Link href={`/holdings/${holdco.id}`} className="text-sm hover:text-amber">
                  {holdco.name}
                </Link>
                <div className="text-[10px] text-muted-foreground">
                  {holdco.legalName} · {holdco.jurisdiction} · FYE {holdco.fiscalYearEnd}
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setPreset({ holdcoId: holdco.id, ownershipPct: 100, status: "operating" })
                    setCompanyOpen(true)
                  }}
                >
                  Add subsidiary
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setEditHoldco(holdco)
                    setHoldcoOpen(true)
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-down"
                  onClick={() =>
                    setConfirm({
                      title: `Remove ${holdco.name}?`,
                      body: "Subsidiaries stay on the register as standalone companies.",
                      run: () => removeHoldco(holdco.id),
                    })
                  }
                >
                  Del
                </Button>
              </div>
            </header>
            {book.companies.filter((company) => company.holdcoId === holdco.id && !company.parentCompanyId && matches(company)).length === 0 ? (
              <Empty>{health === "all" ? "No subsidiaries yet." : "No companies in this tier."}</Empty>
            ) : null}
            {book.companies
              .filter((company) => company.holdcoId === holdco.id && !company.parentCompanyId && matches(company))
              .map((company) => (
                <CompanyRow key={company.id} company={company} depth={0} />
              ))}
          </section>
        ))}
        {book.holdcos.length === 0 ? (
          <section className="border border-border bg-card p-4 text-sm text-muted-foreground">No holding company yet. Open one, then add the companies it owns.</section>
        ) : null}
        <section className="border border-border bg-card">
          <header className="border-b border-border px-2.5 py-1.5 text-[11px] tracking-[0.16em] text-amber uppercase">Standalone</header>
          {book.companies.filter((company) => !company.holdcoId && !company.parentCompanyId && matches(company)).length === 0 ? (
            <Empty>{health === "all" ? "No standalone companies." : "No companies in this tier."}</Empty>
          ) : null}
          {book.companies
            .filter((company) => !company.holdcoId && !company.parentCompanyId && matches(company))
            .map((company) => (
              <CompanyRow key={company.id} company={company} depth={0} />
            ))}
        </section>
        <div className="grid gap-2 lg:grid-cols-2">
          <Panel title="Revenue by company" sub="From the closed month, at 100% of each subsidiary.">
            <BarList
              rows={book.companies
                .map((company) => ({
                  label: company.name,
                  value: statementAt(book.statements, company.id, book.asOf)?.revenue ?? 0,
                  note: HEALTH_LABEL[company.health],
                }))
                .sort((left, right) => right.value - left.value)}
              empty="No revenue on the close yet."
            />
          </Panel>
          <Panel title="Ownership" sub="A company can sit under another company, not only under the holdco." bodyClassName="p-0">
            <TermTable
              rows={book.companies}
              getKey={(row) => row.id}
              empty="No companies."
              dense
              columns={[
                { key: "name", header: "Company", render: (row) => <Link className="hover:text-amber" href={`/companies/${row.id}`}>{row.name}</Link> },
                { key: "own", header: "Owned", align: "right", render: (row) => `${row.ownershipPct}%` },
                {
                  key: "parent",
                  header: "Parent",
                  render: (row) => book.companies.find((company) => company.id === row.parentCompanyId)?.name ?? book.holdcos.find((holdco) => holdco.id === row.holdcoId)?.name ?? "Standalone",
                },
              ]}
            />
          </Panel>
        </div>
        <Panel title="All companies" sub="Every company in the portfolio, filtered by the health tier above." bodyClassName="p-0">
          <TermTable
            rows={listed}
            getKey={(row) => row.id}
            empty="No company in this filter."
            dense
            exportName="holdings-all-companies"
            columns={[
              {
                key: "name",
                header: "Company",
                sort: (row) => row.name,
                render: (row) => (
                  <Link className="hover:text-amber" href={`/companies/${row.id}`}>
                    {row.name}
                  </Link>
                ),
              },
              {
                key: "health",
                header: "Health",
                sort: (row) => row.health,
                render: (row) => <span className="font-mono text-[10px]">{HEALTH_LABEL[row.health]}</span>,
              },
              {
                key: "holdco",
                header: "Holdco",
                sort: (row) => book.holdcos.find((holdco) => holdco.id === row.holdcoId)?.name ?? "",
                render: (row) => <span className="text-muted-foreground">{book.holdcos.find((holdco) => holdco.id === row.holdcoId)?.name ?? "Standalone"}</span>,
              },
              {
                key: "model",
                header: "Model",
                sort: (row) => row.businessModel,
                render: (row) => <span className="font-mono text-[10px]">{row.businessModel}</span>,
              },
              { key: "own", header: "Own", align: "right", sort: (row) => row.ownershipPct, render: (row) => `${row.ownershipPct}%` },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                collapse: false,
                render: (row) => (
                  <span className="flex items-center justify-end gap-1">
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setPreset(row)
                        setCompanyOpen(true)
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="text-down"
                      onClick={() =>
                        setConfirm({
                          title: `Remove ${row.name}?`,
                          body: "Statements, invoices, people homed here, and the rest of its records go with it.",
                          run: () => removeCompany(row.id),
                        })
                      }
                    >
                      Del
                    </Button>
                  </span>
                ),
              },
            ]}
          />
        </Panel>
      </div>
      <HoldcoDialog open={holdcoOpen} onOpenChange={setHoldcoOpen} initial={editHoldco} />
      {companyOpen ? <CompanyDialog open onOpenChange={setCompanyOpen} initial={preset} /> : null}
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ""}
        body={confirm?.body ?? ""}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        onConfirm={() => confirm?.run()}
      />
    </div>
  )
}
