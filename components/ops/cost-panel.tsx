"use client"

import Link from "next/link"
import { Empty, Num, Panel, Tag } from "@/components/terminal/kit"
import { money } from "@/lib/format"
import { useScopedBook } from "@/lib/scope"
import { profileHref } from "@/lib/people-link"

/**
 * Cost and allocation for one roster identity.
 *
 * The roster is the identity record; the economics live in the browser book on a
 * separate `PersonOrAgent` row. This panel joins the two on the `actorId` link and
 * shows only the economics, so the profile keeps one job: who this person or agent
 * is, what they are on, and what they cost.
 *
 * The book it reads is the *scoped* book, so a company member sees the cost of the
 * people on their own companies and never the rest of the roster's payroll.
 */
export function CostAndAllocation({ actorId }: { actorId: string }) {
  const book = useScopedBook()
  const person = book.people.find((row) => row.actorId === actorId) ?? null

  if (!person) {
    return (
      <Panel title="Cost & allocation" sub="From the book's economics register.">
        <Empty>
          This identity has no linked economics record, so no cost is shown. Cost lives on{" "}
          <Link href="/people" className="underline hover:text-amber">
            People economics
          </Link>
          , where every book record is listed with its link status.
        </Empty>
      </Panel>
    )
  }

  const allocations = book.allocations
    .filter((row) => row.personId === person.id)
    .map((row) => ({ ...row, company: book.companies.find((company) => company.id === row.companyId) ?? null }))
    .filter((row) => row.company !== null)
  const monthly = person.annualCost / 12

  return (
    <Panel
      title="Cost & allocation"
      sub={`The economics for this identity, held on the book record “${person.name}”.`}
      action={
        <Link href="/people" className="font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:text-amber">
          People economics
        </Link>
      }
    >
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <div className="text-[9.5px] tracking-[0.16em] text-muted-foreground uppercase">Annual cost</div>
          <div className="font-mono text-[15px] tabular-nums">
            <Num value={person.annualCost} />
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">
            {money(monthly)} a month
          </div>
        </div>
        <div>
          <div className="text-[9.5px] tracking-[0.16em] text-muted-foreground uppercase">Home company</div>
          <div className="text-xs">{book.companies.find((company) => company.id === person.homeCompanyId)?.name ?? "—"}</div>
          <div className="font-mono text-[10px] text-muted-foreground">where they sit</div>
        </div>
        <div>
          <div className="text-[9.5px] tracking-[0.16em] text-muted-foreground uppercase">Runtime</div>
          <div className="font-mono text-xs">{person.runtime || "—"}</div>
          <div className="font-mono text-[10px] text-muted-foreground">
            {person.kind === "agent" ? `${person.monthlyRuns.toLocaleString()} runs a month` : "people have no runtime"}
          </div>
        </div>
        <div>
          <div className="text-[9.5px] tracking-[0.16em] text-muted-foreground uppercase">Allocated</div>
          <div className="font-mono text-[15px] tabular-nums">
            {allocations.reduce((sum, row) => sum + row.percent, 0)}%
          </div>
          <div className="font-mono text-[10px] text-muted-foreground">across {allocations.length} compan{allocations.length === 1 ? "y" : "ies"}</div>
        </div>
      </div>

      <div className="mt-2 border-t border-border pt-2">
        <div className="mb-1 flex items-center justify-between">
          <span className="font-mono text-[9.5px] tracking-[0.14em] text-amber uppercase">Allocation</span>
          <span className="font-mono text-[9.5px] text-muted-foreground">
            {profileHref(person.actorId) ? "linked" : "unlinked"} · book id {person.id}
          </span>
        </div>
        {allocations.length === 0 ? (
          <Empty>No allocation recorded against this person.</Empty>
        ) : (
          <ul className="grid gap-1">
            {allocations.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 text-xs">
                <Link href={`/companies/${row.companyId}`} className="min-w-0 truncate hover:text-amber">
                  {row.company?.name}
                </Link>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="h-1 w-24 bg-border">
                    <span className="block h-1 bg-amber" style={{ width: `${Math.min(100, row.percent)}%` }} />
                  </span>
                  <span className="w-10 text-right font-mono tabular-nums">{row.percent}%</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="mt-2 border-t border-border pt-1.5 font-mono text-[9.5px] text-muted-foreground">
        Cost, allocation and home company are the book&rsquo;s; the identity above is the roster&rsquo;s.{" "}
        <Tag tone="neutral">link {person.actorId}</Tag>
      </p>
    </Panel>
  )
}
