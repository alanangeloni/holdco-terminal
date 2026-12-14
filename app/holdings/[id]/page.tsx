import { HoldcoDesk } from "@/components/desks/record-desks"
import { gate } from "@/lib/ops/gate"

export default async function Page({ params }: PageProps<"/holdings/[id]">) {
  const { id } = await params
  return gate("/holdings", <HoldcoDesk id={id} />)
}
