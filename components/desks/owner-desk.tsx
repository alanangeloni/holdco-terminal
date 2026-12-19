"use client"

import { useState } from "react"
import Link from "next/link"
import { TermHBar, usePalette } from "@/components/charts/charts"
import { formatValue } from "@/lib/chart-model"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Empty, Num, PageHead, Panel, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { pct } from "@/lib/format"
import {
  capitalEmployed,
  cashTie,
  covenantBreach,
  eliminatedPosition,
  hurdleRate,
  internalLoans,
  largestShare,
  lookThroughEarnings,
  maturityWall,
  ownerEarnings,
  periodCost,
  periodRevenue,
  returnOnCapital,
  stressClose,
  unitCost,
  customerShares,
  vendorShares,
} from "@/lib/additions"
import { consolidatedStatement, derivePnl, descendants, statementAt } from "@/lib/metrics"
import { usePortfolio } from "@/lib/store"
import { useScopedBook } from "@/lib/scope"

export function OwnerDesk() {
  const book = useScopedBook()
  const palette = usePalette()
  const updateHoldco = usePortfolio((state) => state.updateHoldco)
  const toggleCheck = usePortfolio((state) => state.toggleCheck)
  const signClose = usePortfolio((state) => state.signClose)
  const holdco = book.holdcos[0]
  const [hurdle, setHurdle] = useState(String((hurdleRate(holdco) * 100).toFixed(1)))
  const [signer, setSigner] = useState(book.memos.find((memo) => memo.period === book.asOf)?.signedBy ?? "")
  const owned = holdco ? descendants(book.companies, holdco.id) : book.companies
  const ids = new Set(owned.map((company) => company.id))
  const consolidated = consolidatedStatement(book.statements, owned, book.asOf, "full")
  const eliminated = consolidated ? eliminatedPosition(consolidated, book.loans, ids) : null
  const loans = internalLoans(book.loans, ids)
  const rate = hurdleRate(holdco)
  const stress = stressClose({ ...book, companies: owned })
  const revenue = periodRevenue(book, undefined)
  const cost = periodCost(book)
  const topCustomer = largestShare(customerShares(book), revenue)
  const topVendor = largestShare(vendorShares(book), cost)
  const checks = book.checks.filter((check) => check.period === book.asOf)
  const wall = maturityWall(book.debt)
  const rows = book.companies.flatMap((company) => {
    const statement = statementAt(book.statements, company.id, book.asOf)
    if (!statement) return []
    const roc = returnOnCapital(statement)
    return [{ company, statement, roc, earnings: ownerEarnings(statement), capital: capitalEmployed(statement), net: derivePnl(statement).netIncome }]
  })

  return (
    <div>
      <PageHead
        kicker="Owner earnings"
        title="Owner Earnings & Look-Through Returns"
        job="Read owner earnings against the capital employed, at the holdco's own share."
        lede="Owner earnings sit beside net income. Eliminated loans, the cash tie, the maturity wall, and two stresses sit on this page. The other desks stay as they are."
        meta={
          <>
            <span>{rows.length} companies</span>
            <span>·</span>
            <span>hurdle {pct(rate)}</span>
            <span>·</span>
            <span>{checks.length} close checks</span>
          </>
        }
        actions={
          holdco ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                const next = Number(hurdle) / 100
                if (Number.isFinite(next)) updateHoldco(holdco.id, { hurdleRate: next })
              }}
            >
              <label className="font-mono text-[10px] tracking-wider text-amber uppercase">Hurdle %</label>
              <Input value={hurdle} onChange={(event) => setHurdle(event.target.value)} className="h-8 w-20 font-mono text-xs" />
              <Button size="sm" type="submit">Save hurdle</Button>
            </form>
          ) : null
        }
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <StatStrip>
          <Stat label="Look-through" value={<Num value={lookThroughEarnings(book.statements, owned, book.asOf)} />} sub="owner earnings, ownership weighted" />
          <Stat label="Hurdle" value={<span className="font-mono tabular-nums">{pct(rate)}</span>} sub="the bar for new capital" />
          <Stat label="Loans eliminated" value={<Num value={eliminated?.balance ?? 0} />} sub="inside the holdco" />
          <Stat label="Capital employed" value={<Num value={rows.reduce((sum, row) => sum + row.capital, 0)} />} sub="equity plus debt" />
          <Stat label="Above hurdle" value={String(rows.filter((row) => row.roc !== null && row.roc >= rate).length)} sub={`of ${rows.length} companies`} />
          <Stat label="Checks done" value={`${checks.filter((check) => check.done).length}/${checks.length}`} sub="this close" />
        </StatStrip>
        <Panel title="Look-through owner earnings" sub="Every owned company, weighted by effective ownership.">
          <div className="flex flex-wrap gap-6 text-sm">
            <div>
              <div className="text-[10px] tracking-wider text-amber uppercase">Owned companies</div>
              <Num value={lookThroughEarnings(book.statements, owned, book.asOf)} />
            </div>
            <div>
              <div className="text-[10px] tracking-wider text-amber uppercase">Hurdle</div>
              <span className="font-mono">{pct(rate)}</span>
            </div>
            <div>
              <div className="text-[10px] tracking-wider text-amber uppercase">Loans eliminated</div>
              <Num value={eliminated?.balance ?? 0} />
            </div>
          </div>
        </Panel>
        <Panel title="Earnings and return" sub="Owner earnings beside net income, with the return against the hurdle." bodyClassName="p-0">
          <TermTable
            rows={rows}
            empty="No closed month."
            getKey={(row) => row.company.id}
            columns={[
              { key: "co", header: "Company", render: (row) => <Link className="hover:text-amber" href={`/companies/${row.company.id}`}>{row.company.name}</Link> },
              { key: "ni", header: "Net income", align: "right", render: (row) => <Num value={row.net} signed /> },
              { key: "oe", header: "Owner earnings", align: "right", render: (row) => <Num value={row.earnings} signed /> },
              { key: "cap", header: "Capital", align: "right", render: (row) => <Num value={row.capital} /> },
              { key: "roc", header: "Return", align: "right", render: (row) => <span className={row.roc !== null && row.roc < rate ? "text-down" : "text-up"}><Num value={row.roc} kind="pct" /></span> },
              { key: "hurdle", header: "Vs hurdle", align: "right", render: (row) => row.roc === null ? <span className="text-muted-foreground">—</span> : <Tag tone={row.roc >= rate ? "up" : "down"}>{row.roc >= rate ? "above" : "below"}</Tag> },
              { key: "moat", header: "Why customers stay", render: (row) => <span className="text-muted-foreground">{row.company.moatNote || "—"}</span> },
            ]}
          />
        </Panel>
        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Eliminated intercompany" sub="Consolidation is uneliminated; this is the same close with the internal loans taken out.">
            {consolidated && eliminated ? (
              <div className="grid gap-2 text-xs">
                <div className="flex justify-between"><span>Uneliminated cash</span><Num value={consolidated.cash} /></div>
                <div className="flex justify-between"><span>Cash after elimination</span><Num value={eliminated.cash} /></div>
                <div className="flex justify-between"><span>Uneliminated debt</span><Num value={consolidated.shortDebt + consolidated.longDebt} /></div>
                <div className="flex justify-between"><span>Debt after elimination</span><Num value={eliminated.debt} /></div>
                {loans.map((loan) => (
                  <div key={loan.id} className="text-muted-foreground">
                    {book.companies.find((company) => company.id === loan.lenderCompanyId)?.name} to {book.companies.find((company) => company.id === loan.borrowerCompanyId)?.name}: <Num value={loan.balance} />
                  </div>
                ))}
              </div>
            ) : <Empty>No consolidated month.</Empty>}
          </Panel>
          <Panel
            title="Concentration"
            sub="A reference. Customer Concentration & Retention is where concentration is read in full."
            action={
              <Link href="/demand" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
                Customer Concentration
              </Link>
            }
          >
            <div className="grid gap-1 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Largest customer</span>
                <span className="font-mono tabular-nums">{pct(topCustomer.share)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Largest vendor</span>
                <span className="font-mono tabular-nums">{pct(topVendor.share)}</span>
              </div>
            </div>
            <p className="mt-1.5 border-t border-border pt-1.5 text-[10.5px] text-muted-foreground">
              The names, the ranked list and the share bars live on Customer&rsquo;s math.
            </p>
          </Panel>
          <Panel title="Maturity wall" sub="Outstanding balance grouped by the year it matures.">
            {wall.length === 0 ? (
              <Empty>No debt.</Empty>
            ) : (
              <TermHBar
                data={wall}
                color={palette[4]}
                frame={{
                  title: "Maturity wall",
                  value: formatValue(wall.reduce((sum, row) => sum + row.value, 0), "money"),
                  exportName: "owner-maturity-wall",
                  height: "h-48",
                }}
                height="h-48"
              />
            )}
          </Panel>
          <Panel title="Two stresses" sub="Both stresses start from the same closed month.">
            {stress ? (
              <div className="grid gap-1 text-xs">
                <div className="flex justify-between"><span>Net income</span><Num value={stress.base.netIncome} signed /></div>
                <div className="flex justify-between"><span>Revenue down 20%</span><Num value={stress.revenueDown.netIncome} signed /></div>
                <div className="flex justify-between"><span>Rates up 200 bps</span><Num value={stress.ratesUp.netIncome} signed /></div>
                <div className="text-muted-foreground">Extra monthly interest <Num value={stress.extraInterest} />.</div>
              </div>
            ) : <Empty>No close to stress.</Empty>}
          </Panel>
        </div>
        <Panel title="Cash tie" sub="Bank balance against the statement, and the same month rolled forward from cash flow." bodyClassName="p-0">
          <TermTable
            rows={book.companies.flatMap((company) => {
              const tie = cashTie(book, company.id)
              return tie ? [{ company, tie }] : []
            })}
            empty="No cash to tie."
            getKey={(row) => row.company.id}
            columns={[
              { key: "co", header: "Company", render: (row) => row.company.name },
              { key: "bank", header: "Banks", align: "right", render: (row) => <Num value={row.tie.banks} /> },
              { key: "stmt", header: "Statement", align: "right", render: (row) => <Num value={row.tie.statement} /> },
              { key: "roll", header: "Rolled", align: "right", render: (row) => <Num value={row.tie.rolled} /> },
              { key: "gap", header: "Bank gap", align: "right", render: (row) => <span className={row.tie.bankGap ? "text-down" : ""}><Num value={row.tie.bankGap} signed /></span> },
            ]}
          />
        </Panel>
        <Panel title="Covenants" sub="A floor on the actual. Red means the facility is through it." bodyClassName="p-0">
          <TermTable
            rows={book.debt}
            empty="No facilities."
            getKey={(row) => row.id}
            columns={[
              { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
              { key: "name", header: "Covenant", render: (row) => row.covenantName ?? "—" },
              { key: "floor", header: "Floor", align: "right", render: (row) => <Num value={row.covenantLimit} /> },
              { key: "act", header: "Actual", align: "right", render: (row) => <span className={covenantBreach(row) ? "text-down" : ""}><Num value={row.covenantActual} /></span> },
              { key: "mat", header: "Maturity", render: (row) => row.maturity },
            ]}
          />
        </Panel>
        <Panel title="Cost template" sub="Unit cost times volume for the current close." bodyClassName="p-0">
          <TermTable
            rows={book.costLines.filter((line) => line.period === book.asOf)}
            empty="No unit costs for this close."
            getKey={(row) => row.id}
            columns={[
              { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
              { key: "name", header: "Line", render: (row) => row.name },
              { key: "unit", header: "Unit cost", align: "right", render: (row) => <Num value={row.unitCost} /> },
              { key: "vol", header: "Volume", align: "right", render: (row) => <Num value={row.volume} kind="num" /> },
              { key: "ext", header: "Extended", align: "right", render: (row) => <Num value={unitCost(row)} /> },
            ]}
          />
        </Panel>
        <Panel title="Close checklist" sub="Tick what is done, then sign the close at the bottom.">
          {checks.length === 0 ? <Empty>No checklist for this month.</Empty> : checks.map((check) => (
            <label key={check.id} className="flex items-center justify-between gap-3 border-b border-border/70 py-1 text-xs">
              <span>
                <input type="checkbox" className="mr-2" checked={check.done} onChange={() => toggleCheck(check.id)} />
                {check.label}
              </span>
              <span className="text-muted-foreground">{check.owner}</span>
            </label>
          ))}
          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (signer.trim()) signClose(book.asOf, signer.trim())
            }}
          >
            <Input value={signer} onChange={(event) => setSigner(event.target.value)} placeholder="Name on the sign-off" className="h-8 max-w-xs font-mono text-xs" />
            <Button size="sm" type="submit">Sign the close</Button>
          </form>
        </Panel>
      </div>
    </div>
  )
}
