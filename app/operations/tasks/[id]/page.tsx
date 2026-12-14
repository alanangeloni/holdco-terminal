import { TasksPage } from "@/components/ops/tasks-page"
import { gate } from "@/lib/ops/gate"

export default async function Page({ params }: PageProps<"/operations/tasks/[id]">) {
  const { id } = await params
  return gate("/operations/tasks", <TasksPage focusTaskId={id} />)
}
