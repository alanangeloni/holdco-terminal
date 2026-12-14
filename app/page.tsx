import { CommandPage } from "@/components/desks/command-page"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/", <CommandPage />)
}
