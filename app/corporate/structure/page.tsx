import { CorporateStructureDesk } from "@/components/corporate/structure-desk"
import { gate } from "@/lib/ops/gate"
import { currentPrincipal } from "@/lib/db/session"
import { readStructure } from "@/lib/corporate/repo"
import { seed } from "@/lib/seed"

/**
 * Corporate structure.
 *
 * The ownership record is resolved on the server, narrowed to the principal before
 * any figure is computed, and handed to the desk as props. That ordering is the
 * wall: a company member's HTML and hydration payload contain one entity and no
 * edges, so a sibling's name is not in the document to be found.
 *
 * The roll-up reads the deterministic book seed for the same reason the BI desk
 * does: a server that answered from a browser's copy of the book would be trusting
 * the browser. The company page links in the inspector read the same statements, so
 * the two agree.
 */
export default async function Page() {
  return gate("/corporate/structure", await StructurePage())
}

async function StructurePage() {
  const principal = await currentPrincipal()
  const book = seed()
  // `gate` has already refused a signed-out browser; this fallback exists so the
  // component's prop type is never `null` and the page cannot render a tree without
  // a principal behind it.
  const snapshot = principal
    ? await readStructure(principal, book)
    : {
        scope: "company" as const,
        narrowed: true,
        entities: [],
        edges: [],
        apexId: null,
        rollup: { apexId: null, asOf: book.asOf, nodes: [], byId: new Map(), apex: null, totals: { entities: 0, subHoldcos: 0, operatingCompanies: 0, spvs: 0, consolidated: { revenue: 0, netIncome: 0, cash: 0, debt: 0, receivables: 0 }, nci: 0, owner: { revenue: 0, netIncome: 0, cash: 0 } } },
        companies: [],
        asOf: book.asOf,
        canEdit: false,
        entityCount: null,
        issues: [],
      }
  return (
    <CorporateStructureDesk
      scope={snapshot.scope}
      narrowed={snapshot.narrowed}
      canEdit={snapshot.canEdit}
      asOf={snapshot.asOf}
      entities={snapshot.entities}
      edges={snapshot.edges}
      rollup={snapshot.rollup}
      companies={snapshot.companies}
      issues={snapshot.issues}
    />
  )
}
