import { demoAccounts } from "@/lib/db/session"
import { route } from "@/lib/ops/handler"

export const GET = route(async ({ principal }) => {
  const accounts = await demoAccounts()
  return {
    principal,
    accounts,
    canSeeHoldco: principal.role === "owner" || principal.role === "admin",
  }
})

export const dynamic = "force-dynamic"
