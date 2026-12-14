import { WhoBoard } from "@/components/ops/who-board"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/operations/who", <WhoBoard />)
}
