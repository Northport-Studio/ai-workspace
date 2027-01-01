// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { EXPIRE_MS, HEARTBEAT_MS, mergePresence, PresenceState, type PresenceEntry, type PresenceTransport } from "./presence.svelte.ts";

const entry = (userId: string, name: string, view = "items", socketId = `s-${userId}`): PresenceEntry => ({ socketId, userId, name, view });

function fake() {
	let now = 1_000_000;
	const calls: string[] = [];
	const listeners = new Map<string, (people: PresenceEntry[]) => void>();
	let beat: (() => void) | null = null;
	const transport: PresenceTransport = {
		subscribe(projectId, onPeople, onReady) {
			calls.push(`subscribe ${projectId}`);
			listeners.set(projectId, onPeople);
			onReady();
			return () => {
				calls.push(`unsubscribe ${projectId}`);
				listeners.delete(projectId);
			};
		},
		announce(projectId, view) {
			calls.push(`announce ${projectId} ${view}`);
		},
	};
	const timers = {
		setInterval: (run: () => void, ms: number) => {
			expect(ms).toBe(HEARTBEAT_MS);
			beat = run;
			return 1;
		},
		clearInterval: () => void (beat = null),
	};
	const state = new PresenceState({ me: () => "me", transport, now: () => now, timers });
	return {
		state,
		calls,
		send: (projectId: string, people: PresenceEntry[]) => listeners.get(projectId)?.(people),
		advance: (ms: number) => (now += ms),
		beat: () => beat?.(),
		beating: () => beat !== null,
	};
}

describe("presence", () => {
	test("merge: once per person, without me, by name", () => {
		const people = mergePresence([entry("u2", "Zoe"), entry("me", "Me"), entry("u1", "Ann", "docs"), entry("u2", "Zoe", "runs", "s-2b")], "me", new Map(), 5);
		expect(people.map((p) => [p.id, p.name])).toEqual([
			["u1", "Ann"],
			["u2", "Zoe"],
		]);
		expect(people[1]!.view).toBe("runs");
	});

	test("join subscribes and says where this tab is; moving says the new view; another project leaves the first", () => {
		const f = fake();
		f.state.join("p1", "items");
		expect(f.calls).toEqual(["subscribe p1", "announce p1 items"]);
		expect(f.beating()).toBe(true);
		f.state.join("p1", "docs");
		expect(f.calls.at(-1)).toBe("announce p1 docs");
		f.state.join("p2", "items");
		expect(f.calls.slice(-3)).toEqual(["unsubscribe p1", "subscribe p2", "announce p2 items"]);
	});

	test("people join and leave with the list the server sends", () => {
		const f = fake();
		f.state.join("p1", "items");
		f.send("p1", [entry("u1", "Ann"), entry("u2", "Bo", "docs")]);
		expect(f.state.people.map((p) => p.name)).toEqual(["Ann", "Bo"]);
		expect(f.state.at("docs").map((p) => p.name)).toEqual(["Bo"]);
		f.send("p1", [entry("u1", "Ann")]);
		expect(f.state.people.map((p) => p.name)).toEqual(["Ann"]);
		f.state.leave();
		expect(f.state.people).toEqual([]);
		expect(f.beating()).toBe(false);
		expect(f.calls.at(-1)).toBe("unsubscribe p1");
	});

	test("someone not heard of for 45s expires at the next heartbeat", () => {
		const f = fake();
		f.state.join("p1", "items");
		f.send("p1", [entry("u1", "Ann")]);
		f.advance(EXPIRE_MS - 1);
		f.beat();
		expect(f.state.people).toHaveLength(1);
		f.advance(2);
		f.beat();
		expect(f.state.people).toEqual([]);
		expect(f.calls.filter((c) => c === "announce p1 items")).toHaveLength(3);
	});

	test("no project: nothing is joined", () => {
		const f = fake();
		f.state.join(null, "inbox");
		expect(f.calls).toEqual([]);
		expect(f.beating()).toBe(false);
	});
});
