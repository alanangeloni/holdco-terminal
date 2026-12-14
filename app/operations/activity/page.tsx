import { ActivityFeed } from "@/components/ops/activity-feed"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/operations/activity", <ActivityFeed />)
}
