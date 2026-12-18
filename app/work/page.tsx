import { WorkWorkspace } from "@/components/work/workspace"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/work", <WorkWorkspace />)
}
