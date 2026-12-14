import { PeopleDesk } from "@/components/desks/firm-desks"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/people", <PeopleDesk />)
}
