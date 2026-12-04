// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { NavDoc, NavKindSection } from "@yard/shared/ui";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { ACTIVE_ROWS, cutActive, cutSection, monitorRows, needsYouRows, workSections } from "./place-lists.ts";

const NOW = Date.parse("2026-10-26T12:00:00Z");

const container = (id: string, status: ContainerDto["status"], agentState: ContainerDto["agentState"], extra: Partial<ContainerDto> = {}): ContainerDto =>
	({ id, slug: id, title: id, status, agentState, flow: "spec", criteria: null, repos: [], agent: { provider: "codex", model: null, effort: null }, createdBy: { id: "u1", name: "Maja" }, updatedAt: "2026-10-26T11:48:00Z", ...extra }) as unknown as ContainerDto;
const row = (id: string, extra: Partial<NavDoc> = {}): NavDoc => ({ id, title: id, href: `#${id}`, icon: "layers", kind: "project", ...extra });

describe("workSections", () => {
	const entries = [container("ask", "ready", "awaiting_input"), container("run", "ready", "running"), container("draft", "draft", "idle"), container("run2", "ready", "running")].map((c) => ({ container: c, row: row(c.id, { note: { label: "step 1/2" } }) }));

	test("groups the projects by what they wait for, in the prototype's order, and leaves empty groups out", () => {
		const sections = workSections(entries, () => false, NOW);
		expect(sections.map((s) => s.id)).toEqual(["needs_you", "drafts", "working"]);
		expect(sections[2]!.items.map((i) => i.id)).toEqual(["run", "run2"]);
	});

	test("each row has a second line and no status word at the right", () => {
		const [needs, , working] = workSections(entries, () => false, NOW);
		expect(needs!.items[0]!.detail).toBe("Answer the agent · Maja");
		expect(working!.items[0]!.detail).toBe("Codex · 12m ago");
		expect(working!.items[0]!.note).toBeUndefined();
		expect(working!.dot).toBe("info");
	});

	test("a folded group stays folded", () => {
		const sections = workSections(entries, (id) => id === "drafts", NOW);
		expect(sections.find((s) => s.id === "drafts")!.folded).toBe(true);
	});
});

describe("cutSection", () => {
	const docs: NavKindSection = { id: "docs", label: "Docs", items: ["a", "b", "c", "d", "e"].map((id) => row(id, { kind: "doc", title: `Doc ${id}` })) };
	const more = { label: "All 5 docs", href: "/docs" };

	test("shows the first rows and a link to the rest", () => {
		const cut = cutSection(docs, "", more);
		expect(cut.items.map((i) => i.id)).toEqual(["a", "b", "c"]);
		expect(cut.total).toBe(5);
		expect(cut.more).toEqual(more);
	});

	test("keeps the row on screen even when it is further down", () => {
		const open = { ...docs, items: docs.items.map((item) => (item.id === "e" ? { ...item, current: true } : item)) };
		expect(cutSection(open, "", more).items.map((i) => i.id)).toEqual(["a", "b", "c", "e"]);
	});

	test("a filter shows every matching row, unfolded, without the link", () => {
		const found = cutSection({ ...docs, folded: true }, "doc d", more);
		expect(found.items.map((i) => i.id)).toEqual(["d"]);
		expect(found.folded).toBe(false);
		expect(found.more).toBeUndefined();
	});

	test("a kind without an overview page lists all of it", () => {
		expect(cutSection(docs, "").items).toHaveLength(5);
	});
});

test("needsYouRows says what each row is and what it waits for, with a warn dot", () => {
	const [first] = needsYouRows([{ row: row("p1", { kind: "prototype", note: { label: "Needs input", tone: "warn" } }), kind: "Prototype", why: "waits for an answer" }]);
	expect(first!.detail).toBe("Prototype · waits for an answer");
	expect(first!.dot).toBe("warn");
	expect(first!.note).toBeUndefined();
});

test("monitorRows lists failing monitors first with when and where, the rest with a green dot", () => {
	const rows = monitorRows(
		[
			{ id: "ok", name: "Nightly backup", failing: false, href: "#ok", at: null, environment: null },
			{ id: "bad", name: "Checkout API", failing: true, href: "#bad", at: "2026-10-26T11:58:00Z", environment: "production" },
		],
		NOW,
	);
	expect(rows.map((r) => r.id)).toEqual(["bad", "ok"]);
	expect(rows[0]!.note).toEqual({ label: "failing", tone: "danger" });
	expect(rows[0]!.detail).toBe("2m ago · production");
	expect(rows[1]!.dot).toBe("ok");
});

describe("cutActive", () => {
	const entries = (n: number, current = -1) => Array.from({ length: n }, (_, at) => ({ id: `p${at}`, row: { current: at === current } }));
	const current = (entry: { row: { current: boolean } }) => entry.row.current;
	const ids = (cut: { shown: { id: string }[] }) => cut.shown.map((entry) => entry.id);

	test("lists eight or fewer whole, with no toggle", () => {
		expect(ACTIVE_ROWS).toBe(8);
		for (const all of [false, true]) {
			const cut = cutActive(entries(8), all, current);
			expect(cut.shown).toHaveLength(8);
			expect(cut.toggle).toBeNull();
		}
		expect(cutActive([], false, current).toggle).toBeNull();
	});

	test("folded, lists the first eight and says how many more there are", () => {
		const cut = cutActive(entries(11), false, current);
		expect(ids(cut)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"]);
		expect(cut.toggle).toEqual({ label: "Show 3 more", expanded: false });
	});

	test("folded, keeps the project on screen where it stands and counts it as listed", () => {
		const cut = cutActive(entries(11, 9), false, current);
		expect(ids(cut)).toEqual(["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p9"]);
		expect(cut.toggle).toEqual({ label: "Show 2 more", expanded: false });
	});

	test("unfolded, lists every one in order and offers Show less", () => {
		const cut = cutActive(entries(11, 9), true, current);
		expect(ids(cut)).toEqual(entries(11).map((entry) => entry.id));
		expect(cut.toggle).toEqual({ label: "Show less", expanded: true });
	});
});
