import { StyleDesk } from "@/components/desks/style-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/styles", <StyleDesk />)
}
