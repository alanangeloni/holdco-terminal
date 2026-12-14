import { badRequest } from "@/lib/ops/access"
import { readJson, route } from "@/lib/ops/handler"
import { parsePostKind, parseTaskInput } from "@/lib/ops/parse"
import { createChannel, createPost, linkTaskToPost, listChannels, listPosts, postToTask } from "@/lib/ops/repo"

export const GET = route(async ({ principal, request }) => {
  const url = new URL(request.url)
  const channel = url.searchParams.get("channel") ?? undefined
  const since = url.searchParams.get("since")
  const channels = await listChannels(principal)
  const posts = await listPosts(principal, { channelId: channel, since, limit: 200 })
  return { channels, posts }
})

export const POST = route(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  if (body.action === "channel") {
    return {
      channel: await createChannel(principal, {
        name: typeof body.name === "string" ? body.name : undefined,
        companyId: body.companyId === null ? null : typeof body.companyId === "string" ? body.companyId : undefined,
        description: typeof body.description === "string" ? body.description : undefined,
      }),
    }
  }
  if (body.action === "toTask") {
    const postId = String(body.postId ?? "")
    if (!postId) throw badRequest("Which post?")
    return { task: await postToTask(principal, postId, parseTaskInput(body)) }
  }
  if (body.action === "linkTask") {
    return { post: await linkTaskToPost(principal, String(body.postId ?? ""), String(body.taskId ?? "")) }
  }
  return {
    post: await createPost(principal, {
      channelId: typeof body.channelId === "string" ? body.channelId : undefined,
      channelSlug: typeof body.channelSlug === "string" ? body.channelSlug : undefined,
      body: typeof body.body === "string" ? body.body : undefined,
      kind: parsePostKind(body.kind),
      parentPostId: typeof body.parentPostId === "string" ? body.parentPostId : null,
      taskId: typeof body.taskId === "string" ? body.taskId : null,
    }),
  }
})

export const dynamic = "force-dynamic"
