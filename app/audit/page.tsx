import { AuditDesk } from "@/components/desks/audit-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/audit", <AuditDesk />)
}
