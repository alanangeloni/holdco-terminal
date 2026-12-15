import { PageHead, Panel } from "@/components/terminal/kit"
import { gate } from "@/lib/ops/gate"

/**
 * Ask the book.
 *
 * Reserved for a parallel pass: the nav slot, the route, the console entry and the
 * page-scope rule are in place so the desk can be swapped in without touching
 * `lib/nav.ts` again. No question is answered here yet, and no figure is
 * invented to fill the space.
 */
export default async function Page() {
  return gate(
    "/bi",
    <div>
      <PageHead
        kicker="Corporate"
        title="Ask the book"
        job="A private analyst over your own data: ask a question, get an answer with its sources."
        lede="This desk is in progress. When it lands it will read the same company walls every other desk respects, so a company member can only ever ask about their own companies."
      />
      <div className="grid gap-2 p-2 lg:p-3">
        <Panel title="In progress">
          <p className="text-xs text-muted-foreground">
            Ask the book will answer questions about revenue, cost, cash, runway, KPIs, work, people and pipeline, and will draw a chart
            when a comparison is the answer. Every figure will carry the company, the metric, the period and a link to the desk it came
            from. If the data is not there, it will say so rather than guess.
          </p>
        </Panel>
        <Panel title="Read-only">
          <p className="text-xs text-muted-foreground">
            Asking a question will never write to the book. Nothing here will create, edit or delete a row on any desk.
          </p>
        </Panel>
      </div>
    </div>,
  )
}
