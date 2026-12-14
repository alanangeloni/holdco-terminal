/** Shared label tables so the UI never spells a status out inline. */
export {
  ACCESS_ROLES,
  ACTOR_KINDS,
  ACTOR_STATUSES,
  AGENT_PLATFORMS,
  POST_KINDS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  PLATFORM_LABEL,
  STATUS_LABEL as ACTOR_STATUS_LABELS,
  TASK_STATUS_LABEL,
  TASK_PRIORITY_LABEL,
  POST_KIND_LABEL,
} from "./types"

export const ACCESS_ROLE_LABEL: Record<"owner" | "admin" | "member", string> = {
  owner: "Holdco owner",
  admin: "Holdco admin",
  member: "Company member",
}
