import { CommandDesk } from "@/components/desks/command-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/", <CommandDesk />)
}
