import { WikiWorkspace } from "@/components/work/wiki-workspace"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/wiki", <WikiWorkspace />)
}
