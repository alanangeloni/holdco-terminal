import { TasksPage } from "@/components/ops/tasks-page"
import { gate } from "@/lib/ops/gate"

export default async function Page() {
  return gate("/operations/tasks", <TasksPage />)
}
