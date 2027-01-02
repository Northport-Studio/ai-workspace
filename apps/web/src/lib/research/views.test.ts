// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { OrgResearch, ResearchAsked, ResearchDetail } from "@yard/shared/contract";
import { ResearchAskState, researchMoved, type ResearchIO } from "./research.svelte.ts";
import type { ResearchRow } from "./research.ts";
import { askedViews, neighbours, orgRows, researchGroups, researchSide } from "./views.ts";

const NOW = Date.parse("2026-12-31T12:00:00Z");
const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

function row(over: Partial<ResearchRow> = {}): ResearchRow {
	return {
		id: "r1",
		orgId: "o1",
		homeProjectId: "p-lan",
		madeIn: { id: "p-lan", key: "LAN", name: "Lantern" },
		docId: "d1",
		objectId: null,
		title: "Shadow maps",
		summary: null,
		layer: "topic",
		category: "Rendering/Shadows",
		tags: [],
		scope: "project",
		version: 1,
		confidence: "high",
		lastCheckedAt: ago(3),
		refreshDays: 90,
		stale: false,
		reviewerId: null,
		agentsCanCite: true,
		madeBy: null,
		createdAt: ago(100),
		updatedAt: ago(3),
		via: "own",
		canEdit: true,
		uses: 0,
		examples: 0,
		sourceCount: 0,
		sharedWith: [],
		...over,
	};
}

const rows = [
	row(),
	row({ id: "r2", docId: "d2", title: "Colour spaces", layer: "foundation", category: "Rendering/Colour", via: "org", scope: "org" }),
	row({ id: "r3", docId: "d3", title: "Netcode", layer: "deep", category: "Networking", via: "shared", homeProjectId: "p-drw", madeIn: { id: "p-drw", key: "DRW", name: "Driftwood" }, stale: true }),
];

const lantern = { projectId: "p-lan", orgName: "Northport" };
const href = (r: { docId: string }) => `/doc/${r.docId}`;

describe("the Research page", () => {
	test("research by topic, topics and titles in order, each row with what matters about it", () => {
		const groups = researchGroups(rows, { viewer: lantern, href, now: NOW });
		expect(groups.map((g) => [g.name, g.rows.map((r) => r.title)])).toEqual([["Networking", ["Netcode"]], ["Rendering", ["Colour spaces", "Shadow maps"]]]);
		const [netcode, colour, shadows] = groups.flatMap((g) => g.rows);
		expect(netcode).toMatchObject({ due: "Due for a check", chip: { label: "From Driftwood" }, detail: "Updated 3 days ago", href: "/doc/d3" });
		expect(colour).toMatchObject({ due: null, chip: { label: "Northport" }, detail: "Colour · Updated 3 days ago" });
		expect(shadows!.chip).toBeNull();
		expect(researchGroups([row({ sourceCount: 2 })], { viewer: lantern, href, now: NOW })[0]!.rows[0]!.detail).toBe("Shadows · 2 sources · Updated 3 days ago");
	});

	test("one topic: its own research first, then by what is under it", () => {
		const some = [...rows.slice(0, 2), row({ id: "r4", title: "Rendering 101", category: "Rendering" })];
		expect(researchGroups(some, { viewer: lantern, href, category: "Rendering" }).map((g) => [g.name, g.rows.length])).toEqual([["Rendering", 1], ["Colour", 1], ["Shadows", 1]]);
	});

	test("what is being researched: what the agent does now, who asked, and its chat once there is one", () => {
		const ask = (over: Partial<ResearchAsked>): ResearchAsked => ({ chatId: "cht_1", projectId: "p-lan", topic: "Tides", by: { id: "me", name: "Alex" }, status: "working", step: null, askedAt: ago(0), ...over });
		const views = askedViews([ask({ chatId: "" }), ask({ step: "Reading arxiv.org" }), ask({ chatId: "cht_2", status: "asks", by: { id: "mia", name: "Mia" } }), ask({ chatId: "cht_3", status: "failed" }), ask({ chatId: "cht_4", status: "done" })], { meId: "me", href: (id) => `/chat/${id}` });
		expect(views.map((v) => [v.label, v.href, v.working])).toEqual([["Starting", undefined, true], ["Researching", "/chat/cht_1", true], ["Has a question", "/chat/cht_2", false], ["Stopped", "/chat/cht_3", false], ["Answered", "/chat/cht_4", false]]);
		expect(views[1]!.detail).toBe("Reading arxiv.org");
		expect(views[2]!.detail).toContain("Asked by Mia");
	});
});

describe("asking for research", () => {
	const never = () => new Promise<never>(() => {});
	const io = (over: Partial<ResearchIO>): ResearchIO => ({ list: never, org: never, get: never, patch: never, share: never, moveToOrg: never, ask: never, refresh: never, ...over });
	const me = () => ({ id: "me", name: "Alex" });

	test("it shows at once, and gives way to the list's own row", async () => {
		let answer = (_: { chatId: string }) => {};
		const ask = new ResearchAskState(() => "p-lan", me, io({ ask: () => new Promise((done) => (answer = done)) }));
		ask.topic = "  Tides\nin the North Sea ";
		const sent = ask.send();
		expect(ask.topic).toBe("");
		expect(ask.shown([])).toMatchObject([{ chatId: "", topic: "Tides", status: "working" }]);
		answer({ chatId: "cht_1" });
		expect(await sent).toBe("cht_1");
		const listed = { ...ask.shown([])[0]!, step: "Searching" };
		expect(listed.chatId).toBe("cht_1");
		expect(ask.shown([listed])).toEqual([listed]);
		expect(ask.shown([], "another")).toEqual([]);
	});

	test("one that could not start says why and gives the words back", async () => {
		const ask = new ResearchAskState(() => "p-lan", me, io({ ask: () => Promise.reject(new Error("No agent is signed in.")) }));
		ask.topic = "Tides";
		expect(await ask.send()).toBeNull();
		expect([ask.topic, ask.error, ask.shown([]).length]).toEqual(["Tides", "No agent is signed in.", 0]);
	});

	test("the page reads again for filed research and for the chats it lists, not for every chat", () => {
		const listed = [{ chatId: "cht_1" }];
		expect(researchMoved({ name: "research.changed" }, [])).toBe(true);
		expect(researchMoved({ name: "chat.status", payload: { chatId: "cht_1" } }, listed)).toBe(true);
		expect(researchMoved({ name: "chat.status", payload: { chatId: "cht_2" } }, listed)).toBe(false);
		expect(researchMoved({ name: "fs.changed", payload: {} }, listed)).toBe(false);
	});
});

describe("around it", () => {
	test("the Docs column: the page, and the topics, open where the person is", () => {
		const side = researchSide({ rows, pageHref: (q) => `/lib${q}`, docHref: href, active: "library", openCategory: "Rendering/Shadows" });
		expect([side.total, side.href]).toEqual([3, "/lib"]);
		expect(side.categories.map((c) => [c.name, c.count, c.open])).toEqual([["Networking", 1, false], ["Rendering", 2, true]]);
		expect(side.categories[1]!.children.find((c) => c.name === "Shadows")!.docs.map((d) => d.href)).toEqual(["/doc/d1"]);
	});

	test("the org's rows: org research, shared, then what projects keep, each once", () => {
		const data: OrgResearch = { org: [rows[1]!], shared: [rows[2]!, rows[1]!], own: [rows[0]!], asked: [], projects: [], sharedThisWeek: 1, counts: { total: 3, stale: 1, layers: { foundation: 1, topic: 1, deep: 1 }, categories: {}, via: { own: 1, shared: 1, org: 1 } }, libraryProjectId: "p-lib" };
		expect(orgRows(data).map((r) => r.id)).toEqual(["r2", "r3", "r1"]);
	});

	test("a doc's neighbours: linked ones, and what else is near", () => {
		const r = (id: string, linked: boolean) => ({ id, title: id, summary: null, docId: `doc-${id}`, homeProjectId: "p-lan", layer: "topic" as const, category: "A", version: 1, stale: false, linked });
		const { linked, near } = neighbours({ related: [r("a", true), r("b", false)] } as unknown as ResearchDetail, href);
		expect([linked.map((x) => x.href), near.map((x) => x.href)]).toEqual([["/doc/doc-a"], ["/doc/doc-b"]]);
	});
});
