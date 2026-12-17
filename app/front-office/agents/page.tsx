import { AgentCards } from "@/components/front-office/agents"
import { gate } from "@/lib/ops/gate"

/** The agent cards, owner-only. */
export default async function Page() {
  return gate("/front-office/agents", <AgentCards />)
}
