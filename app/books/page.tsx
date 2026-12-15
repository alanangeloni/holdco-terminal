import { PageHead, Panel } from "@/components/terminal/kit"
import { gate } from "@/lib/ops/gate"

/**
 * Books.
 *
 * Reserved for a parallel pass: the nav slot, the route, the console entry and
 * the page-scope rule are in place so the desk can be swapped in without touching
 * `lib/nav.ts` again. It deliberately shows no figures — a placeholder that
 * invented numbers would be worse than one that admits it is not built yet.
 */
export default async function Page() {
  return gate(
    "/books",
    <div>
      <PageHead
        kicker="Money"
        title="Books"
        job="The double-entry ledger, period close, and the reports that come off it."
        lede="This desk is in progress. It is being built alongside the Statements, Treasury and Owner's math desks, and those keep working unchanged until it lands."
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <Panel title="In progress">
          <p className="text-xs text-muted-foreground">
            Books will carry the chart of accounts, the general ledger, journal entries, the trial balance, a period close, sales and
            expenses, banking and reconciliation, and the standard reports — per company, with a consolidated view for the holdco. Nothing
            on any other desk changes while it is built, and the seeded book is not touched.
          </p>
        </Panel>
        <Panel title="Where the numbers are today">
          <ul className="grid gap-1 text-xs text-muted-foreground">
            <li>Closed-month P&amp;L and balance sheet: Statements.</li>
            <li>Cash, debt, loans and runway: Treasury.</li>
            <li>Owner earnings on capital employed: Owner&rsquo;s math.</li>
            <li>Receivables and payables: Customers and Vendors.</li>
          </ul>
        </Panel>
      </div>
    </div>,
  )
}
