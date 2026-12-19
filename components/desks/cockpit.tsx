"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useMemo, useState, type ReactNode } from "react"
import Link from "next/link"
import { CompanyDialog, MarketplaceDialog } from "@/components/dialogs/editors"
import { BiAskButton } from "@/components/bi/ask-button"
import { CompanyOverviewPage } from "@/components/desks/company-overview"
import { AssetsDesk, AudienceDesk, PeopleDesk, WikiDesk, WorkDesk } from "@/components/desks/firm-desks"
import { PayablesDesk, ReceivablesDesk, RevenueDesk, StatementsDesk, TreasuryDesk } from "@/components/desks/finance-desks"
import { CorporateDesk, ScorecardDesk } from "@/components/desks/record-desks"
import { Lattice } from "@/components/desks/shared"
import { Spark } from "@/components/charts/charts"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Empty, Num, PageHead, Panel, Stat, StatStrip } from "@/components/terminal/kit"
import { deriveAlerts } from "@/lib/alerts"
import { HEALTH_LABEL, claimRate, featuredFill, listingDensity } from "@/lib/capital"
import { companyOverview } from "@/lib/company-overview"
import { compactMoney, pct, todayISO } from "@/lib/format"
import { derivePnl, statementAt } from "@/lib/metrics"

import { alertHref, useIsHoldcoWide, useScopedBook } from "@/lib/scope"
import type { MarketplaceProfile } from "@/lib/types"
import { snapshotFor, sparkline } from "@/lib/view"

const TABS = [
  ["overview", "Overview"],
  ["statements", "Statements"],
  ["revenue", "Revenue"],
  ["receivables", "Receivables"],
  ["payables", "Payables"],
  ["treasury", "Treasury"],
  ["audience", "Audience"],
  ["people", "People"],
  ["assets", "Assets"],
  ["work", "Work"],
  ["wiki", "Wiki"],
  ["corporate", "Corporate"],
  ["scorecard", "Scorecard"],
] as const

/**
 * One company.
 *
 * The overview is the page: a hub that answers "how is this company doing, and
 * where do I go next" without repeating a desk. Every other tab is the desk that
 * owns its subject, unchanged, so a deep link into `?tab=statements` still lands
 * exactly where it always did.
 */
export function Cockpit({ id }: { id: string }) {
  const book = useScopedBook()
  const router = useRouter()
  const params = useSearchParams()
  const tab = TABS.some((item) => item[0] === params.get("tab")) ? (params.get("tab") as (typeof TABS)[number][0]) : "overview"
  const company = book.companies.find((item) => item.id === id)
  const [edit, setEdit] = useState(false)
  const [marketOpen, setMarketOpen] = useState(false)
  const holdcoWide = useIsHoldcoWide()
  const overview = useMemo(() => (company ? companyOverview(book, company, todayISO()) : null), [book, company])
  if (!company) {
    return <div className="p-6 text-sm text-muted-foreground">That company is not in the portfolio.</div>
  }
  const snap = snapshotFor(book, [company], "full")
  const alerts = deriveAlerts(book, todayISO()).filter((alert) => alert.companyId === company.id)
  const doing = book.work.filter((item) => item.companyId === company.id && item.status === "doing")
  const holdco = book.holdcos.find((item) => item.id === company.holdcoId)
  const statement = statementAt(book.statements, company.id, book.asOf)
  const pnl = statement ? derivePnl(statement) : null
  const go = (value: string) => router.replace(`/companies/${company.id}${value === "overview" ? "" : `?tab=${value}`}`)

  return (
    <div>
      <Tabs value={tab} onValueChange={go}>
        <div className="px-2 pt-2 lg:px-3">
          <div className="overflow-x-auto border-b border-border">
            <TabsList className="h-auto w-max bg-transparent p-0">
              {TABS.map(([value, label]) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="rounded-none border-b-2 border-transparent px-2.5 py-1.5 font-mono text-[10px] tracking-wider uppercase data-[state=active]:border-amber data-[state=active]:bg-transparent data-[state=active]:text-amber"
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        </div>

        <TabsContent value="overview" className="mt-2 p-2 lg:p-3">
          {overview ? <CompanyOverviewPage overview={overview} /> : null}
        </TabsContent>

        {tab !== "overview" ? (
          <div>
            <PageHead
              kicker={`${company.status} · ${HEALTH_LABEL[company.health]} · ${company.businessModel} · ${company.ownershipPct}% owned${holdco ? ` · ${holdco.name}` : " · standalone"}`}
              title={company.name}
              job={company.productLead || "This company's own revenue, EBITDA, cash, customers, team, and work."}
              lede={company.description}
              meta={
                <>
                  <span>{company.legalName}</span>
                  <span>·</span>
                  <span>{company.hq}</span>
                  <span>·</span>
                  <span>{company.website}</span>
                  <span>·</span>
                  <span>{company.entityType}</span>
                  <span>·</span>
                  <span>founded {company.founded}</span>
                </>
              }
              actions={
                <>
                  <Link
                    href={holdco ? `/holdings/${holdco.id}` : "/holdings"}
                    className="border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber"
                  >
                    {holdco ? "Holdco rollup" : "Holdings"}
                  </Link>
                  <BiAskButton question={`How is ${company.name} doing this close?`} />
                  <Button size="sm" variant="outline" onClick={() => setEdit(true)}>
                    Edit company
                  </Button>
                </>
              }
            />
            <div className="grid gap-2 p-2 lg:p-3">
              <StatStrip>
                <Stat label="Revenue" value={<span className="font-mono tabular-nums">{compactMoney(snap.revenue)}</span>} sub={snap.momRevenue === null ? "no prior month" : `${pct(snap.momRevenue)} vs prior`} />
                <Stat label="Gross margin" value={<span className="font-mono tabular-nums">{pct(snap.grossMargin)}</span>} sub={<span className="font-mono">{compactMoney(snap.grossProfit)} gross profit</span>} />
                <Stat label="Net income" value={<span className="font-mono tabular-nums">{compactMoney(snap.netIncome)}</span>} sub={`${pct(snap.netMargin)} net margin`} />
                <Stat label="Cash" value={<span className="font-mono tabular-nums">{compactMoney(snap.cash)}</span>} sub={snap.runway === null ? "no burn" : `${snap.runway.toFixed(1)} mo runway`} />
                <Stat label="Alerts" value={<span className={alerts.length ? "font-mono text-down" : "font-mono"}>{alerts.length}</span>} sub={`${doing.length} in progress`} />
                <Stat label="Headcount" value={String(snap.headcount)} sub={`${book.people.filter((person) => person.homeCompanyId === company.id).length} homed here`} />
              </StatStrip>
              {company.moatNote ? <p className="text-xs text-muted-foreground">{company.moatNote}</p> : null}
              <Lattice snap={snap} />
              <CompanyTabsContent
                tab={tab}
                company={company}
                alerts={alerts}
                holdcoWide={holdcoWide}
                doing={doing}
                pnl={pnl}
                spark={sparkline(book, company.id)}
                onMarket={() => setMarketOpen(true)}
                onGo={(href) => router.push(href)}
              />
            </div>
          </div>
        ) : null}
      </Tabs>
      {edit ? <CompanyDialog open onOpenChange={setEdit} initial={company} /> : null}
      <MarketplaceDialog open={marketOpen} onOpenChange={setMarketOpen} companyId={company.id} />
    </div>
  )
}

/**
 * The desk behind each non-overview tab.
 *
 * Split out so the overview branch above stays legible: this is the same set of
 * embeds the cockpit always carried, one per tab.
 */
function CompanyTabsContent({
  tab,
  company,
  alerts,
  holdcoWide,
  doing,
  pnl,
  spark,
  onMarket,
  onGo,
}: {
  tab: string
  company: { id: string; name: string; businessModel: string; marketplace: MarketplaceProfile | null; officers: { name: string; title: string }[] }
  alerts: ReturnType<typeof deriveAlerts>
  holdcoWide: boolean
  doing: { id: string; title: string; assigneeId: string | null }[]
  pnl: ReturnType<typeof derivePnl> | null
  spark: number[]
  onMarket: () => void
  onGo: (href: string) => void
}) {
  const book = useScopedBook()
  switch (tab) {
    case "statements":
      return <StatementsDesk companyId={company.id} embedded />
    case "revenue":
      return <RevenueDesk companyId={company.id} embedded />
    case "receivables":
      return <ReceivablesDesk companyId={company.id} embedded />
    case "payables":
      return <PayablesDesk companyId={company.id} embedded />
    case "treasury":
      return <TreasuryDesk companyId={company.id} embedded />
    case "audience":
      return <AudienceDesk companyId={company.id} embedded />
    case "people":
      return <PeopleDesk companyId={company.id} embedded />
    case "assets":
      return <AssetsDesk companyId={company.id} embedded />
    case "work":
      return <WorkDesk companyId={company.id} embedded />
    case "wiki":
      return <WikiDesk companyId={company.id} embedded />
    case "corporate":
      return <CorporateDesk companyId={company.id} embedded />
    case "scorecard":
      return <ScorecardDesk companyId={company.id} embedded />
    default:
      return (
        <div className="grid gap-2 lg:grid-cols-2">
          <MarketplacePanel profile={company.marketplace} onEdit={onMarket} />
          <Panel title="Revenue, twelve months" sub="The sparkline runs through the as-of month; it is not redrawn by the span toggle.">
            <div className="flex items-center justify-between gap-3">
              <Spark data={spark} />
              <span className="text-xs text-muted-foreground">Sparkline through the as-of month.</span>
            </div>
            {pnl ? (
              <div className="mt-2 grid grid-cols-3 gap-2 border-t border-border pt-2 text-xs">
                <div>
                  <div className="text-[9.5px] tracking-wider text-muted-foreground uppercase">Revenue</div>
                  <Num value={pnl.revenue} />
                </div>
                <div>
                  <div className="text-[9.5px] tracking-wider text-muted-foreground uppercase">Operating</div>
                  <Num value={pnl.operatingIncome} signed />
                </div>
                <div>
                  <div className="text-[9.5px] tracking-wider text-muted-foreground uppercase">Net</div>
                  <Num value={pnl.netIncome} signed />
                </div>
              </div>
            ) : null}
          </Panel>
          <Panel
            title={`Alerts · ${alerts.length}`}
            className={alerts.some((alert) => alert.severity === "high") ? "border-down/40" : ""}
            action={
              <Link href="/alerts" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                All alerts
              </Link>
            }
          >
            {alerts.length === 0 ? (
              <Empty>No alerts on this company.</Empty>
            ) : (
              alerts.slice(0, 5).map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  className="block w-full border-b border-border/70 py-1 text-left text-xs last:border-0 hover:bg-muted"
                  onClick={() => onGo(alertHref(alert.href, alert.companyId, holdcoWide))}
                >
                  <span className={alert.severity === "high" ? "text-down" : "text-amber"}>{alert.title}</span>
                  <div className="text-muted-foreground">{alert.detail}</div>
                </button>
              ))
            )}
          </Panel>
          <Panel
            title="Workload by Person & Agent"
            action={
              <Link href="/operations/who" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                Board
              </Link>
            }
          >
            {doing.length === 0 ? (
              <Empty>Nothing in progress.</Empty>
            ) : (
              doing.map((item) => (
                <div key={item.id} className="border-b border-border/70 py-1 text-xs last:border-0">
                  {item.title}
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {book.people.find((person) => person.id === item.assigneeId)?.name ?? "Unassigned"} · {book.people.find((person) => person.id === item.assigneeId)?.kind ?? ""}
                  </div>
                </div>
              ))
            )}
          </Panel>
          <Panel title="Officers">
            {company.officers.length === 0 ? (
              <Empty>No officers listed.</Empty>
            ) : (
              company.officers.map((officer) => (
                <div key={officer.name} className="flex justify-between gap-2 border-b border-border/70 py-1 text-xs last:border-0">
                  <span>{officer.name}</span>
                  <span className="text-muted-foreground">{officer.title}</span>
                </div>
              ))
            )}
          </Panel>
        </div>
      )
  }
}

function MarketplacePanel({ profile, onEdit }: { profile: MarketplaceProfile | null; onEdit: () => void }) {
  if (!profile) {
    return (
      <Panel className="lg:col-span-2" title="Marketplace" action={<Button size="xs" variant="outline" onClick={onEdit}>Add listing numbers</Button>}>
        <Empty>No listing counts yet. Statement revenue is not inventory.</Empty>
      </Panel>
    )
  }
  const density = listingDensity(profile)
  const claims = claimRate(profile)
  const featured = featuredFill(profile)
  return (
    <Panel
      className="lg:col-span-2"
      title="Marketplace"
      sub="Inventory is counted separately from revenue: a live listing is not a sale."
      action={
        <Button size="xs" variant="outline" onClick={onEdit}>
          Edit listings
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
        <MetricCell label="Live" value={String(profile.liveListings)} sub={`goal ${profile.listingGoal}`} />
        <MetricCell label="Density" value={density === null ? "—" : pct(density)} sub={`${profile.liveListings} / ${profile.listingGoal}`} />
        <MetricCell label="Paid" value={String(profile.paidListings)} sub={<Num value={profile.paidListingCash} />} />
        <MetricCell label="Featured" value={`${profile.featuredFilled}/${profile.featuredSlots}`} sub={featured === null ? "—" : pct(featured)} />
        <MetricCell
          label="Claims"
          value={claims === null ? "—" : pct(claims)}
          sub={profile.claimsEligible === null || profile.claimsOwned === null ? "No claims" : `${profile.claimsOwned} / ${profile.claimsEligible}`}
        />
      </div>
    </Panel>
  )
}

function MetricCell({ label, value, sub }: { label: string; value: string; sub?: ReactNode }) {
  return (
    <div className="bg-card px-2.5 py-2">
      <div className="text-[9.5px] tracking-[0.14em] text-amber uppercase">{label}</div>
      <div className="mt-0.5 font-mono text-sm tabular-nums">{value}</div>
      {sub ? <div className="font-mono text-[10px] text-muted-foreground">{sub}</div> : null}
    </div>
  )
}
