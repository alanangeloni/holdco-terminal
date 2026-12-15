import { BriefPage } from "@/components/desks/brief-page"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/brief", <BriefPage />)
}
