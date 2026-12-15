import { NotificationsDesk } from "@/components/desks/notifications-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/notifications", <NotificationsDesk />)
}
