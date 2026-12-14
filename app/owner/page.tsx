import { OwnerDesk } from "@/components/desks/owner-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/owner", <OwnerDesk />)
}
