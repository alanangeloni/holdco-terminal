"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { BiEvent, BiMessage, ChartSpec } from "@/lib/bi/types"

/**
 * The desk's client state.
 *
 * It talks to /api/bi/chat, which answers with newline-delimited JSON events. The
 * hook keeps the transcript, the mode the last answer came in, and whether the
 * analyst is thinking, and it survives a remount so opening the desk again picks
 * the conversation back up.
 */

export interface DeskTurn {
  id: string
  role: "user" | "assistant"
  body: string
  events: BiEvent[]
  mode: "model" | "fallback"
  pending?: boolean
  /**
   * The turn was refused at the wall. The desk shows the fixed sentence as a
   * deliberate state rather than a failure, because a refusal is the correct answer
   * to a question about a company the caller may not read.
   */
  refused?: boolean
}

export interface DeskContext {
  path?: string
  companyId?: string | null
  page?: string
}

let seq = 0
function id(prefix: string) {
  seq += 1
  return `${prefix}_${Date.now().toString(36)}_${seq}`
}

export function useBiDesk() {
  const [turns, setTurns] = useState<DeskTurn[]>([])
  const [thinking, setThinking] = useState(false)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [mode, setMode] = useState<"model" | "fallback" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abort = useRef<AbortController | null>(null)

  const reset = useCallback(() => {
    setTurns([])
    setConversationId(null)
    setError(null)
  }, [])

  const load = useCallback(async (id: string) => {
    setError(null)
    try {
      const response = await fetch(`/api/bi/conversations?id=${encodeURIComponent(id)}`, { cache: "no-store" })
      if (!response.ok) throw new Error("That conversation could not be opened.")
      const body = (await response.json()) as { messages: BiMessage[] }
      setConversationId(id)
      setTurns(
        body.messages.map((message) => ({
          id: message.id,
          role: message.role,
          body: message.body,
          events: message.events,
          mode: message.mode,
        })),
      )
      const lastAssistant = [...body.messages].reverse().find((message) => message.role === "assistant")
      if (lastAssistant) setMode(lastAssistant.mode)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That conversation could not be opened.")
    }
  }, [])

  const ask = useCallback(
    async (question: string, context?: DeskContext | null) => {
      const trimmed = question.trim()
      if (!trimmed || thinking) return
      abort.current?.abort()
      const controller = new AbortController()
      abort.current = controller
      setError(null)
      setThinking(true)

      const userTurn: DeskTurn = { id: id("u"), role: "user", body: trimmed, events: [], mode: "fallback" }
      const assistantId = id("a")
      const assistantTurn: DeskTurn = { id: assistantId, role: "assistant", body: "", events: [], mode: "fallback", pending: true }
      setTurns((current) => [...current, userTurn, assistantTurn])

      const patch = (next: (turn: DeskTurn) => DeskTurn) =>
        setTurns((current) => current.map((turn) => (turn.id === assistantId ? next(turn) : turn)))

      try {
        const response = await fetch("/api/bi/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ question: trimmed, conversationId, context: context ?? null }),
          signal: controller.signal,
        })
        if (response.status === 403) {
          // A wall refusal: the fixed sentence, shown as a state, with no chart.
          const detail = (await response.json().catch(() => ({}))) as { error?: string; reason?: string }
          patch((turn) => ({
            ...turn,
            pending: false,
            refused: true,
            body: typeof detail.error === "string" ? detail.error : "That request is outside your access.",
          }))
          return
        }
        if (!response.ok || !response.body) {
          const detail = await response.json().catch(() => ({}))
          throw new Error(typeof (detail as { error?: string }).error === "string" ? (detail as { error: string }).error : `The analyst answered ${response.status}.`)
        }

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ""
        const text: string[] = []
        const events: BiEvent[] = []
        let resolvedMode: "model" | "fallback" = "fallback"

        const handle = (event: BiEvent) => {
          events.push(event)
          if (event.type === "meta") {
            resolvedMode = event.mode
            if (event.conversationId) setConversationId(event.conversationId)
            setMode(event.mode)
            patch((turn) => ({ ...turn, mode: event.mode }))
          } else if (event.type === "text") {
            text.push(event.text)
            patch((turn) => ({ ...turn, body: text.join(" ") }))
          } else if (event.type === "error") {
            // A stream-level error is rendered inside the turn that carried it.
            patch((turn) => ({ ...turn, body: turn.body || event.message }))
          }
        }

        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const lines = buffer.split("\n")
          buffer = lines.pop() ?? ""
          for (const line of lines) {
            if (!line.trim()) continue
            try {
              handle(JSON.parse(line) as BiEvent)
            } catch {
              // A malformed line is skipped rather than killing the stream.
            }
          }
        }
        if (buffer.trim()) {
          try {
            handle(JSON.parse(buffer) as BiEvent)
          } catch {
            // ignore
          }
        }

        patch((turn) => ({ ...turn, pending: false, body: text.join(" "), events, mode: resolvedMode }))
      } catch (problem) {
        if ((problem as Error).name === "AbortError") {
          patch((turn) => ({ ...turn, pending: false, body: turn.body || "Stopped." }))
          return
        }
        const message = problem instanceof Error ? problem.message : "The analyst failed."
        // The failure belongs to this turn, so it is shown once, where the answer
        // would have been, rather than in a second strip below it.
        patch((turn) => ({
          ...turn,
          pending: false,
          body: turn.body || message,
          events: [...turn.events, { type: "error", message }],
        }))
      } finally {
        setThinking(false)
      }
    },
    [conversationId, thinking],
  )

  const stop = useCallback(() => {
    abort.current?.abort()
  }, [])

  useEffect(() => () => abort.current?.abort(), [])

  return { turns, thinking, mode, conversationId, error, ask, stop, reset, load }
}

/** Charts carried by one assistant turn, so the desk can render them in order. */
export function chartsOf(turn: DeskTurn): ChartSpec[] {
  return turn.events.flatMap((event) => (event.type === "chart" ? [event.chart] : []))
}
