import { Suspense } from "react"
import { MeetingsDesk } from "@/components/desks/meetings-desk"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate(
    "/meetings",
    <Suspense fallback={<div className="p-6 font-mono text-xs tracking-[0.16em] text-amber">LOADING MEETINGS</div>}>
      <MeetingsDesk />
    </Suspense>,
  )
}
