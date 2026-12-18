import { describe, expect, it } from "vitest"
import {
  addEntity,
  apexId,
  archiveEntity,
  childEntities,
  effectiveFrom,
  effectivePct,
  methodForPct,
  pathFromApex,
  rollUp,
  seedStructure,
  subtreeIds,
  tierOf,
  updateEntity,
  updateFlows,
  validateStructure,
  wouldCycle,
} from "./hierarchy"
import { seed } from "./seed"
import type { Book, CorporateStructure } from "./types"

/**
 * The roll-up math.
 *
 * These cases are the reason the screen can be trusted. The important ones are not
 * "the number is what I typed" but the identities that must hold whatever the tree
 * looks like:
 *
 *  - effective ownership multiplies down a path and never depends on the order;
 *  - consolidated net income minus minority interest equals the owner's pro-rata
 *    share, at every node and at every depth;
 *  - a consolidated revenue line includes a controlled subsidiary at 100% and an
 *    equity-method investee at 0%;
 *  - an entity's own figures enter its consolidated total exactly once.
 *
 * A three-tier fixture is built by hand so the expected numbers are arithmetic a
 * reader can check, and then the seeded structure is checked against the same
 * identities so a change to the seed cannot quietly break the roll-up.
 */

/* ------------------------------------------------------------------ */
/* A three-tier fixture with numbers chosen to be checkable             */
/* ------------------------------------------------------------------ */

/**
 * Apex 100% → Sub 80% → Opco 75%, plus a 50% equity-method side stake.
 *
 * Effective ownership of the opco from the apex is 100% × 80% × 75% = 60%.
 * Consolidated revenue at the apex is the apex's own + the sub's own + the opco's
 * whole revenue (not 60% of it), because both hops are majority control.
 */
function fixture(): { structure: CorporateStructure; book: Book } {
  const base = seed()
  const structure: CorporateStructure = {
    entities: [
      { id: "e_apex", name: "Apex", code: "APX", entityType: "APEX_HOLDCO", jurisdiction: "Delaware C-Corp", companyId: null, intercompanyNote: "", financials: { revenue: 1_000, netIncome: 100, cash: 500, debt: 0, receivables: 0 } },
      { id: "e_sub", name: "Sub", code: "SUB", entityType: "SUB_HOLDCO", jurisdiction: "Delaware LLC", companyId: null, intercompanyNote: "", financials: { revenue: 2_000, netIncome: 200, cash: 800, debt: 100, receivables: 50 } },
      { id: "e_opco", name: "Opco", code: "OPC", entityType: "OPERATING_CO", jurisdiction: "Texas LLC", companyId: null, intercompanyNote: "", financials: { revenue: 4_000, netIncome: 400, cash: 1_600, debt: 200, receivables: 100 } },
      { id: "e_stake", name: "Stake", code: "STK", entityType: "SPV", jurisdiction: "Delaware LLC", companyId: null, intercompanyNote: "", financials: { revenue: 9_000, netIncome: 900, cash: 3_000, debt: 0, receivables: 0 } },
    ],
    edges: [
      { id: "x1", parentId: "e_apex", childId: "e_sub", ownershipPct: 80, votingPct: 80, consolidationMethod: "FULL", managementFeeAnnual: 0, dividendUpstreamAnnual: 0, intercompanyLoanBalance: 0 },
      { id: "x2", parentId: "e_sub", childId: "e_opco", ownershipPct: 75, votingPct: 75, consolidationMethod: "FULL", managementFeeAnnual: 0, dividendUpstreamAnnual: 0, intercompanyLoanBalance: 0 },
      { id: "x3", parentId: "e_apex", childId: "e_stake", ownershipPct: 50, votingPct: 50, consolidationMethod: "EQUITY_METHOD", managementFeeAnnual: 0, dividendUpstreamAnnual: 0, intercompanyLoanBalance: 0 },
    ],
  }
  return { structure, book: base }
}

describe("effective ownership multiplies down a path", () => {
  it("reads 60% through a three-tier 100 / 80 / 75 chain", () => {
    const { structure } = fixture()
    expect(effectivePct(structure, "e_apex")).toBe(100)
    expect(effectivePct(structure, "e_sub")).toBeCloseTo(80, 10)
    expect(effectivePct(structure, "e_opco")).toBeCloseTo(60, 10)
    // From the sub, the opco is 75%; the apex is not on its own path.
    expect(effectiveFrom(structure, "e_sub", "e_opco")).toBeCloseTo(75, 10)
    expect(effectiveFrom(structure, "e_apex", "e_opco")).toBeCloseTo(60, 10)
    // A node is 100% of itself, and an unrelated node is 0%.
    expect(effectiveFrom(structure, "e_opco", "e_opco")).toBe(100)
    expect(effectiveFrom(structure, "e_opco", "e_apex")).toBe(0)
  })

  it("does not depend on the order the edges were written in", () => {
    const { structure } = fixture()
    const shuffled: CorporateStructure = { entities: structure.entities, edges: [...structure.edges].reverse() }
    expect(effectivePct(shuffled, "e_opco")).toBeCloseTo(effectivePct(structure, "e_opco"), 10)
  })

  it("reports the tier of every node from the apex", () => {
    const { structure } = fixture()
    expect(tierOf(structure, "e_apex")).toBe(0)
    expect(tierOf(structure, "e_sub")).toBe(1)
    expect(tierOf(structure, "e_opco")).toBe(2)
    expect(tierOf(structure, "e_stake")).toBe(1)
    expect(pathFromApex(structure, "e_opco")).toEqual(["e_apex", "e_sub", "e_opco"])
  })

  it("multiplies a four-tier chain correctly", () => {
    const { structure } = fixture()
    const deep = addEntity(structure, {
      name: "Deep Co",
      code: "DPC",
      entityType: "OPERATING_CO",
      jurisdiction: "Delaware LLC",
      parentId: "e_opco",
      ownershipPct: 50,
      votingPct: 50,
    })
    const added = deep.entities[deep.entities.length - 1]
    // 100% x 80% x 75% x 50% = 30%
    expect(effectivePct(deep, added.id)).toBeCloseTo(30, 10)
    expect(tierOf(deep, added.id)).toBe(3)
  })
})

describe("the consolidation method follows the percentage", () => {
  it("consolidates above 50, uses equity at 20-50, and cost below 20", () => {
    expect(methodForPct(100)).toBe("FULL")
    expect(methodForPct(50.01)).toBe("FULL")
    expect(methodForPct(50)).toBe("EQUITY_METHOD")
    expect(methodForPct(35)).toBe("EQUITY_METHOD")
    expect(methodForPct(20)).toBe("EQUITY_METHOD")
    expect(methodForPct(19.99)).toBe("COST")
    expect(methodForPct(0)).toBe("COST")
  })
})

describe("consolidated, pro-rata, and minority interest", () => {
  it("consolidates a controlled subsidiary at 100%, not at the ownership percentage", () => {
    const { structure, book } = fixture()
    const rollup = rollUp(structure, book, book.asOf)
    const apex = rollup.byId.get("e_apex")!
    // Own 1,000 + sub's own 2,000 + opco's whole 4,000. The 80% and 75% hops do not
    // scale revenue: control means all of it, with the minority stripped from income.
    expect(apex.consolidated.revenue).toBe(7_000)
    expect(apex.consolidated.cash).toBe(500 + 800 + 1_600)
    expect(apex.consolidated.debt).toBe(100 + 200)
  })

  it("leaves an equity-method investee's revenue out of consolidated revenue", () => {
    const { structure, book } = fixture()
    const rollup = rollUp(structure, book, book.asOf)
    const apex = rollup.byId.get("e_apex")!
    // The 9,000-revenue stake is 50% owned by the equity method. If it were
    // consolidated the total would be 16,000; it must not be.
    expect(apex.consolidated.revenue).toBe(7_000)
    // Its share of the stake's net income does enter: 50% of 900 = 450.
    // 100 + 200 + 400 + 450 = 1,150.
    expect(apex.consolidated.netIncome).toBe(1_150)
  })

  it("strips nested minority interest out of consolidated net income", () => {
    const { structure, book } = fixture()
    const rollup = rollUp(structure, book, book.asOf)
    const sub = rollup.byId.get("e_sub")!
    const apex = rollup.byId.get("e_apex")!
    // At the sub: 200 own + 400 from the opco = 600 consolidated. The opco's 25%
    // minority takes 25% of 400 = 100, so 500 is attributable to the sub's owners.
    expect(sub.consolidated.netIncome).toBe(600)
    expect(sub.nci).toBe(100)
    expect(sub.attributable).toBe(500)
    // At the apex: 100 own + 200 + 400 + 450 equity share = 1,150 consolidated.
    // The opco minority is 100. The sub's 20% minority takes 20% of the sub's
    // attributable 500 = 100. NCI is 200 in total.
    expect(apex.consolidated.netIncome).toBe(1_150)
    expect(apex.nci).toBe(200)
    expect(apex.attributable).toBe(950)
  })

  it("makes consolidated less NCI equal the owner's pro-rata share, at every node", () => {
    const { structure, book } = fixture()
    const rollup = rollUp(structure, book, book.asOf)
    for (const node of rollup.nodes) {
      // The identity the screen's two bases rest on: what the group reports, less
      // the slice that belongs to minorities, is exactly what the owner owns.
      expect(node.attributable, node.code).toBeCloseTo(node.owner.netIncome, 0)
    }
  })

  it("counts each entity's own figures exactly once in its consolidated total", () => {
    const { structure, book } = fixture()
    const rollup = rollUp(structure, book, book.asOf)
    // The apex's revenue is the sum of the three consolidated entities' own
    // revenue, with no entity counted twice and the equity stake excluded.
    const included = ["e_apex", "e_sub", "e_opco"].map((id) => rollup.byId.get(id)!.own.revenue)
    expect(rollup.byId.get("e_apex")!.consolidated.revenue).toBe(included.reduce((sum, value) => sum + value, 0))
  })

  it("does not scale the owner's revenue by the minority, and does scale by effective ownership", () => {
    const { structure, book } = fixture()
    const rollup = rollUp(structure, book, book.asOf)
    const apex = rollup.byId.get("e_apex")!
    // Own 1,000 at 100% + sub 2,000 at 80% + opco 4,000 at 60% + stake 9,000 at 50%.
    expect(apex.owner.revenue).toBeCloseTo(1_000 + 2_000 * 0.8 + 4_000 * 0.6 + 9_000 * 0.5, 0)
    expect(apex.owner.cash).toBeCloseTo(500 + 800 * 0.8 + 1_600 * 0.6 + 3_000 * 0.5, 0)
  })
})

/* ------------------------------------------------------------------ */
/* The seeded structure                                                */
/* ------------------------------------------------------------------ */

describe("the structure the book ships with", () => {
  const book = seed()

  it("is a valid tree with one apex and every entity reachable", () => {
    expect(validateStructure(seedStructure())).toEqual([])
    expect(apexId(seedStructure())).toBe("ent_apex")
    expect(subtreeIds(seedStructure(), "ent_apex")).toHaveLength(seedStructure().entities.length)
  })

  it("has one apex, two sub-holdcos, six operating companies and one SPV", () => {
    const types = seedStructure().entities.map((entity) => entity.entityType)
    expect(types.filter((type) => type === "APEX_HOLDCO")).toHaveLength(1)
    expect(types.filter((type) => type === "SUB_HOLDCO")).toHaveLength(2)
    expect(types.filter((type) => type === "OPERATING_CO")).toHaveLength(6)
    expect(types.filter((type) => type === "SPV")).toHaveLength(1)
  })

  it("links every operating company to a company that exists on the book", () => {
    const ids = new Set(book.companies.map((company) => company.id))
    for (const entity of seedStructure().entities) {
      if (entity.companyId) expect(ids.has(entity.companyId), entity.name).toBe(true)
    }
  })

  it("puts the two sub-holdcos under one apex, and each subsidiary under exactly one sub", () => {
    const subs = childEntities(seedStructure(), "ent_apex")
    expect(subs.map((row) => row.entity.code).sort()).toEqual(["DIG", "IND"])
    for (const sub of subs) {
      const children = childEntities(seedStructure(), sub.entity.id)
      expect(children.length).toBeGreaterThan(0)
      for (const child of children) expect(child.edge.parentId).toBe(sub.entity.id)
    }
  })

  it("carries a partial stake at both levels, so minority interest is visible", () => {
    const dig = seedStructure().edges.find((row) => row.childId === "ent_dig")!
    expect(dig.ownershipPct).toBe(85)
    const helio = seedStructure().edges.find((row) => row.childId === "ent_helio")!
    expect(helio.ownershipPct).toBe(80)
    const lumen = seedStructure().edges.find((row) => row.childId === "ent_lumen")!
    expect(lumen.ownershipPct).toBe(70)
  })

  it("computes Atlas's effective ownership as 85% x 35% = 29.75%", () => {
    expect(effectivePct(seedStructure(), "ent_atlas")).toBeCloseTo(29.75, 10)
    // Northglass under the 85%-owned Digital sub is 85%, not 100%.
    expect(effectivePct(seedStructure(), "ent_northglass")).toBeCloseTo(85, 10)
  })

  it("never changes a company's own figures", () => {
    // The structure reads the book. Nothing in it is allowed to move a statement.
    const fresh = seed()
    for (const company of fresh.companies) {
      const before = fresh.statements.filter((row) => row.companyId === company.id)
      const after = book.statements.filter((row) => row.companyId === company.id)
      expect(after).toEqual(before)
    }
  })

  it("keeps the same identity at every node of the real structure", () => {
    const rollup = rollUp(seedStructure(), book, book.asOf)
    for (const node of rollup.nodes) {
      // A cent of rounding is allowed; a different number is not.
      expect(Math.abs(node.attributable - node.owner.netIncome), node.code).toBeLessThanOrEqual(1)
    }
  })

  it("keeps Atlas out of consolidated revenue and inside consolidated net income", () => {
    const rollup = rollUp(seedStructure(), book, book.asOf)
    const apex = rollup.byId.get("ent_apex")!
    const atlas = rollup.byId.get("ent_atlas")!
    const revenueOfOthers = rollup.nodes
      .filter((node) => node.id !== "ent_atlas")
      .reduce((sum, node) => sum + node.own.revenue, 0)
    expect(apex.consolidated.revenue).toBe(revenueOfOthers)
    expect(atlas.own.revenue).toBeGreaterThan(0)
    // Its 29.75% share of Atlas's net income is inside the apex's consolidated net
    // income, which is what the equity method does.
    expect(apex.consolidated.netIncome).toBeGreaterThan(0)
  })

  it("reports a positive minority interest at the apex", () => {
    const rollup = rollUp(seedStructure(), book, book.asOf)
    // Two partial stakes at the sub level and two at the operating level, so NCI
    // is not zero unless the companies all lost money.
    expect(rollup.byId.get("ent_apex")!.nci).not.toBe(0)
  })

  it("sums declared intercompany flows only where both ends are inside the subtree", () => {
    const rollup = rollUp(seedStructure(), book, book.asOf)
    const ind = rollup.byId.get("ent_ind")!
    const apex = rollup.byId.get("ent_apex")!
    // The Industrial sub's three fees are internal to it, so all three eliminate.
    expect(ind.eliminated.managementFeeAnnual).toBe(96_000 + 72_000 + 36_000)
    expect(ind.eliminated.internalEdges).toBe(3)
    // At the apex the same three are internal, plus the Digital group's two fees.
    expect(apex.eliminated.managementFeeAnnual).toBe(96_000 + 72_000 + 36_000 + 120_000 + 48_000)
    // The dividend the Digital sub pays to the apex is internal at the apex.
    expect(apex.eliminated.dividendUpstreamAnnual).toBe(180_000)
  })
})

/* ------------------------------------------------------------------ */
/* Cycles, re-parenting, archiving                                     */
/* ------------------------------------------------------------------ */

describe("cycle detection and re-parenting", () => {
  const book = seed()

  it("refuses to move a sub-holdco under its own subsidiary", () => {
    // Moving the Industrial sub under Helio, which it already owns, is a loop.
    expect(wouldCycle(seedStructure(), "ent_helio", "ent_ind")).toBe(true)
    expect(() =>
      updateEntity(seedStructure(), "ent_ind", { ownershipPct: 100, votingPct: 100, parentId: "ent_helio" }),
    ).toThrowError(/cycle/i)
  })

  it("refuses to make an entity its own parent", () => {
    expect(wouldCycle(seedStructure(), "ent_ind", "ent_ind")).toBe(true)
  })

  it("allows a legitimate move between the two sub-holdcos", () => {
    const next = updateEntity(seedStructure(), "ent_helio", {
      ownershipPct: 100,
      votingPct: 100,
      parentId: "ent_dig",
    })
    const moved = next.edges.find((row) => row.childId === "ent_helio")!
    expect(moved.parentId).toBe("ent_dig")
    expect(moved.ownershipPct).toBe(100)
    // The tree is still valid, and Helio now reaches the apex at 85%.
    expect(validateStructure(next)).toEqual([])
    expect(effectivePct(next, "ent_helio")).toBeCloseTo(85, 10)
  })

  it("recomputes the method when a move changes the percentage", () => {
    const next = updateEntity(seedStructure(), "ent_helio", { ownershipPct: 40, votingPct: 40 })
    const moved = next.edges.find((row) => row.childId === "ent_helio")!
    expect(moved.consolidationMethod).toBe("EQUITY_METHOD")
    // A 40% stake contributes its share of net income and none of its revenue.
    const rollup = rollUp(next, book, book.asOf)
    const ind = rollup.byId.get("ent_ind")!
    expect(ind.consolidated.revenue).toBe(
      rollup.byId.get("ent_lumen")!.own.revenue + rollup.byId.get("ent_vesper")!.own.revenue,
    )
  })

  it("refuses a percentage outside 0-100", () => {
    expect(() => updateEntity(seedStructure(), "ent_helio", { ownershipPct: 140, votingPct: 100 })).toThrowError(/between/i)
    expect(() => updateEntity(seedStructure(), "ent_helio", { ownershipPct: -5, votingPct: 100 })).toThrowError(/between/i)
  })

  it("never mutates the structure it was handed", () => {
    const before = JSON.stringify(seedStructure())
    updateEntity(seedStructure(), "ent_helio", { ownershipPct: 90, votingPct: 90 })
    expect(JSON.stringify(seedStructure())).toBe(before)
  })
})

describe("adding and archiving", () => {
  it("adds a new sub-holdco with a unique ticker", () => {
    const next = addEntity(seedStructure(), {
      name: "Northgate Consumer Holdings",
      code: "CON",
      entityType: "SUB_HOLDCO",
      jurisdiction: "Delaware LLC",
      parentId: "ent_apex",
      ownershipPct: 60,
      votingPct: 60,
    })
    expect(next.entities).toHaveLength(seedStructure().entities.length + 1)
    expect(validateStructure(next)).toEqual([])
    const added = next.entities[next.entities.length - 1]
    expect(added.entityType).toBe("SUB_HOLDCO")
    expect(next.edges.find((row) => row.childId === added.id)?.consolidationMethod).toBe("FULL")
  })

  it("refuses a duplicate ticker", () => {
    expect(() =>
      addEntity(seedStructure(), {
        name: "Another",
        code: "HEL",
        entityType: "OPERATING_CO",
        jurisdiction: "Delaware LLC",
        parentId: "ent_apex",
        ownershipPct: 100,
        votingPct: 100,
      }),
    ).toThrowError(/ticker/i)
  })

  it("refuses a second apex", () => {
    expect(() =>
      addEntity(seedStructure(), {
        name: "Second Apex",
        code: "APX2",
        entityType: "APEX_HOLDCO",
        jurisdiction: "Delaware C-Corp",
        parentId: "ent_apex",
        ownershipPct: 100,
        votingPct: 100,
      }),
    ).toThrowError(/apex/i)
  })

  it("refuses an entity type it does not know", () => {
    expect(() =>
      addEntity(seedStructure(), {
        name: "Odd",
        code: "ODD",
        // @ts-expect-error - the point of the case is the bad value
        entityType: "PARTNERSHIP",
        jurisdiction: "Delaware LLC",
        parentId: "ent_apex",
        ownershipPct: 100,
        votingPct: 100,
      }),
    ).toThrow()
  })

  it("archives a custom entity and its subtree, and refuses a seeded one", () => {
    const withCustom = addEntity(seedStructure(), {
      name: "Custom Opco",
      code: "CUS",
      entityType: "OPERATING_CO",
      jurisdiction: "Delaware LLC",
      parentId: "ent_dig",
      ownershipPct: 100,
      votingPct: 100,
    })
    const custom = withCustom.entities[withCustom.entities.length - 1]
    const archived = archiveEntity(withCustom, custom.id)
    expect(archived.entities.find((row) => row.id === custom.id)?.archived).toBe(true)
    // The seeded structure is untouched.
    expect(() => archiveEntity(seedStructure(), "ent_helio")).toThrowError(/seeded/i)
    expect(() => archiveEntity(seedStructure(), "ent_ind")).toThrowError(/seeded/i)
    expect(() => archiveEntity(seedStructure(), "ent_apex")).toThrowError(/apex/i)
  })

  it("refuses to archive a custom sub-holdco that holds a seeded company", () => {
    const withSub = addEntity(seedStructure(), {
      name: "Custom Sub",
      code: "CSUB",
      entityType: "SUB_HOLDCO",
      jurisdiction: "Delaware LLC",
      parentId: "ent_apex",
      ownershipPct: 100,
      votingPct: 100,
    })
    const sub = withSub.entities[withSub.entities.length - 1]
    const withCompany = updateEntity(withSub, "ent_kite", { ownershipPct: 100, votingPct: 100, parentId: sub.id })
    // The new sub now holds a seeded company, so archiving it would take a seeded
    // entity out of the record.
    expect(() => archiveEntity(withCompany, sub.id)).toThrowError(/seeded/i)
  })
})

describe("intercompany flows are a memo, not a company figure", () => {
  it("updates a flow without touching a statement", () => {
    const book = seed()
    const next = updateFlows(seedStructure(), "edg_ind_helio", { managementFeeAnnual: 120_000 })
    expect(next.edges.find((row) => row.id === "edg_ind_helio")?.managementFeeAnnual).toBe(120_000)
    const rollup = rollUp(next, book, book.asOf)
    const before = rollUp(seedStructure(), book, book.asOf)
    // A fee is an elimination memo. It does not move consolidated revenue.
    expect(rollup.byId.get("ent_apex")!.consolidated.revenue).toBe(before.byId.get("ent_apex")!.consolidated.revenue)
    expect(rollup.byId.get("ent_apex")!.eliminated.managementFeeAnnual).toBe(
      before.byId.get("ent_apex")!.eliminated.managementFeeAnnual + 24_000,
    )
  })

  it("refuses a negative flow", () => {
    expect(() => updateFlows(seedStructure(), "edg_ind_helio", { managementFeeAnnual: -1 })).toThrowError(/negative/i)
  })
})

describe("validation catches a hand-broken structure", () => {
  it("reports a cycle that was written directly", () => {
    // A back-edge from Atlas up to the apex, on top of the existing path down, is
    // the simplest cycle a direct write could produce.
    const broken: CorporateStructure = {
      entities: seedStructure().entities,
      edges: [
        ...seedStructure().edges,
        {
          id: "back_edge",
          parentId: "ent_atlas",
          childId: "ent_apex",
          ownershipPct: 1,
          votingPct: 1,
          consolidationMethod: "COST",
          managementFeeAnnual: 0,
          dividendUpstreamAnnual: 0,
          intercompanyLoanBalance: 0,
        },
      ],
    }
    const issues = validateStructure(broken)
    expect(issues.some((issue) => issue.kind === "cycle" || issue.kind === "orphan")).toBe(true)
  })

  it("survives a cycle written directly instead of recursing forever", () => {
    const book = seed()
    const broken: CorporateStructure = {
      entities: seedStructure().entities,
      edges: [
        ...seedStructure().edges,
        {
          id: "back_edge",
          parentId: "ent_atlas",
          childId: "ent_apex",
          ownershipPct: 100,
          votingPct: 100,
          consolidationMethod: "FULL",
          managementFeeAnnual: 0,
          dividendUpstreamAnnual: 0,
          intercompanyLoanBalance: 0,
        },
      ],
    }
    // The desk must render something rather than hang, even on a structure that
    // should never have reached the store.
    expect(() => rollUp(broken, book, book.asOf)).not.toThrow()
  })

  it("reports two owners of one entity", () => {
    const broken: CorporateStructure = {
      entities: seedStructure().entities,
      edges: [
        ...seedStructure().edges,
        {
          id: "extra",
          parentId: "ent_dig",
          childId: "ent_helio",
          ownershipPct: 10,
          votingPct: 10,
          consolidationMethod: "COST",
          managementFeeAnnual: 0,
          dividendUpstreamAnnual: 0,
          intercompanyLoanBalance: 0,
        },
      ],
    }
    expect(validateStructure(broken).some((issue) => issue.kind === "duplicate_parent")).toBe(true)
  })
})
