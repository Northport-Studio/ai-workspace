// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { CycleDto, ItemSummary } from "@yard/shared/contract";
import { BACKLOG_QUERY, CyclesState, cycleQuery, cycleRows, phaseOf } from "./cycles.svelte.ts";
import { ImportState, previewImport, splitRow } from "./import.svelte.ts";
import { ItemsNavCardState, navCardRows } from "./nav-card.svelte.ts";

const item = (id: string, status: ItemSummary["status"]): ItemSummary => ({ id, key: `ACME-${id}`, status, title: id }) as ItemSummary;
const cycle = (id: string, startsOn: string, endsOn: string, kind: CycleDto["kind"] = "cycle"): CycleDto => ({ id, workspaceId: "ws_1", kind, name: id, startsOn, endsOn, milestones: [], briefDocId: null, goals: [], done: 0, all: 0 }) as unknown as CycleDto;

describe("Cycles and Backlog (W23)", () => {
	test("a cycle's phase is read against today", () => {
		expect(phaseOf({ startsOn: "2026-12-28", endsOn: "2027-01-08" }, "2026-12-30")).toBe("current");
		expect(phaseOf({ startsOn: "2027-01-11", endsOn: "2027-01-22" }, "2026-12-30")).toBe("upcoming");
		expect(phaseOf({ startsOn: "2026-12-01", endsOn: "2026-12-12" }, "2026-12-30")).toBe("past");
	});

	test("rows: current, then upcoming soonest first, then past latest first; events left out; progress counted", () => {
		const cycles = [cycle("p1", "2026-11-01", "2026-11-12"), cycle("u2", "2027-02-01", "2027-02-12"), cycle("c", "2026-12-28", "2027-01-08"), cycle("p2", "2026-12-01", "2026-12-12"), cycle("u1", "2027-01-11", "2027-01-22"), cycle("ev", "2026-12-30", "2026-12-30", "event")];
		const rows = cycleRows(cycles, new Map([["c", [item("1", "done"), item("2", "planned")]]]), "2026-12-30");
		expect(rows.map((row) => row.cycle.id)).toEqual(["c", "u1", "u2", "p2", "p1"]);
		expect(rows[0]).toMatchObject({ done: 1, progress: 0.5 });
	});

	test("the state reads the cycles, each cycle's items and the backlog", async () => {
		const asked: string[] = [];
		const state = new CyclesState(
			() => "ws_1",
			{
				cycles: async () => ({ cycles: [cycle("cy_1", "2026-12-28", "2027-01-08")] }),
				items: async (_project, query) => (asked.push(query.q ?? ""), { items: query.q === BACKLOG_QUERY ? [item("9", "planned")] : [item("1", "queued")], groups: [], total: 1, nextCursor: null, invalid: [] }),
			},
			() => "2026-12-30",
		);
		await state.load();
		expect(asked.sort()).toEqual([BACKLOG_QUERY, cycleQuery("cy_1")].sort());
		expect(state.rows[0]?.items.map((i) => i.id)).toEqual(["1"]);
		expect(state.backlog.map((i) => i.id)).toEqual(["9"]);
	});
});

describe("the CSV/TSV import (W23)", () => {
	test("rows split with quotes kept", () => {
		expect(splitRow('a,"b, c",d', ",")).toEqual(["a", "b, c", "d"]);
		expect(splitRow('"say ""hi""",x', ",")).toEqual(['say "hi"', "x"]);
	});

	test("the preview reads the columns the API reads", () => {
		const preview = previewImport("Title\tPriority\tArea\nFix login\thigh\tweb\nShip it\t\tapi\n");
		expect(preview).toMatchObject({ separator: "tab", rows: 2, problem: null, ignored: ["area"], sample: ["Fix login", "Ship it"] });
		expect(preview.columns).toMatchObject({ title: "title", priority: "priority", kind: null });
		expect(previewImport("area,goal\nweb,x").problem).toContain("title column");
		expect(previewImport("summary\n").problem).toContain("no rows");
	});

	test("the state sends the text and the cycle, and says what it made", async () => {
		const sent: unknown[] = [];
		const told: string[] = [];
		const state = new ImportState(() => "ws_1", {
			importItems: async (project, body) => (sent.push([project, body]), { created: [item("1", "planned")], skipped: [{ line: 3, reason: "No title" }], cycleId: "cy_1" }),
			notify: (text) => told.push(text),
		});
		state.text = "title\nA\n\n";
		state.withCycle = true;
		state.cycleName = "Sprint 1";
		state.startsOn = "2027-01-15";
		state.endsOn = "2027-01-04";
		expect(state.ready).toBe(false);
		state.endsOn = "2027-01-29";
		await state.submit();
		expect(sent).toEqual([["ws_1", { text: "title\nA\n\n", cycle: { name: "Sprint 1", startsOn: "2027-01-15", endsOn: "2027-01-29" } }]]);
		expect(told).toEqual(["Imported 1 item, skipped 1"]);
	});
});

describe("the Items nav hover card (W24)", () => {
	test("Needs you, In progress, Backlog from one grouped list", () => {
		const rows = navCardRows({
			items: [item("1", "needs_you"), item("2", "agents_working"), item("3", "queued"), item("4", "planned"), item("5", "needs_you")],
			groups: [
				{ id: "needs_you", label: "Needs you", count: 7 },
				{ id: "agents_working", label: "Agents working", count: 2 },
				{ id: "queued", label: "Queued", count: 1 },
				{ id: "planned", label: "Planned", count: 12 },
			],
		});
		expect(rows.map((row) => [row.label, row.count, row.items.map((i) => i.id), row.q])).toEqual([
			["Needs you", 7, ["1", "5"], "status:needs_you"],
			["In progress", 3, ["2", "3"], "status:agents_working,queued"],
			["Backlog", 12, ["4"], "status:planned"],
		]);
	});

	test("a second hover soon after keeps what was read", async () => {
		let calls = 0;
		const card = new ItemsNavCardState({ list: async () => (calls++, { items: [], groups: [], total: 0, nextCursor: null, invalid: [] }) });
		await card.load(1000);
		await card.load(2000);
		await card.load(40_000);
		expect(calls).toBe(2);
	});
});
