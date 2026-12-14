import { TeamPage } from "@/components/ops/team-page"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/operations/team", <TeamPage />)
}
