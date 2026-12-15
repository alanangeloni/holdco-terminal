"use client"

/**
 * The desk's open channel.
 *
 * The desk is mounted once by the shell, so a page button, the Ctrl+K command and
 * the global hotkey all reach the same surface by publishing here rather than
 * threading state through the tree. A subscriber reads the last request on mount,
 * which is what lets a page button open the desk on its own question.
 */

export interface BiOpenRequest {
  question: string | null
  /** A counter so asking the same question twice still opens the desk. */
  nonce: number
}

type Listener = (request: BiOpenRequest) => void

const listeners = new Set<Listener>()
let latest: BiOpenRequest = { question: null, nonce: 0 }

export function openBiDesk(question?: string | null) {
  latest = { question: question ?? null, nonce: latest.nonce + 1 }
  for (const listener of listeners) listener(latest)
}

export function subscribeBiDesk(listener: Listener) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function lastBiRequest() {
  return latest
}
