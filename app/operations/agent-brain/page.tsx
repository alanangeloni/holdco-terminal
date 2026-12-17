import { AgentBrainDesk } from "@/components/brain/desk"
import { gate } from "@/lib/ops/gate"

/**
 * The shared agent brain.
 *
 * A company desk: a member reads their own company's packet and the server narrows it
 * before the page renders. Nothing on it is a rating.
 */
export default async function Page() {
  return gate("/operations/agent-brain", <AgentBrainDesk />)
}
