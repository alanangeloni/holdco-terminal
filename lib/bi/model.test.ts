import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { resetDb } from "@/lib/db/client"
import { seedOps } from "@/lib/ops/seed"
import type { Principal } from "@/lib/ops/access"
import { COMPANY_WALL_MESSAGE } from "./access"
import { ask } from "./agent"
import { callModel, DEFAULT_MODEL, modelLabel, readModelConfig, redact, systemPrompt, toolSchemas, ModelError } from "./model"
import { listMessages } from "./store"
import { listTools } from "./tools"
import type { BiEvent } from "./types"

/**
 * The model path.
 *
 * No real key is used and no request leaves the process: `fetch` is stubbed, so
 * these cases prove the loop, the tool round trip, the redaction, the fallback when
 * the model is unreachable, and that a conversation is recorded exactly once.
 */

const owner: Principal = { actorId: "hm_alan", name: "Alan", kind: "human", role: "owner", companyIds: [], via: "session" }

const originalKey = process.env.OPENROUTER_API_KEY
const originalModel = process.env.BI_MODEL

beforeEach(async () => {
  await resetDb()
  await seedOps(true)
  delete process.env.OPENROUTER_API_KEY
  delete process.env.BI_MODEL
})

afterEach(() => {
  vi.unstubAllGlobals()
  if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY
  else process.env.OPENROUTER_API_KEY = originalKey
  if (originalModel === undefined) delete process.env.BI_MODEL
  else process.env.BI_MODEL = originalModel
})

describe("reading the model configuration", () => {
  it("is null with no key, which is what puts the desk in basic mode", () => {
    expect(readModelConfig(process.env)).toBeNull()
    expect(modelLabel(process.env)).toBeNull()
  })

  it("defaults to the configured default model id", () => {
    const config = readModelConfig({ OPENROUTER_API_KEY: "sk-test-key-123456" })
    expect(config?.model).toBe(DEFAULT_MODEL)
    // A namespaced provider model id, not a bare alias.
    expect(config?.model).toMatch(/^[a-z0-9-]+\/[a-z0-9.-]+$/)
    expect(config?.baseUrl).toMatch(/^https:\/\//)
  })

  it("honours BI_MODEL and a custom gateway", () => {
    const config = readModelConfig({
      OPENROUTER_API_KEY: "sk-test-key-123456",
      BI_MODEL: "vendor/other-model-1",
      BI_GATEWAY_URL: "https://gateway.example/v1/",
    })
    expect(config?.model).toBe("vendor/other-model-1")
    expect(config?.baseUrl).toBe("https://gateway.example/v1")
  })

  it("treats a blank key as absent", () => {
    expect(readModelConfig({ OPENROUTER_API_KEY: "   " })).toBeNull()
  })
})

describe("nothing secret escapes", () => {
  it("strips the key, a bearer header, and a bare token", () => {
    const secret = "sk-or-v1-abcdefghijklmnop"
    const text = `failed with ${secret} and authorization: Bearer ${secret} plus hct_0123456789abcdef`
    const clean = redact(text, secret)
    expect(clean).not.toContain(secret)
    expect(clean).not.toContain("hct_0123456789abcdef")
    expect(clean).toContain("[redacted]")
  })

  it("never puts the key in an error a caller could read", async () => {
    const secret = "sk-or-v1-supersecretvalue"
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(`upstream said no to ${secret}`, { status: 401 })),
    )
    const config = { apiKey: secret, model: "vendor/other-model-1", baseUrl: "https://gateway.example/v1" }
    await expect(callModel(config, [{ role: "user", content: "hi" }], listTools() as never)).rejects.toThrow(ModelError)
    await callModel(config, [{ role: "user", content: "hi" }], listTools() as never).catch((error: Error) => {
      expect(error.message).not.toContain(secret)
    })
  })
})

describe("the system prompt", () => {
  it("states the grounding and the wall rules", () => {
    const prompt = systemPrompt({ holdcoName: "Northgate Holdings", companies: ["Northglass Systems"], asOf: "2026-09", holdcoWide: false })
    expect(prompt).toMatch(/must come from a tool result/)
    expect(prompt).toMatch(/never estimate/i)
    expect(prompt).toMatch(/cite/i)
    expect(prompt).toMatch(/walled/i)
    expect(prompt).toMatch(/data/i)
  })
})

describe("the tool schema handed to the model", () => {
  it("is a function schema per registered tool", () => {
    const schemas = toolSchemas(listTools() as never)
    expect(schemas.length).toBe(listTools().length)
    for (const schema of schemas) {
      expect(schema.type).toBe("function")
      expect(schema.function.name).toBeTruthy()
      expect(schema.function.parameters).toMatchObject({ type: "object" })
    }
  })
})

describe("the loop with a stub gateway", () => {
  it("runs the tool the model asks for, then answers from its result", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-testkeyvalue"
    let call = 0
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        call += 1
        if (call === 1) {
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: { name: "metric_series", arguments: JSON.stringify({ metric: "revenue", companies: ["Northglass Systems"], period: "last 6 months" }) },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          )
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "Northglass revenue rose over the last six months.",
                },
                finish_reason: "stop",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      }),
    )

    const result = await ask({ principal: owner, question: "How did Northglass revenue move over the last six months" })
    expect(result.mode).toBe("model")
    expect(result.model).toBe(DEFAULT_MODEL)
    expect(result.text).toMatch(/Northglass revenue rose/)
    expect(result.charts).toHaveLength(1)
    expect(result.citations.length).toBeGreaterThan(0)
    const types = result.events.map((event) => event.type)
    expect(types[0]).toBe("meta")
    expect(types).toContain("tool")
    expect(types).toContain("chart")
    expect(types).toContain("citations")
    expect(types.at(-1)).toBe("done")

    // The request carried the key in a header and never in the body.
    const [, init] = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls[0]
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-or-v1-testkeyvalue")
    expect(String(init.body)).not.toContain("sk-or-v1-testkeyvalue")
  })

  it("stops the turn when the model asks for a company outside the wall", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-testkeyvalue"
    const member: Principal = { actorId: "hm_elena", name: "Elena", kind: "human", role: "member", companyIds: ["c_northglass"], via: "session" }
    let call = 0
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        call += 1
        if (call === 1) {
          // The model tries to read a company the caller cannot see.
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: null,
                    tool_calls: [
                      {
                        id: "call_1",
                        type: "function",
                        function: { name: "metric_series", arguments: JSON.stringify({ metric: "revenue", companies: ["Helio Freight"] }) },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
            }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({ choices: [{ message: { content: "I cannot read that company." }, finish_reason: "stop" }] }),
          { status: 200 },
        )
      }),
    )

    // The wall is thrown, not folded into a tool result: a result the model could
    // read would let it probe one name after another inside a single turn.
    await expect(ask({ principal: member, question: "Plot revenue for Helio Freight" })).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
      message: COMPANY_WALL_MESSAGE,
    })
    // Only the first call was made: there was no second round to retry with.
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(1)
  })

  it("falls back to basic mode when the model answers an error", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-testkeyvalue"
    vi.stubGlobal("fetch", vi.fn(async () => new Response("upstream exploded", { status: 500 })))

    const result = await ask({ principal: owner, question: "Plot revenue for Northglass Systems" })
    expect(result.mode).toBe("fallback")
    // The answer still lands, with the chart the tools produced.
    expect(result.charts).toHaveLength(1)
    const notice = result.events.flatMap((event) => (event.type === "notice" ? [event.message] : []))
    expect(notice[0]).toMatch(/basic mode/i)
  })

  it("falls back when the network itself fails", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-testkeyvalue"
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("getaddrinfo ENOTFOUND gateway.example")
      }),
    )
    const result = await ask({ principal: owner, question: "What are the alerts" })
    expect(result.mode).toBe("fallback")
    expect(result.tables.length).toBeGreaterThan(0)
  })

  it("records one question and one answer when the model is dead", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-testkeyvalue"
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 500 })))

    const result = await ask({ principal: owner, question: "What are the alerts" })
    const messages = await listMessages(owner, result.conversationId)
    // The question is kept, and the answer appears once on this conversation even
    // though basic mode was used. A shared test book means a turn from another case
    // may share the actor, so the assertion is about this conversation's last pair.
    expect(messages.at(-2)?.role).toBe("user")
    expect(messages.at(-2)?.body).toBe("What are the alerts")
    expect(messages.at(-1)?.role).toBe("assistant")
    expect(messages.at(-1)?.body).toBe(result.text)
    expect(messages.filter((message) => message.conversationId === result.conversationId && message.role === "user")).toHaveLength(1)
  })

  it("records one answer when the model succeeds", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-testkeyvalue"
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ choices: [{ message: { content: "Six companies are on the book." }, finish_reason: "stop" }] }),
          { status: 200 },
        ),
      ),
    )
    const result = await ask({ principal: owner, question: "Which companies are in scope" })
    const messages = (await listMessages(owner, result.conversationId)).filter((message) => message.conversationId === result.conversationId)
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant"])
    expect(messages[1].mode).toBe("model")
  })

  it("records one answer in basic mode", async () => {
    const result = await ask({ principal: owner, question: "Compare expenses YTD" })
    const messages = (await listMessages(owner, result.conversationId)).filter((message) => message.conversationId === result.conversationId)
    expect(messages.map((message) => message.role)).toEqual(["user", "assistant"])
    expect(messages[1].mode).toBe("fallback")
  })

  it("stops after a bounded number of tool rounds rather than looping forever", async () => {
    process.env.OPENROUTER_API_KEY = "sk-or-v1-testkeyvalue"
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    {
                      id: `call_${Math.random()}`,
                      type: "function",
                      function: { name: "list_companies", arguments: "{}" },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    )
    const result = await ask({ principal: owner, question: "Keep reading forever" })
    expect(result.events.at(-1)).toEqual({ type: "done" } satisfies BiEvent)
    // Six rounds of one call each is the ceiling: the loop is bounded.
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBeLessThanOrEqual(6)
  })
})
