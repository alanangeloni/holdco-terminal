"use client"

import { useMemo, useRef, useState } from "react"
import Link from "next/link"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, PageHead, Panel, Tag } from "@/components/terminal/kit"
import { ActorBadge, PostBody, relativeTime } from "@/components/ops/ui"
import { api, useOpsChannels, useOpsRoster } from "@/lib/ops/client"
import { OPS_COMPANIES, companyName } from "@/lib/ops/companies"
import type { Actor, Channel, Post, PostKind } from "@/lib/ops/types"
import { POST_KINDS, POST_KIND_LABEL } from "@/lib/ops/labels"

const EMPTY_CHANNELS: Channel[] = []
const EMPTY_POSTS: Post[] = []
const EMPTY_ACTORS: Actor[] = []

const KIND_TONE: Record<PostKind, "neutral" | "info" | "warn" | "up"> = {
  post: "neutral",
  status: "info",
  handoff: "warn",
}

export function CollabPage() {
  const channels = useOpsChannels()
  const roster = useOpsRoster()
  const [active, setActive] = useState<string | null>(null)
  const [body, setBody] = useState("")
  const [kind, setKind] = useState<PostKind>("post")
  const [replyTo, setReplyTo] = useState<Post | null>(null)
  const [taskFrom, setTaskFrom] = useState<Post | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const endRef = useRef<HTMLDivElement | null>(null)

  const list = channels.data?.channels ?? EMPTY_CHANNELS
  const posts = channels.data?.posts ?? EMPTY_POSTS
  const people = roster.data?.actors ?? EMPTY_ACTORS

  const channel = list.find((entry) => entry.id === active) ?? list[0] ?? null
  const mine = useMemo(
    () => posts.filter((post) => post.channelId === channel?.id).sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
    [posts, channel],
  )
  const roots = mine.filter((post) => !post.parentPostId)
  const repliesFor = (id: string) => mine.filter((post) => post.parentPostId === id)

  const refresh = () => channels.refresh()

  const send = async () => {
    if (!body.trim() || !channel) return
    setBusy(true)
    setError(null)
    try {
      await api("/api/ops/collab", {
        method: "POST",
        body: JSON.stringify({
          channelId: channel.id,
          body,
          kind,
          parentPostId: replyTo?.id ?? null,
        }),
      })
      setBody("")
      setReplyTo(null)
      refresh()
      window.setTimeout(() => endRef.current?.scrollIntoView({ block: "end" }), 60)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const createChannel = async (input: { name: string; companyId: string | null; description: string }) => {
    setError(null)
    try {
      await api("/api/ops/collab", { method: "POST", body: JSON.stringify({ action: "channel", ...input }) })
      setCreating(false)
      refresh()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  const actorFor = (id: string | null) => people.find((actor) => actor.id === id) ?? null

  return (
    <div>
      <PageHead
        kicker="Command center"
        title="Channels"
        job="Where the people and the agents talk, hand off, and turn a message into work."
        lede="A holdco channel reaches owners and admins. A company channel reaches that company's team and its agents. Mentions become links to the person, and any post can become a task."
        actions={
          <Button size="sm" variant="outline" onClick={() => setCreating(true)}>
            New channel
          </Button>
        }
      />
      <div className="grid gap-2 p-2 lg:grid-cols-[15rem_minmax(0,1fr)] lg:p-3">
        <Panel title="Channels" bodyClassName="p-0">
          {list.length === 0 ? <Empty>No channel you can reach yet.</Empty> : null}
          {list.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setActive(entry.id)}
              aria-current={channel?.id === entry.id}
              className={cn(
                "block w-full border-b border-border/60 px-2 py-1.5 text-left text-xs last:border-b-0",
                channel?.id === entry.id ? "bg-amber/10 text-amber" : "hover:bg-muted",
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="truncate font-mono text-[11px]">#{entry.name}</span>
                <Tag tone={entry.companyId ? "neutral" : "warn"}>{entry.companyId ? "company" : "holdco"}</Tag>
              </div>
              <div className="truncate font-mono text-[9.5px] text-muted-foreground">
                {entry.companyId ? companyName(entry.companyId) : "Everyone holdco-wide"}
              </div>
              <div className="truncate text-[10px] text-muted-foreground">
                {posts.filter((post) => post.channelId === entry.id).length} posts
              </div>
            </button>
          ))}
        </Panel>

        <div className="grid gap-2">
          <Panel
            title={channel ? `#${channel.name}` : "No channel"}
            sub={channel?.description || undefined}
            action={
              channel ? (
                <Tag tone={channel.companyId ? "neutral" : "warn"}>{channel.companyId ? companyName(channel.companyId) : "Holdco-wide"}</Tag>
              ) : null
            }
          >
            {!channel ? (
              <Empty>Open or join a channel to start.</Empty>
            ) : roots.length === 0 ? (
              <Empty>Nothing posted here yet. The first message can be a status update or a handoff.</Empty>
            ) : (
              <div className="flex max-h-[28rem] flex-col gap-2 overflow-y-auto pr-1">
                {roots.map((post) => {
                  const author = actorFor(post.authorActorId)
                  const replies = repliesFor(post.id)
                  return (
                    <article key={post.id} className="border border-border/70 bg-background p-2">
                      <div className="flex items-start gap-2">
                        <ActorBadge actor={author} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {author ? (
                              <Link href={`/operations/team/${author.id}`} className="text-xs font-medium hover:text-amber">
                                {author.name}
                              </Link>
                            ) : (
                              <span className="text-xs font-medium">Unknown</span>
                            )}
                            {author ? <Tag tone={author.kind === "agent" ? "info" : "warn"}>{author.kind}</Tag> : null}
                            {post.kind !== "post" ? <Tag tone={KIND_TONE[post.kind]}>{POST_KIND_LABEL[post.kind]}</Tag> : null}
                            <span className="font-mono text-[9.5px] text-muted-foreground">{relativeTime(post.createdAt)}</span>
                            {post.taskId ? (
                              <Link href="/operations/tasks" className="font-mono text-[9.5px] text-amber hover:underline">
                                task linked
                              </Link>
                            ) : null}
                          </div>
                          <div className="mt-1">
                            <PostBody body={post.body} />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1">
                            <Button size="xs" variant="ghost" onClick={() => setReplyTo(post)}>
                              Reply
                            </Button>
                            <Button size="xs" variant="ghost" onClick={() => setTaskFrom(post)}>
                              Make a task
                            </Button>
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => {
                                setBody((current) => `${current}${current ? " " : ""}@${author?.name.split(" ").join("-").toLowerCase() ?? "team"} `)
                              }}
                            >
                              Mention
                            </Button>
                          </div>
                          {replies.length ? (
                            <div className="mt-2 grid gap-1.5 border-l border-border pl-2">
                              {replies
                                .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
                                .map((reply) => {
                                  const replyAuthor = actorFor(reply.authorActorId)
                                  return (
                                    <div key={reply.id} className="text-xs">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <ActorBadge actor={replyAuthor} size="xs" />
                                        <span className="font-medium">{replyAuthor?.name ?? "Unknown"}</span>
                                        {reply.kind !== "post" ? <Tag tone={KIND_TONE[reply.kind]}>{POST_KIND_LABEL[reply.kind]}</Tag> : null}
                                        <span className="font-mono text-[9px] text-muted-foreground">{relativeTime(reply.createdAt)}</span>
                                      </div>
                                      <PostBody body={reply.body} />
                                    </div>
                                  )
                                })}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  )
                })}
                <div ref={endRef} />
              </div>
            )}

            {channel ? (
              <div className="mt-2 grid gap-1.5 border-t border-border pt-2">
                {replyTo ? (
                  <div className="flex items-center justify-between border border-amber/40 bg-amber/5 px-2 py-1 font-mono text-[10px] text-amber">
                    <span className="truncate">Replying to {actorFor(replyTo.authorActorId)?.name ?? "someone"}</span>
                    <button type="button" onClick={() => setReplyTo(null)} className="hover:text-foreground">
                      cancel
                    </button>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-1.5">
                  {POST_KINDS.map((entry) => (
                    <button
                      key={entry}
                      type="button"
                      onClick={() => setKind(entry)}
                      aria-pressed={kind === entry}
                      className={cn(
                        "border border-border px-2 py-0.5 font-mono text-[9.5px] tracking-wider uppercase",
                        kind === entry ? "bg-amber text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {POST_KIND_LABEL[entry]}
                    </button>
                  ))}
                  <span className="font-mono text-[9.5px] text-muted-foreground">@ to mention · links to tasks stay on the post</span>
                </div>
                <div className="flex items-end gap-2">
                  <Input
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault()
                        void send()
                      }
                    }}
                    placeholder={channel.companyId ? `Post to #${channel.name}…` : `Post holdco-wide…`}
                    className="h-8 text-xs"
                  />
                  <Button size="sm" disabled={busy || !body.trim()} onClick={() => void send()}>
                    {busy ? "Sending…" : "Send"}
                  </Button>
                </div>
                {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
              </div>
            ) : null}
          </Panel>

          <div className="grid gap-2 lg:grid-cols-2">
            <Panel title="Recent handoffs" sub="Status updates and handoffs across every channel you can reach." bodyClassName="p-0">
              {posts.filter((post) => post.kind !== "post").length === 0 ? (
                <Empty>No handoff or status update yet.</Empty>
              ) : (
                posts
                  .filter((post) => post.kind !== "post")
                  .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
                  .slice(0, 6)
                  .map((post) => {
                    const author = actorFor(post.authorActorId)
                    const owner = list.find((entry) => entry.id === post.channelId)
                    return (
                      <div key={post.id} className="border-b border-border/60 px-2 py-1.5 last:border-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Tag tone={KIND_TONE[post.kind]}>{POST_KIND_LABEL[post.kind]}</Tag>
                          <span className="text-[11px] font-medium">{author?.name ?? "Unknown"}</span>
                          <span className="font-mono text-[9.5px] text-muted-foreground">
                            in #{owner?.name ?? "channel"} · {relativeTime(post.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{post.body}</p>
                      </div>
                    )
                  })
              )}
            </Panel>
            <Panel title="Who is in this space" sub="The roster you can see, with the company each one is on." bodyClassName="p-0">
              {people.length === 0 ? <Empty>Nobody on the roster yet.</Empty> : null}
              {people.slice(0, 12).map((actor) => (
                <div key={actor.id} className="flex items-center justify-between gap-2 border-b border-border/60 px-2 py-1.5 last:border-0">
                  <Link href={`/operations/team/${actor.id}`} className="flex min-w-0 items-center gap-1.5 hover:text-amber">
                    <ActorBadge actor={actor} size="xs" />
                    <span className="truncate text-[11px]">{actor.name}</span>
                  </Link>
                  <span className="truncate font-mono text-[9.5px] text-muted-foreground">
                    {actor.accessRole === "member"
                      ? actor.companyIds.map((id) => companyName(id)).join(", ") || "no company"
                      : "holdco wide"}
                  </span>
                </div>
              ))}
            </Panel>
          </div>
        </div>
      </div>

      {creating ? <ChannelDialog onClose={() => setCreating(false)} onCreate={createChannel} /> : null}
      {taskFrom ? (
        <PostToTaskDialog
          post={taskFrom}
          people={people}
          defaultCompany={channel?.companyId ?? OPS_COMPANIES[0].id}
          onClose={() => setTaskFrom(null)}
          onCreated={() => {
            setTaskFrom(null)
            refresh()
          }}
        />
      ) : null}
    </div>
  )
}

function ChannelDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (input: { name: string; companyId: string | null; description: string }) => void }) {
  const [name, setName] = useState("")
  const [companyId, setCompanyId] = useState<string>("holdco")
  const [description, setDescription] = useState("")
  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-mono text-xs tracking-[0.16em] text-amber uppercase">New channel</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            onCreate({ name, companyId: companyId === "holdco" ? null : companyId, description })
          }}
        >
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Name</span>
            <Input value={name} onChange={(event) => setName(event.target.value)} className="h-8 text-xs" required placeholder="close-room" />
          </label>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Who can read it</span>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="holdco">Holdco-wide (owners and admins)</SelectItem>
                {OPS_COMPANIES.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name} team
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">What it is for</span>
            <Input value={description} onChange={(event) => setDescription(event.target.value)} className="h-8 text-xs" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" size="sm">Open channel</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PostToTaskDialog({
  post,
  people,
  defaultCompany,
  onClose,
  onCreated,
}: {
  post: Post
  people: Actor[]
  defaultCompany: string
  onClose: () => void
  onCreated: () => void
}) {
  const [title, setTitle] = useState(post.body.split("\n")[0].slice(0, 90))
  const [companyId, setCompanyId] = useState(defaultCompany)
  const [assignee, setAssignee] = useState("none")
  const [error, setError] = useState<string | null>(null)

  const create = async () => {
    try {
      await api("/api/ops/collab", {
        method: "POST",
        body: JSON.stringify({
          action: "toTask",
          postId: post.id,
          title,
          companyId,
          assigneeActorId: assignee === "none" ? null : assignee,
        }),
      })
      onCreated()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-mono text-xs tracking-[0.16em] text-amber uppercase">Turn this post into a task</DialogTitle>
        </DialogHeader>
        <div className="grid gap-2">
          <p className="border-l-2 border-border pl-2 text-[11px] text-muted-foreground">{post.body}</p>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Task title</span>
            <Input value={title} onChange={(event) => setTitle(event.target.value)} className="h-8 text-xs" />
          </label>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Company</span>
            <Select value={companyId} onValueChange={setCompanyId}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OPS_COMPANIES.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>
                    {entry.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="grid gap-1">
            <span className="text-[10px] tracking-wider text-amber uppercase">Owner</span>
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Unassigned</SelectItem>
                {people.map((person) => (
                  <SelectItem key={person.id} value={person.id}>
                    {person.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          {error ? <p className="font-mono text-[10px] text-down">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button size="sm" onClick={() => void create()}>Create task</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
