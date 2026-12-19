import { Suspense } from "react"
import { BiDeskPage } from "@/components/bi/page"
import { gate } from "@/lib/ops/gate"

/**
 * BI Analyst.
 *
 * A private analyst over the operator's own companies. It answers from the same
 * scoped portfolio every other desk renders, through a typed tool layer, so a company
 * member can only ever ask about their own companies: the wall is enforced in the
 * tool layer from the principal, never from the question.
 *
 * The desk is mounted in the page rather than over it, so it can be tabbed and
 * bookmarked. The global hotkey and the Ctrl+J console open the same component in
 * an overlay.
 */
export default async function Page() {
  return gate(
    "/bi",
    <Suspense fallback={<div className="p-6 font-mono text-xs tracking-[0.16em] text-amber">LOADING THE ANALYST</div>}>
      <BiDeskPage />
    </Suspense>,
  )
}
