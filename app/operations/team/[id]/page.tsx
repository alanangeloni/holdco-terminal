import { ActorProfile } from "@/components/ops/actor-profile"
import { gate } from "@/lib/ops/gate"

export default async function Page({ params }: PageProps<"/operations/team/[id]">) {
  const { id } = await params
  return gate("/operations/team", <ActorProfile actorId={id} />)
}
