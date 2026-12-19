"use client"

import Link from "next/link"
import { useState } from "react"
import { TermHBar, TermLine, TermStacked, usePalette } from "@/components/charts/charts"
import { AssetDialog, ConfirmDialog, PersonDialog, PostDialog } from "@/components/dialogs/editors"
import { WorkWorkspace } from "@/components/work/workspace"
import { WikiWorkspace } from "@/components/work/wiki-workspace"
import { EditButton, RecordSheet } from "@/components/editing/record-sheet"
import { useSavedViews } from "@/lib/views-hook"
import { Button } from "@/components/ui/button"
import { BarList, Empty, FilterChip, Num, PageHead, Panel, SegTabs, SpanToggle, Stat, StatStrip, Tag, TermTable } from "@/components/terminal/kit"
import { audienceYield } from "@/lib/additions"
import { pct } from "@/lib/format"
import { projectRows } from "@/lib/grain"
import { shiftPeriod, statementAt, windowPeriods } from "@/lib/metrics"
import { usePortfolio } from "@/lib/store"
import { useScopedBook } from "@/lib/scope"
import type { Asset, AssetCategory, Span } from "@/lib/types"
import { PLATFORMS } from "@/lib/types"
import { seriesFor, snapshotFor } from "@/lib/view"
import { live } from "@/lib/archive"

const CHANNEL_SLOTS = [
  { key: "Organic", name: "Organic", slot: 1 },
  { key: "Paid", name: "Paid", slot: 0 },
  { key: "Direct", name: "Direct", slot: 2 },
  { key: "Referral", name: "Referral", slot: 3 },
  { key: "Social", name: "Social", slot: 5 },
]

const compact = (value: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value)

export function AudienceDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const palette = usePalette()
  const [span, setSpan] = useState<Span>("12M")
  const [open, setOpen] = useState(false)
  const companies = book.companies.filter((company) => !companyId || company.id === companyId)
  const series = seriesFor(book, companies, span)
  const periods = windowPeriods([...new Set(book.statements.map((statement) => statement.period))], book.asOf, span)
  const socialAt = (period: string) => {
    const values: Record<string, number> = {}
    for (const platform of PLATFORMS) {
      values[platform] = companies.reduce((sum, company) => sum + (statementAt(book.statements, company.id, period)?.social[platform].followers ?? 0), 0)
    }
    return { period, values }
  }
  const priorPeriod = periods[0] ? shiftPeriod(periods[0], -1) : null
  const prior = priorPeriod && companies.some((company) => statementAt(book.statements, company.id, priorPeriod)) ? socialAt(priorPeriod) : null
  const social = projectRows(periods.map(socialAt), span, book.asOf, { stock: [...PLATFORMS], prior }).map((row) => ({ period: row.period, ...row.values }))
  const snap = snapshotFor(book, companies)
  const channels = series.map((point) => ({
    period: point.period,
    Organic: point.channelOrganic,
    Paid: point.channelPaid,
    Direct: point.channelDirect,
    Referral: point.channelReferral,
    Social: point.channelSocial,
  }))
  const funnel = [
    { name: "Visits", value: snap.sessions },
    { name: "Leads", value: snap.conversions },
    { name: "Customers", value: new Set(book.invoices.filter((invoice) => companies.some((company) => company.id === invoice.companyId) && invoice.issue.startsWith(book.asOf)).map((invoice) => invoice.customerId)).size },
  ]
  const posts = book.posts.filter((post) => companies.some((company) => company.id === post.companyId))
  const line = audienceYield(book, companies.map((company) => company.id))
  const latestFollowers = PLATFORMS.map((platform) => ({
    label: platform,
    value: companies.reduce((sum, company) => sum + (statementAt(book.statements, company.id, book.asOf)?.social[platform].followers ?? 0), 0),
  }))
  const bounce = companyId ? statementAt(book.statements, companyId, book.asOf)?.bounceRate : null

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Market"
          title="Audience"
          job="See whether attention is showing up in revenue."
          lede="Site traffic, channel mix, and social. The funnel is visits, goal conversions, then customers invoiced that month."
          actions={<SpanToggle value={span} onChange={setSpan} />}
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? null : (
          <StatStrip>
            <Stat label="Sessions" value={<span className="font-mono tabular-nums">{snap.sessions.toLocaleString()}</span>} sub="this close" />
            <Stat label="Conversions" value={<span className="font-mono tabular-nums">{snap.conversions.toLocaleString()}</span>} sub={`${pct(snap.convRate)} of sessions`} />
            <Stat label="Followers" value={<span className="font-mono tabular-nums">{compact(snap.followers)}</span>} sub="across platforms" />
            <Stat label="Revenue per 1,000" value={<Num value={line.perThousand} />} sub="sessions into revenue" />
            <Stat label="Posts" value={String(posts.length)} sub="recorded in the ledger" />
            <Stat label="Bounce" value={<span className="font-mono tabular-nums">{bounce === null || bounce === undefined ? "—" : pct(bounce)}</span>} sub="on the company statement" />
          </StatStrip>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {embedded ? <SpanToggle value={span} onChange={setSpan} /> : <span />}
          <Button size="sm" onClick={() => setOpen(true)}>
            Add post
          </Button>
        </div>

        <Panel title="Attention and revenue" sub="Read the two numbers together: traffic only matters when it converts.">
          <div className="text-xs">
            This close turned {line.sessions.toLocaleString()} sessions into revenue of <Num value={line.revenue} /> · <Num value={line.perThousand} /> per
            1,000 sessions. Followers {line.followers.toLocaleString()}.
          </div>
        </Panel>

        <div className="grid gap-2 xl:grid-cols-2">
          <Panel title="Sessions and users" sub="A visitor can open more than one session, so the lines stay apart.">
            <TermLine
              data={series.map((point) => ({ period: point.period, Sessions: point.sessions, Users: point.users }))}
              series={[
                { key: "Sessions", name: "Sessions", color: palette[0] },
                { key: "Users", name: "Users", color: palette[3] },
              ]}
            />
          </Panel>
          <Panel title="Channel mix" sub="Every visit, stacked by where it came from.">
            <TermStacked data={channels} series={CHANNEL_SLOTS.map((item) => ({ key: item.key, name: item.name, color: palette[item.slot] }))} />
          </Panel>
          <Panel title="Funnel" sub="Visits, then goal conversions, then customers invoiced this month.">
            <TermHBar data={funnel} moneyAxis={false} color={palette[3]} />
          </Panel>
          <Panel title="Followers" sub="A stock line, so it carries forward across the window.">
            <TermLine data={social} series={PLATFORMS.map((platform, index) => ({ key: platform, name: platform, color: palette[index % palette.length] }))} />
          </Panel>
        </div>

        <div className="grid gap-2 xl:grid-cols-[1.4fr_1fr]">
          <Panel title="Posts" bodyClassName="p-0">
            <TermTable
              rows={posts}
              empty="No posts yet."
              getKey={(row) => row.id}
              dense
              maxHeight={320}
              columns={[
                { key: "date", header: "Published", render: (row) => <span className="font-mono">{row.published}</span> },
                { key: "plat", header: "Platform", render: (row) => <Tag tone="neutral">{row.platform}</Tag> },
                { key: "title", header: "Post", render: (row) => <span className="block max-w-[22rem] truncate">{row.title}</span> },
                { key: "imp", header: "Impressions", align: "right", render: (row) => <Num value={row.impressions} kind="num" /> },
                { key: "eng", header: "Engagement", align: "right", render: (row) => pct(row.engagement) },
              ]}
            />
          </Panel>
          <Panel title="Followers by platform" sub="Where the audience actually sits at the close.">
            <BarList rows={latestFollowers} format={(value) => value.toLocaleString()} empty="No follower counts yet." />
            {periods.length ? (
              <p className="mt-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
                Latest followers {Math.round(snap.followers).toLocaleString()} · bounce is on the company statement.
                {companyId && statementAt(book.statements, companyId, book.asOf) ? ` Bounce ${pct(statementAt(book.statements, companyId, book.asOf)!.bounceRate)}.` : ""}
              </p>
            ) : null}
          </Panel>
        </div>
      </div>
      {open ? <PostDialog open companyId={companyId} onOpenChange={setOpen} /> : null}
    </div>
  )
}

export function PeopleDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const remove = usePortfolio((state) => state.deletePerson)
  const [kind, setKind] = useState<"all" | "person" | "agent">("all")
  const [open, setOpen] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Record<string, unknown> | null>(null)
  const views = useSavedViews("/people")
  const people = live(book.people).filter((person) => {
    if (kind !== "all" && person.kind !== kind) return false
    if (!companyId) return true
    return book.allocations.some((row) => row.personId === person.id && row.companyId === companyId && row.percent > 0) || person.homeCompanyId === companyId
  })
  const doing = book.work.filter((item) => item.status === "doing" && (!companyId || item.companyId === companyId))
  const openRoles = live(book.roles).filter((role) => role.status !== "filled" && (!companyId || role.companyId === companyId))
  const annual = people.reduce((sum, person) => sum + person.annualCost, 0)
  const agentRuns = people.filter((person) => person.kind === "agent").reduce((sum, person) => sum + person.monthlyRuns, 0)

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="People & Agents"
          title="People economics"
          job="What the people and agents on the roster cost, and where their time is allocated."
          lede="Identity, access, tokens and work live on the roster. This desk keeps the economics and links each row to its profile."
          actions={
            <Button size="sm" onClick={() => setOpen(true)}>
              Add person or agent
            </Button>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? null : (
          <StatStrip>
            <Stat label="On the roster" value={String(people.length)} sub={`${people.filter((person) => person.kind === "agent").length} agents`} />
            <Stat label="Annual cost" value={<span className="font-mono tabular-nums">{compact(annual)}</span>} sub="people and agents" />
            <Stat label="Agent runs" value={agentRuns.toLocaleString()} sub="per month" />
            <Stat label="Open roles" value={String(openRoles.length)} sub="not yet filled" />
            <Stat label="In progress" value={String(doing.length)} sub="work items doing" />
            <Stat label="Companies" value={String(new Set(book.allocations.map((row) => row.companyId)).size)} sub="allocated across" />
          </StatStrip>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SegTabs
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "Everyone" },
              { value: "person", label: "People" },
              { value: "agent", label: "Agents" },
            ]}
          />
          {embedded ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              Add person or agent
            </Button>
          ) : null}
        </div>
        <Panel title="Open roles next to the load" sub="A role only matters against the queue it is meant to clear." bodyClassName="p-0">
          {openRoles.length === 0 ? <Empty>No open roles.</Empty> : null}
          {openRoles.map((role) => (
            <div key={role.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-2 py-1 text-xs last:border-b-0">
              <span>
                {role.title} · {book.companies.find((company) => company.id === role.companyId)?.name}
              </span>
              <span className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
                <Tag tone={role.status === "offer" ? "warn" : role.status === "interviewing" ? "info" : "neutral"}>{role.status}</Tag>
                {book.work.filter((item) => item.companyId === role.companyId && item.status !== "done").length} open items
              </span>
            </div>
          ))}
        </Panel>
        <Panel
          title="Roster"
          sub="Economics only: cost, allocation and home company. Identity, access and work live on the roster profile this links to."
          bodyClassName="p-0"
          action={
            <Link href="/operations/team" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
              Roster
            </Link>
          }
        >
          <TermTable
            rows={people}
            empty="Nobody on this register yet."
            getKey={(row) => row.id}
            dense
            maxHeight={420}
            columns={[
              {
                key: "name",
                header: "Name",
                render: (row) =>
                  row.actorId ? (
                    <Link href={`/operations/team/${row.actorId}`} className="flex items-center gap-1.5 whitespace-nowrap hover:text-amber">
                      <Tag tone={row.kind === "agent" ? "info" : "warn"}>{row.kind === "agent" ? "AG" : "HM"}</Tag>
                      <span className="truncate">{row.name}</span>
                      <span className="font-mono text-[9px] text-amber/70" title="Linked to its roster profile">
                        ↗
                      </span>
                    </Link>
                  ) : (
                    <span className="flex items-center gap-1.5 whitespace-nowrap" title="No roster identity matched this name exactly">
                      <Tag tone={row.kind === "agent" ? "info" : "warn"}>{row.kind === "agent" ? "AG" : "HM"}</Tag>
                      <span className="truncate">{row.name}</span>
                      <span className="font-mono text-[9px] text-muted-foreground">unlinked</span>
                    </span>
                  ),
              },
              { key: "role", header: "Role", render: (row) => <span className="text-muted-foreground">{row.role}</span> },
              {
                key: "alloc",
                header: "Allocation",
                render: (row) => (
                  <span className="flex flex-wrap gap-1">
                    {book.allocations
                      .filter((item) => item.personId === row.id)
                      .map((item) => (
                        <Tag key={item.id} tone="neutral">
                          {book.companies.find((company) => company.id === item.companyId)?.name ?? "?"} {item.percent}%
                        </Tag>
                      ))}
                    {book.allocations.some((item) => item.personId === row.id) ? null : <span className="text-muted-foreground">—</span>}
                  </span>
                ),
              },
              { key: "home", header: "Home", render: (row) => <span className="text-muted-foreground">{book.companies.find((company) => company.id === row.homeCompanyId)?.name ?? "—"}</span> },
              { key: "reports", header: "Reports to", render: (row) => <span className="text-muted-foreground">{book.people.find((person) => person.id === row.reportsToId)?.name ?? "—"}</span> },
              { key: "cost", header: "Annual cost", align: "right", sort: (row) => row.annualCost, render: (row) => <Num value={row.annualCost} /> },
              { key: "runs", header: "Runs / mo", align: "right", render: (row) => (row.kind === "agent" ? `${row.runtime} · ${row.monthlyRuns}` : "—") },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <span className="flex items-center justify-end gap-1">
                    <EditButton collection="people" companyId={row.homeCompanyId} label="Edit" onClick={() => setSheet({ ...row })} />
                    <Button size="xs" variant="ghost" className="text-down" onClick={() => setConfirm(row.id)}>
                      Del
                    </Button>
                  </span>
                ),
              },
            ]}
            views={views}
            filters={[
              { label: "People", test: (row) => row.kind === "person" },
              { label: "Agents", test: (row) => row.kind === "agent" },
            ]}
          />
        </Panel>
        <div className="grid gap-2 lg:grid-cols-2">
          <Panel title="In progress" sub="What the roster is holding right now.">
            {doing.length === 0 ? <Empty>No work in progress.</Empty> : null}
            {doing.map((item) => (
              <div key={item.id} className="border-b border-border/70 py-1.5 text-xs last:border-0">
                <div>{item.title}</div>
                <div className="font-mono text-[10px] text-muted-foreground">
                  {book.people.find((person) => person.id === item.assigneeId)?.name ?? "Unassigned"} · {book.companies.find((company) => company.id === item.companyId)?.name}
                </div>
              </div>
            ))}
          </Panel>
          <Panel title="Open roles" bodyClassName="p-0">
            <TermTable
              rows={book.roles.filter((role) => !companyId || role.companyId === companyId)}
              empty="No open roles."
              getKey={(row) => row.id}
              dense
              columns={[
                { key: "title", header: "Role", render: (row) => row.title },
                { key: "co", header: "Company", render: (row) => book.companies.find((company) => company.id === row.companyId)?.name ?? "—" },
                { key: "st", header: "Status", render: (row) => <Tag tone={row.status === "offer" ? "warn" : row.status === "interviewing" ? "info" : "neutral"}>{row.status}</Tag> },
              ]}
            />
          </Panel>
        </div>
        <p className="font-mono text-[10px] text-muted-foreground">
          The roster desk keeps its own people register at{" "}
          <Link href="/operations/team" className="underline hover:text-amber">
            /operations/team
          </Link>
          , with access roles, company walls, and agent tokens. This desk stays the roster&apos;s own people register.
        </p>
      </div>
      {open ? <PersonDialog open companyId={companyId} onOpenChange={setOpen} /> : null}
      {sheet ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection="people"
          record={sheet}
          companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
          singular="person or agent"
          description="The economics of a person or an agent. Identity, access and tokens live on the roster."
          order={["name", "kind", "role", "status", "annualCost", "reportsToId"]}
        />
      ) : null}
      <ConfirmDialog open={Boolean(confirm)} title="Remove this person?" body="Allocations go with them. Work they owned becomes unassigned." onOpenChange={() => setConfirm(null)} onConfirm={() => confirm && remove(confirm)} />
    </div>
  )
}

const CATEGORIES: AssetCategory[] = ["equity", "ip", "real_estate", "equipment", "domain", "inventory", "other"]

export function AssetsDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  const book = useScopedBook()
  const remove = usePortfolio((state) => state.deleteAsset)
  const [open, setOpen] = useState(false)
  const [category, setCategory] = useState<string>("all")
  const [confirm, setConfirm] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Record<string, unknown> | null>(null)
  const views = useSavedViews("/assets")
  const assets = live(book.assets).filter((asset) => (!companyId || asset.companyId === companyId) && (category === "all" || asset.category === category))
  const bars = CATEGORIES.map((item) => ({
    name: item.replace("_", " "),
    value: assets.filter((asset) => asset.category === item).reduce((sum, asset) => sum + asset.bookValue, 0),
  })).filter((item) => item.value > 0)
  const total = assets.reduce((sum, asset) => sum + asset.bookValue, 0)
  const all = live(book.assets).filter((asset) => !companyId || asset.companyId === companyId)
  const ranked = [...all].sort((left, right) => right.bookValue - left.bookValue)

  return (
    <div>
      {embedded ? null : (
        <PageHead
          kicker="Firm"
          title="Assets"
          job="See what the companies own besides cash."
          lede="Book value owned by each company. Cash is on the treasury desk."
          actions={
            <Button size="sm" onClick={() => setOpen(true)}>
              Add asset
            </Button>
          }
        />
      )}
      <div className={embedded ? "grid gap-2" : "grid gap-2 p-2 lg:p-3"}>
        {embedded ? null : (
          <StatStrip>
            <Stat label="Book value" value={<span className="font-mono tabular-nums">{Num({ value: total, kind: "compact" })}</span>} sub={`${assets.length} assets shown`} />
            <Stat label="Categories" value={String(new Set(all.map((asset) => asset.category)).size)} sub="in the register" />
            <Stat label="Companies" value={String(new Set(all.map((asset) => asset.companyId)).size)} sub="holding assets" />
            <Stat label="Largest" value={ranked[0]?.name ?? "—"} sub={<span className="font-mono">{Num({ value: ranked[0]?.bookValue ?? 0, kind: "compact" })}</span>} />
            <Stat
              label="Real estate"
              value={<span className="font-mono tabular-nums">{Num({ value: all.filter((asset) => asset.category === "real_estate").reduce((sum, asset) => sum + asset.bookValue, 0), kind: "compact" })}</span>}
              sub="on the books"
            />
            <Stat label="Filter" value={category === "all" ? "All" : category.replace("_", " ")} sub={`${assets.length} of ${all.length}`} />
          </StatStrip>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1">
            <FilterChip on={category === "all"} onClick={() => setCategory("all")} label="All" />
            {CATEGORIES.map((item) => (
              <FilterChip key={item} on={category === item} onClick={() => setCategory(item)} label={item.replace("_", " ")} />
            ))}
          </div>
          {embedded ? (
            <Button size="sm" onClick={() => setOpen(true)}>
              Add asset
            </Button>
          ) : null}
        </div>
        <Panel title="Book by category" sub="Only categories with a balance draw a bar.">
          <TermHBar data={bars} />
        </Panel>
        <Panel title="Register" bodyClassName="p-0">
          <TermTable
            rows={assets}
            empty="No assets in this filter."
            getKey={(row) => row.id}
            dense
            columns={[
              { key: "name", header: "Asset", render: (row) => row.name },
              {
                key: "co",
                header: "Company",
                render: (row) => (
                  <Link className="hover:text-amber" href={`/companies/${row.companyId}?tab=assets`}>
                    {book.companies.find((company) => company.id === row.companyId)?.name}
                  </Link>
                ),
              },
              { key: "cat", header: "Category", render: (row) => <span className="text-muted-foreground">{row.category.replace("_", " ")}</span> },
              { key: "loc", header: "Where", render: (row) => row.location },
              { key: "notes", header: "Note", render: (row) => <span className="block max-w-[18rem] truncate text-muted-foreground">{row.notes}</span> },
              { key: "val", header: "Book", align: "right", render: (row) => <Num value={row.bookValue} /> },
              {
                key: "act",
                header: "",
                align: "right",
                csv: false,
                render: (row) => (
                  <span className="flex items-center justify-end gap-1">
                    <EditButton collection="assets" companyId={row.companyId} label="Edit" onClick={() => setSheet({ ...row })} />
                    <Button size="xs" variant="ghost" className="text-down" onClick={() => setConfirm(row.id)}>
                      Del
                    </Button>
                  </span>
                ),
              },
            ]}
            views={views}
            filters={CATEGORIES.map((item) => ({ label: item.replace("_", " "), test: (row: Asset) => row.category === item }))}
          />
        </Panel>
      </div>
      {sheet ? (
        <RecordSheet
          open
          onOpenChange={() => setSheet(null)}
          collection="assets"
          record={sheet}
          companies={book.companies.map((company) => ({ value: company.id, label: company.name }))}
          singular="asset"
          order={["name", "category", "bookValue", "acquired", "location", "notes"]}
        />
      ) : null}
      {open ? <AssetDialog open companyId={companyId} onOpenChange={setOpen} /> : null}
      <ConfirmDialog open={Boolean(confirm)} title="Remove this asset?" body="The asset value leaves the register." onOpenChange={() => setConfirm(null)} onConfirm={() => confirm && remove(confirm)} />
    </div>
  )
}

/**
 * The Work desk, embedded inside a company page.
 *
 * The real desk is `WorkWorkspace`, which reads the server's task database. This
 * wrapper keeps the old export (and its `companyId` / `embedded` props) so the
 * company cockpit does not need to know how the desk is built.
 */
export function WorkDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  return <WorkWorkspace companyId={companyId} embedded={embedded} />
}

export function WikiDesk({ companyId, embedded = false }: { companyId?: string; embedded?: boolean }) {
  return <WikiWorkspace companyId={companyId} embedded={embedded} />
}
