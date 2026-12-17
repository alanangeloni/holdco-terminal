import { CardsIndex } from "@/components/front-office/cards-index"
import { gate } from "@/lib/ops/gate"

/** Every card, owner-only. See `app/front-office/page.tsx` for the gate's shape. */
export default async function Page() {
  return gate("/front-office/cards", <CardsIndex />)
}
