import { CollabPage } from "@/components/ops/collab-page"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/operations/collab", <CollabPage />)
}
