import { PlayerCard } from "@/components/front-office/card"
import { gate } from "@/lib/ops/gate"

/**
 * One player card.
 *
 * Owner-only. `gate` covers the whole `/front-office` prefix, so a new card id is
 * covered by the same check without touching this file.
 */
export default async function Page({ params }: PageProps<"/front-office/[id]">) {
  const { id } = await params
  return gate(`/front-office/${id}`, <PlayerCard subjectId={id} />)
}
