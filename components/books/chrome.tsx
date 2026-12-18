import Link from "next/link"
import type { ReactNode } from "react"
import { PageHead, Tag } from "@/components/terminal/kit"
import { BooksTabs } from "@/components/books/kit"
import type { BooksPageContext } from "@/lib/books/page-data"

/**
 * The Books chrome: the kicker, the company picker, the section tabs, and the
 * scope line. A member sees their own companies and no consolidated option, because
 * the list comes from the server's own scope rather than from a filter here.
 */
export function BooksChrome({
  context,
  section,
  activeHref,
  title,
  job,
  lede,
  actions,
  meta,
  children,
}: {
  context: BooksPageContext
  section: string
  /** The tab to mark as current. */
  activeHref: string
  title: string
  job?: string
  lede?: string
  actions?: ReactNode
  meta?: ReactNode
  children: ReactNode
}) {
  const base = context.company ? `/books/c/${context.companyId}` : "/books/c/consolidated"
  /**
   * The ledger, sales, expenses, and setup desks are per-company: a document belongs
   * to exactly one set of books. The consolidated route shows the overview and the
   * reports, which are the two things a rollup can honestly answer.
   */
  const tabs = context.company
    ? [
        { href: base, label: "Overview" },
        { href: `${base}/ledger`, label: "Ledger" },
        { href: `${base}/sales`, label: "Sales" },
        { href: `${base}/expenses`, label: "Expenses" },
        { href: `${base}/banking`, label: "Banking" },
        { href: `${base}/planning`, label: "Planning" },
        { href: `${base}/controls`, label: "Controls" },
        { href: `${base}/reports`, label: "Reports" },
        { href: `${base}/admin`, label: "Setup" },
      ]
    : [
        { href: base, label: "Overview" },
        { href: `${base}/reports`, label: "Reports" },
      ]
  return (
    <div className="flex flex-col">
      <PageHead
        kicker={`Books · ${section}`}
        title={title}
        job={job}
        lede={lede}
        actions={actions}
        meta={
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-amber">{context.company ? context.company.code : "HOLD"}</span>
            <span>{context.company ? context.company.name : "Consolidated"}</span>
            <span className="text-border">/</span>
            <span>close {context.period || "—"}</span>
            <span className="text-border">/</span>
            <span>{context.role ?? "no role"}</span>
            {context.overview?.balanced ? <Tag tone="up">In balance</Tag> : context.overview ? <Tag tone="down">Out of balance</Tag> : null}
            {meta}
          </div>
        }
      />
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
        <BooksTabs tabs={tabs} active={activeHref} />
        <div className="flex flex-wrap items-center gap-1">
          {context.holdcoWide ? (
            <>
              <CompanyPill href="/books/c/consolidated" label="Consolidated" active={!context.company} />
              {context.companies.map((company) => (
                <CompanyPill key={company.id} href={`/books/c/${company.id}`} label={company.code} title={company.name} active={context.companyId === company.id} />
              ))}
            </>
          ) : (
            context.companies.map((company) => (
              <CompanyPill key={company.id} href={`/books/c/${company.id}`} label={company.code} title={company.name} active={context.companyId === company.id} />
            ))
          )}
          <Link href="/books" className="ml-1 border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber">
            All
          </Link>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-3 p-3">{children}</div>
    </div>
  )
}

function CompanyPill({ href, label, title, active }: { href: string; label: string; title?: string; active: boolean }) {
  return (
    <Link
      href={href}
      title={title}
      data-active={active ? "true" : "false"}
      className={
        active
          ? "border border-amber bg-amber/15 px-2 py-1 font-mono text-[10px] tracking-wider text-amber uppercase"
          : "border border-border px-2 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase hover:border-amber hover:text-amber"
      }
    >
      {label}
    </Link>
  )
}

/**
 * The card a session sees when the wall says no. It names the reason and offers the
 * switcher; it never renders a figure, so a walled page leaks nothing.
 */
export function BooksWall({ reason, companyName }: { reason: "signed-out" | "walled" | null; companyName?: string }) {
  // Only ever a real company name, never an internal id: a wall that prints `c_helio`
  // reads like a leak of the very thing it is refusing to show.
  const readable = companyName && !/^[a-z]{1,3}_/.test(companyName) ? companyName : null
  return (
    <div className="flex min-h-full items-start justify-center p-6">
      <div className="w-full max-w-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <div className="font-mono text-[10px] tracking-[0.18em] text-amber uppercase">{reason === "walled" ? "Access wall" : "Choose a demo user"}</div>
          <h1 className="mt-1 text-lg font-medium">{reason === "walled" ? "These books are outside your wall" : "Sign in to open the books"}</h1>
        </div>
        <div className="grid gap-3 p-4 text-xs">
          {reason === "walled" ? (
            <>
              <p className="text-muted-foreground">
                {readable ? `${readable} is not on your membership list, so` : "This company is not on your membership list, so"} the ledger, the documents, and every
                report behind them are never sent to this browser.
              </p>
              <p className="text-muted-foreground">Switch to a holdco owner or admin, or to a member of that company. The wall hides; it never deletes.</p>
            </>
          ) : (
            <p className="text-muted-foreground">
              This demo has no passwords. Pick a person or agent on the roster; a company member sees only their own company&apos;s books, and the server enforces that on
              every page and every form.
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            <Link className="border border-amber bg-amber px-2.5 py-1 font-mono text-[10px] tracking-wider text-primary-foreground uppercase" href="/switch">
              Open the user switcher
            </Link>
            <Link className="border border-border px-2.5 py-1 font-mono text-[10px] tracking-wider text-muted-foreground uppercase" href="/operations/team">
              Team and members
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
