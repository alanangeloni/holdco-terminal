import { agentRoute, query, readJson } from "@/lib/ops/handler"
import { parsePostKind } from "@/lib/ops/parse"
import { badRequest } from "@/lib/ops/access"
import { createPost, getChannel, listChannels, listPosts, postToTask } from "@/lib/ops/repo"

/**
 * Poll with `?since=<cursor>` from the previous response. The cursor is the server
 * clock taken before the read, so a slow agent cannot skip a post written mid-request.
 */
export const GET = agentRoute(async ({ principal, request }) => {
  const since = query(request, "since")
  const channel = query(request, "channel")
  if (channel) await getChannel(principal, channel)
  const cursor = new Date()
  const channels = await listChannels(principal)
  const posts = await listPosts(principal, { channelId: channel ?? undefined, since, limit: 200 })
  return { channels, posts, cursor: cursor.toISOString() }
})

export const POST = agentRoute(async ({ principal, request }) => {
  const body = await readJson<Record<string, unknown>>(request)
  if (body.action === "toTask") {
    const postId = String(body.postId ?? "")
    if (!postId) throw badRequest("Which post?")
    return { task: await postToTask(principal, postId, { title: typeof body.title === "string" ? body.title : undefined }) }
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
