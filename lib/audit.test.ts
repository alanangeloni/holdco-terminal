import { describe, expect, it } from "vitest"
import { planAudit } from "./store"
import { seed } from "./seed"

/**
 * The audit log has to be readable, so the sentences are pinned by name.
 *
 * The first implementation produced "Removed delete statement." — the verb
 * doubled, the row unnamed — because it used the action name as the sentence
 * subject. These cases are the ones that actually appear in the app, and each one
 * asserts the whole sentence rather than a substring, so a regression in either
 * the verb or the noun fails here.
 */
const book = seed()

describe("the audit line for every desk action", () => {
  it("names the row on a delete, using the row's own label", () => {
    // The row still exists in the pre-write state the planner is handed.
    const plan = planAudit("deleteWork", ["wk_1"], book)
    expect(plan.kind).toBe("delete")
    expect(plan.rowId).toBe("wk_1")
    expect(plan.summary).toBe("Removed “Renew Civic Sites expansion”.")
  })

  it("never repeats the verb, and names the kind of record when the row is gone", () => {
    const plan = planAudit("deleteStatement", ["st_missing"], book)
    expect(plan.summary).toBe("Removed a statement month.")
    expect(plan.summary.toLowerCase()).not.toContain("delete")
  })

  it("reads correctly for a delete of each collection that has a delete", () => {
    const cases: [string, string][] = [
      ["deleteCustomer", "Removed"],
      ["deleteInvoice", "Removed"],
      ["deleteVendor", "Removed"],
      ["deleteBill", "Removed"],
      ["deleteDeal", "Removed"],
      ["deleteAsset", "Removed"],
      ["deleteMeeting", "Removed"],
      ["deleteDocument", "Removed"],
      ["deleteRoutine", "Removed"],
      ["deleteCandidate", "Removed"],
      ["deleteScenario", "Removed"],
      ["deleteKpiDef", "Removed"],
    ]
    for (const [action, verb] of cases) {
      const plan = planAudit(action, ["nope_missing"], book)
      expect(plan.summary.startsWith(`${verb} `), action).toBe(true)
      expect(plan.summary, action).not.toMatch(/delete/i)
      expect(plan.summary, action).not.toMatch(/Added|Updated/)
    }
  })

  it("names an added row from its own title", () => {
    const plan = planAudit("addWork", [{ title: "Renew Civic Sites expansion" }], book)
    expect(plan.kind).toBe("create")
    expect(plan.summary).toBe("Added “Renew Civic Sites expansion”.")
  })

  it("uses the write's own verb where add and update are wrong", () => {
    expect(planAudit("moveWork", ["wk_1", "done"], book).summary).toBe("Moved “Renew Civic Sites expansion”.")
    expect(planAudit("completeRoutine", ["rtn_bank_tie"], book).summary).toBe("Ran “Bank balances tie to the cash line”.")
    // Signing a close signs the close, not the person: the period is the subject.
    expect(planAudit("signClose", ["2026-09", "Elena Voss"], book).summary).toBe("Signed the close.")
  })

  it("counts rows on an import rather than naming one", () => {
    const plan = planAudit("importRows", ["work", [{ title: "a" }, { title: "b" }, { title: "c" }]], book)
    expect(plan.kind).toBe("import")
    expect(plan.summary).toBe("Imported 3 work items from CSV.")
  })

  it("says a generic update without inventing a row name", () => {
    const plan = planAudit("updateCapital", [{ deployableCash: 1 }], book)
    expect(plan.summary).toBe("Updated the capital call.")
  })

  it("produces a sentence with a capital letter and a full stop for every action", () => {
    const actions = [
      "addHoldco",
      "updateHoldco",
      "deleteHoldco",
      "addCompany",
      "updateCompany",
      "addCustomer",
      "updateCustomer",
      "addInvoice",
      "addVendor",
      "addBill",
      "addDeal",
      "addBank",
      "addAsset",
      "addPerson",
      "addRole",
      "addWork",
      "addPage",
      "addKpi",
      "addObjective",
      "addEvent",
      "addRisk",
      "addCap",
      "addPost",
      "addAsk",
      "addIdea",
      "saveMemo",
      "toggleCheck",
      "draftMonth",
      "addMeeting",
      "addDocument",
      "addKpiDef",
      "setBudget",
      "addScenario",
      "addCandidate",
      "addRoutine",
      "saveView",
    ]
    for (const action of actions) {
      const plan = planAudit(action, [{ name: "Something" }], book)
      expect(plan.summary, action).toMatch(/^[A-Z].*\.$/)
      expect(plan.summary.length, action).toBeGreaterThan(6)
      // No action name ever leaks into the sentence as a word.
      expect(plan.summary, action).not.toMatch(/[a-z][A-Z]/)
    }
  })
})
