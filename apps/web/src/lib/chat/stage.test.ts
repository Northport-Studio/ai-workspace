// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { expect, test } from "bun:test";
import type { ChatActivity } from "@yard/shared/contract";
import { cardsLast, startStage, turnStage } from "./stage.ts";

test("what a turn made shows under its answer, or last while it has none", () => {
	const m = (id: string, role: string, attached?: object) => ({ id, role, attached });
	const ids = (list: { id: string }[]) => list.map((x) => x.id).join(" ");
	expect(ids(cardsLast([m("card", "system", {}), m("ask", "user"), m("answer", "agent"), m("ask2", "user"), m("answer2", "agent")]))).toBe("ask answer card ask2 answer2");
	expect(ids(cardsLast([m("card", "system", {}), m("ask", "user")]))).toBe("ask card");
});

const live = { text: "", activity: [] as ChatActivity[], queuedPosition: null, queuedReason: null };
const at = (over: Partial<Parameters<typeof turnStage>[0]>) => turnStage({ live: null, queue: [], running: false, ...over });

test("a chat says where its turn is from the message to the answer, and nothing when none is on its way", () => {
	expect(at({})).toBeNull();
	expect(at({ queue: [{}] })).toBe("Sending it to the computer");
	expect(at({ queue: [{ held: true }] })).toBe("Waiting until the account has usage again");
	expect(at({ running: true })).toBe("Starting");
	expect(at({ running: true, live: { ...live, queuedPosition: 3, queuedReason: "concurrency" } })).toBe("Waiting on the computer, 2 ahead");
	expect(at({ running: true, live: { ...live, queuedPosition: 1, queuedReason: "load" } })).toBe("Waiting until the computer is less busy");
	expect(at({ running: true, live })).toBe("Thinking");
	expect(at({ running: true, live: { ...live, text: "So" } })).toBe("Writing");
});

test("an item being started names each step until its agent speaks", () => {
	const s = { starting: false, status: "agents_working", box: null, hasBox: false, turn: null };
	expect(startStage({ ...s, starting: true })).toBe("Asking the computer to start");
	expect(startStage({ ...s, status: "queued" })).toBe("Queued: it starts when an agent is free");
	expect(startStage(s)).toBe("Making its folder on the computer");
	expect(startStage({ ...s, hasBox: true, box: { status: "creating", repos: [{ repoSlug: "atlas" }] } })).toBe("Checking out atlas");
	expect(startStage({ ...s, hasBox: true, box: { status: "ready", repos: [] } })).toBe("Starting the agent");
	expect(startStage({ ...s, hasBox: true, box: { status: "ready", repos: [] }, turn: "Thinking" })).toBe("Thinking");
});
