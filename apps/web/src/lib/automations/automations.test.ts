// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { AutomationDetail, AutomationRun, AutomationSummary } from "@yard/shared/contract";
import { steadyRows } from "./agent-work.svelte.ts";
import { cronText } from "./cron-text.ts";
import { AutomationsState, copyOf, durationText, hasTrigger, medianSeconds, postsTo, runBars, sortAutomations, standing, steadyOrder, type AutomationsClient } from "./automations.svelte.ts";

const auto = (id: string, o: Partial<AutomationSummary> = {}): AutomationSummary =>
	({
		id,
		indexed: true,
		slug: id,
		title: id,
		kind: "workflow",
		enabled: true,
		triggers: [],
		path: `.yard/automations/${id}.flow`,
		health: null,
		nextRunAt: null,
		lastRunAt: null,
		description: "",
		draft: false,
		steps: [],
		inputs: [],
		button: null,
		ownerId: null,
		runsOn: null,
		legacy: {},
		...o,
	}) as AutomationSummary;

const run = (id: string, seconds: number | null, status: AutomationRun["status"] = "passed"): AutomationRun =>
	({ id, status, startedAt: "2026-12-01T10:00:00.000Z", finishedAt: seconds == null ? null : new Date(Date.parse("2026-12-01T10:00:00.000Z") + seconds * 1000).toISOString() }) as AutomationRun;

describe("automations list", () => {
	test("the trigger filter counts pings as schedules and no trigger as manual", () => {
		expect(hasTrigger({ triggers: [] }, "manual")).toBe(true);
		expect(hasTrigger({ triggers: [{ type: "ping", schedule: "1h" }] as never }, "schedule")).toBe(true);
		expect(hasTrigger({ triggers: [{ type: "webhook" }] as never }, "schedule")).toBe(false);
		expect(hasTrigger({ triggers: [{ type: "tag", pattern: "v*", repo: "x" }] as never }, "event")).toBe(true);
	});

	test("sorting by next run puts the soonest first and those with none last", () => {
		const list = [auto("b", { nextRunAt: null }), auto("c", { nextRunAt: "2026-12-02T00:00:00Z" }), auto("a", { nextRunAt: "2026-12-01T00:00:00Z" })];
		expect(sortAutomations(list, "next").map((a) => a.id)).toEqual(["a", "c", "b"]);
		expect(sortAutomations(list, "name").map((a) => a.id)).toEqual(["a", "b", "c"]);
	});

	test("median, bars and durations", () => {
		const runs = [run("r3", 300, "failed"), run("r2", 60), run("r1", 100), run("r0", null, "running")];
		expect(medianSeconds(runs)).toBe(100);
		const bars = runBars(runs);
		expect(bars.map((b) => b.id)).toEqual(["r0", "r1", "r2", "r3"]);
		expect(bars[3]).toMatchObject({ tone: "d", cur: true, h: 100 });
		expect(durationText(130)).toBe("2 min 10 s");
		expect(durationText(42)).toBe("42 s");
		expect(durationText(3900)).toBe("1 h 5 min");
	});

	test("posts to and the copy Duplicate makes", () => {
		const flow = { name: "digest", title: "Digest", steps: [{ type: "notify", to: ["#news", "inbox"] }, { type: "notify", to: ["#news"] }], legacy: { flow: "old" } } as never as AutomationDetail["flow"];
		expect(postsTo(flow)).toEqual(["#news", "inbox"]);
		const copy = copyOf(flow);
		expect(copy).toMatchObject({ name: "digest-copy", title: "Digest copy" });
		expect("legacy" in copy).toBe(false);
	});
});

describe("cronText", () => {
	test("plain words for common lines, the line itself for the rest, another time zone named", () => {
		const say = (cron: string, zone = "Europe/Berlin") => cronText(cron, zone, "Europe/Berlin");
		expect(say("0 8 * * *")).toBe("Every day at 08:00");
		expect(say("0 8 * * *", "UTC")).toBe("Every day at 08:00 UTC");
		expect(say("0 8 * * *", "America/New_York")).toBe("Every day at 08:00 (New York time)");
		expect(say("30 9 * * 1-5")).toBe("Every weekday at 09:30");
		expect(say("0 9,17 * * MON,FRI")).toBe("Every Monday and Friday at 09:00 and 17:00");
		expect(say("0 9 * * 0,6")).toBe("Every weekend day at 09:00");
		expect(say("0 0 1 * *")).toBe("Day 1 of every month at 00:00");
		expect(say("*/15 * * * *", "UTC")).toBe("Every 15 minutes");
		expect(say("5 * * * *")).toBe("Every hour at :05");
		for (const odd of ["*/7 * * * *", "0 8 1 * 1", "0 8 * 6 *", "0 8-10 * * *", "0 8 * * 1#2"]) expect(say(odd)).toBe(odd);
	});
});

describe("what a row says and where it stays", () => {
	const auto = (over: Partial<AutomationSummary>): AutomationSummary => ({ id: "a", indexed: true, draft: false, problems: [], needs: [], lastError: null, bundleState: "written", steps: [], title: "A", nextRunAt: null, lastRunAt: null, ...over }) as AutomationSummary;

	test("what is in its way, the worst first", () => {
		expect(standing(auto({}))).toBeNull();
		expect(standing(auto({ draft: true, problems: ["steps: Required"], needs: ["KEY"] }))).toEqual({ text: "flow.yaml: steps: Required", tone: "danger" });
		expect(standing(auto({ needs: ["KEY"], lastError: "x" }))?.text).toBe("Needs KEY");
		expect(standing(auto({ lastError: "Post: exited with 1" }))?.text).toBe("Last run failed: Post: exited with 1");
		expect(standing(auto({ indexed: false }))?.tone).toBe("quiet");
	});

	test("a live change puts a new one in its place and moves nothing else", () => {
		expect(steadyOrder([], [{ id: "a" }, { id: "b" }])).toEqual(["a", "b"]);
		expect(steadyOrder(["b", "a", "gone"], [{ id: "a" }, { id: "new" }, { id: "b" }])).toEqual(["b", "a", "new"]);
		expect(steadyOrder(["a"], [{ id: "first" }, { id: "a" }])).toEqual(["first", "a"]);
		expect(sortAutomations([auto({ id: "x", nextRunAt: "2027-01-01T00:00:00Z" }), auto({ id: "d", draft: true })], "next").map((a) => a.id)).toEqual(["d", "x"]);
	});

	test("agent work keeps its rows' order; new ones come first", () => {
		expect(steadyRows([{ id: "1" }, { id: "2" }], [{ id: "2" }, { id: "3" }, { id: "1" }]).map((r) => r.id)).toEqual(["3", "1", "2"]);
	});
});

describe("AutomationsState", () => {
	const client = (lists: Record<string, AutomationSummary[]>, calls: string[] = []): AutomationsClient => ({
		list: async (p) => {
			if (!lists[p]) throw new Error("away");
			return { automations: lists[p]! } as never;
		},
		runs: async () => ({ runs: [] }) as never,
		run: async () => ({}) as never,
		setEnabled: async (id, on) => void calls.push(`enabled ${id} ${on}`),
		move: async () => ({}) as never,
		runners: async () => [],
		detail: async (id) => ({ id, flow: { name: id, title: id, steps: [] } }) as never,
		files: async () => ({ files: [] }) as never,
		create: async () => ({ automation: { id: "copy", title: "copy" } }) as never,
		trash: async (id) => void calls.push(`trash ${id}`),
		restore: async (id) => void calls.push(`restore ${id}`),
	});

	test("at All projects each project is read, grouped in the projects' order; one away leaves only its group out", async () => {
		const s = new AutomationsState(() => ({ project: null, org: "o", projects: ["p1", "p2", "p3"] }), {
			client: client({ p1: [auto("a1", { health: "down" })], p2: [auto("b1", { health: "degraded" }), auto("b2", { enabled: false })] }),
		});
		await s.load();
		expect(s.error).toBeNull();
		expect(s.groups.map((g) => [g.project, g.automations.map((a) => a.id)])).toEqual([
			["p1", ["a1"]],
			["p2", ["b1", "b2"]],
		]);
		expect(s.summary).toEqual({ total: 3, failing: 1, warning: 1 });
		s.toggleFlag("paused");
		expect(s.shown.map((a) => a.id)).toEqual(["b2"]);
		s.clearFilters();
		s.setGroupBy("none");
		expect(s.groups).toHaveLength(1);
	});

	test("the owner filter splits people (members) from agents", async () => {
		const s = new AutomationsState(() => ({ project: "p1", org: "o" }), {
			client: client({ p1: [auto("mine", { ownerId: "u1" }), auto("bot", { ownerId: null })] }),
			isPerson: (id) => id === "u1",
		});
		await s.load();
		s.setOwner("people");
		expect(s.shown.map((a) => a.id)).toEqual(["mine"]);
		s.setOwner("agents");
		expect(s.shown.map((a) => a.id)).toEqual(["bot"]);
	});

	test("the sidebar's Mine and Runs on rows filter by the signed-in user and the runner", async () => {
		const s = new AutomationsState(() => ({ project: "p1", org: "o" }), {
			client: client({ p1: [auto("mine", { ownerId: "u1" }), auto("theirs", { ownerId: "u2", runsOn: "r1" })] }),
			me: () => "u1",
		});
		await s.load();
		s.setOwner("mine");
		expect(s.shown.map((a) => a.id)).toEqual(["mine"]);
		s.clearFilters();
		s.setRunner("r1");
		expect(s.shown.map((a) => a.id)).toEqual(["theirs"]);
		s.setRunner("");
		expect(s.shown.map((a) => a.id)).toEqual(["mine"]);
		expect(s.filtered).toBe(true);
	});

	test("turning on what needs a secret asks for it first, and turns on only once it is kept", async () => {
		const calls: string[] = [];
		let needs = ["HOOK"];
		let kept = false;
		const draft = { id: "a1", title: "A", indexed: true, enabled: false, draft: true, problems: [], triggers: [], steps: [], nextRunAt: null, lastRunAt: null } as unknown as AutomationSummary;
		const s = new AutomationsState(() => ({ project: "p1", org: null }), {
			client: {
				...client({}, calls),
				list: async () => ({ automations: [{ ...draft, needs }] }) as never,
				setSecret: async (_p, name, value) => {
					if (!kept) throw new Error("away");
					calls.push(`${name}=${value}`);
					needs = [];
				},
			},
		});
		await s.load();
		await s.setEnabled(s.automations[0]!, true);
		expect([s.asking?.needs, calls.filter((c) => c.startsWith("enabled"))]).toEqual([["HOOK"], []]);
		await s.turnOnWith({ HOOK: "x" });
		expect([!!s.asking, s.automations[0]!.enabled]).toEqual([true, false]);
		kept = true;
		await s.turnOnWith({ HOOK: "x" });
		expect([s.asking, s.automations[0]!.enabled, s.automations[0]!.draft]).toEqual([null, true, false]);
		expect(calls.slice(-2)).toEqual(["HOOK=x", `enabled ${s.automations[0]!.id} true`]);
	});

	test("delete pauses it, moves it to the Trash, and Undo restores it and turns it back on", async () => {
		const calls: string[] = [];
		let undo: (() => void) | undefined;
		const s = new AutomationsState(() => ({ project: "p1", org: "o" }), {
			client: client({ p1: [auto("a")] }, calls),
			notify: (_t, _tone, action) => (undo = action?.run),
		});
		await s.load();
		await s.remove(s.automations[0]!);
		expect(calls).toEqual(["enabled a false", "trash a"]);
		expect(s.automations).toHaveLength(0);
		undo?.();
		await new Promise((r) => setTimeout(r, 0));
		expect(calls).toEqual(["enabled a false", "trash a", "restore a", "enabled a true"]);
	});
});
