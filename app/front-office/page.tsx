import { FrontOfficeBoard } from "@/components/front-office/board"
import { gate } from "@/lib/ops/gate"

/**
 * The squad board.
 *
 * Owner-only. The gate refuses anyone but the holdco owner before the page renders,
 * and it refuses with a plain 404 rather than an "access wall" so an employee cannot
 * learn that a grading desk exists at this path.
 */
export default async function Page() {
  return gate("/front-office", <FrontOfficeBoard />)
}
