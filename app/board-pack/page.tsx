import { ReportsDesk } from "@/components/desks/record-desks"
import { gate } from "@/lib/ops/gate"

/**
 * The printable board pack.
 *
 * It lived at `/reports` before the report studio took that address. The desk is
 * unchanged and the route keeps it one click away, so the printable pack and the
 * generated PDF are two different files rather than one replacing the other.
 */
export default async function Page() {
  return gate("/board-pack", <ReportsDesk />)
}
