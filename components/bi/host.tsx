"use client"

import { useEffect, useState } from "react"
import { BiDesk } from "@/components/bi/desk"
import { lastBiRequest, subscribeBiDesk } from "@/components/bi/open"

/**
 * Mounts the desk once for the session, so the global hotkey, the Ctrl+K entry,
 * and every "Ask BI" button all open the same conversation.
 */
export function BiDeskHost() {
  const [request, setRequest] = useState<{ question: string | null; nonce: number }>({ question: null, nonce: 0 })
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const unsubscribe = subscribeBiDesk((next) => {
      setRequest(next)
      setOpen(true)
    })
    // A button pressed before this mounted still opens the desk with its question.
    const timer = window.setTimeout(() => {
      const latest = lastBiRequest()
      if (latest.nonce > 0) {
        setRequest(latest)
        setOpen(true)
      }
    }, 0)
    const onKey = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      // Ctrl/Cmd + Shift + B opens the analyst from anywhere in the terminal.
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && key === "b") {
        event.preventDefault()
        setRequest((current) => ({ question: null, nonce: current.nonce + 1 }))
        setOpen(true)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
      window.removeEventListener("keydown", onKey)
    }
  }, [])

  if (!open) return null
  return <BiDesk key={request.nonce} initialQuestion={request.question} onClose={() => setOpen(false)} />
}
