import { WorkDesk } from "@/components/desks/firm-desks"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/work", <WorkDesk />)
}
