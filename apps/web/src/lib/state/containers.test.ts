import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type { ContainerDto, ContainersState as ContainersStateType } from "./containers.svelte.ts";

/*
 * The sidebar rows are `ContainersState.items`: queuing a project for merge (or retrying one) must show on its row as
 * soon as the action resolves, whichever way the API's `container.status` event and the state's own re-reads land.
 */

type Place = ContainerDto["mergeQueue"];
type QueueItem = { containerId: string; state: NonNullable<Place>["state"]; position: number | null; error: string | null };

/** What the API holds: one Done project, and its item in the merge queue. */
const server = {
	place: null as Place,
	/** GETs of a container wait here (with what the server had when they were asked) until released. */
	held: [] as { resolve: () => void }[],
	hold: false,
	/** Runs while the POST is on the server, before its response leaves: the realtime event can come first. */
	during: null as (() => void) | null,
	fail: false,
	/** The API skips the project ("It has no changes to merge."). */
	skip: false,
};

const ID = "c1";

function dto(place: Place): ContainerDto {
	return { id: ID, slug: "fix-it", status: "done", agentState: "idle", error: null, closedAt: null, createdAt: "2026-10-01T00:00:00Z", mergeQueue: place } as ContainerDto;
}

function queue(items: QueueItem[], paused = false) {
	return {
		items: items.map((item) => ({ id: `q-${item.containerId}`, slug: "fix-it", title: "Fix it", method: "squash", closeAfter: true, attempts: 0, queuedBy: null, createdAt: "", updatedAt: "", finishedAt: null, ...item })),
		waitForChecks: false,
		paused: paused ? { at: "2026-10-06T00:00:00Z", by: null } : null,
	};
}

const ok = <T>(data: T) => ({ data, response: new Response(null, { status: 200 }) });
const refused = () => ({ error: { error: "It is not done.", code: "container_not_done" }, response: new Response(null, { status: 409 }) });

function respond<T>(make: () => T) {
	return async () => {
		server.during?.();
		if (server.fail) return refused();
		return ok(make());
	};
}

const fakeApi = {
	// Modules the state imports add their middleware (private-runner routes) when loaded.
	use: () => {},
	GET: (path: string) => {
		if (path !== "/v1/containers/{id}") throw new Error(`unexpected GET ${path}`);
		const snapshot = dto(server.place);
		if (!server.hold) return Promise.resolve(ok(snapshot));
		return new Promise((resolve) => server.held.push({ resolve: () => resolve(ok(snapshot)) }));
	},
	POST: (path: string) => {
		if (path === "/v1/workspaces/{ws}/merge-queue")
			return respond(() => {
				if (server.skip) return { queue: queue([]), skipped: [{ containerId: ID, reason: "It has no changes to merge." }] };
				server.place = { state: "queued", position: 2, error: null, paused: false };
				return { queue: queue([{ containerId: "other", state: "preparing", position: 1, error: null }, { containerId: ID, state: "queued", position: 2, error: null }]), skipped: [] };
			})();
		if (path === "/v1/workspaces/{ws}/merge-queue/{containerId}/retry")
			return respond(() => {
				server.place = { state: "queued", position: 1, error: null, paused: false };
				return queue([{ containerId: ID, state: "queued", position: 1, error: null }]);
			})();
		throw new Error(`unexpected POST ${path}`);
	},
};

mock.module("#lib/api.ts", () => ({ api: fakeApi, ApiRequestError, settle, unwrap }));

let ContainersState: typeof ContainersStateType;
beforeAll(async () => {
	({ ContainersState } = await import("./containers.svelte.ts"));
});

let state: ContainersStateType;
beforeEach(() => {
	Object.assign(server, { place: null, held: [], hold: false, during: null, fail: false, skip: false });
});
afterEach(() => state?.dispose());

function open(place: Place): ContainersStateType {
	server.place = place;
	state = new ContainersState("ws1");
	state.items = [dto(place)];
	return state;
}

/** What the API sends on `ws:<id>` when a project's queue place changes: its status, which did not change. */
const statusEvent = () => state.handle("container.status", { containerId: ID, status: "done", agentState: "idle", error: null, activity: null });

/** Lets the state's delayed re-read (350 ms) run and land. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 500));

const place = () => state.byId(ID)?.mergeQueue ?? null;

const orderings = {
	"the event before the response": { before: true, after: false },
	"the event after the response": { before: false, after: true },
	"no event": { before: false, after: false },
};

describe("enqueueMerge", () => {
	for (const [name, { before, after }] of Object.entries(orderings)) {
		test(`shows the queue place at once, with ${name}`, async () => {
			open(null);
			if (before) server.during = statusEvent;
			expect(await state.enqueueMerge([ID], { method: "squash", closeAfter: true })).toEqual([]);
			expect(place()).toEqual({ state: "queued", position: 2, error: null, paused: false });
			if (after) statusEvent();
			expect(place()?.state).toBe("queued");
			await settled();
			expect(place()).toEqual({ state: "queued", position: 2, error: null, paused: false });
		});
	}

	test("a re-read already in flight cannot put the old row back", async () => {
		open(null);
		server.hold = true;
		const stale = state.refresh(ID);
		await state.enqueueMerge([ID], { method: "squash", closeAfter: true });
		server.hold = false;
		for (const get of server.held.splice(0)) get.resolve();
		await stale;
		expect(place()?.state).toBe("queued");
		await settled();
		expect(place()?.state).toBe("queued");
	});

	test("a refused request leaves the row as it was and says why", async () => {
		open(null);
		server.fail = true;
		expect(await state.enqueueMerge([ID], { method: "squash", closeAfter: true })).toBeNull();
		expect(place()).toBeNull();
		expect(state.error).toBe("It is not done.");
	});

	test("a project the API skipped is left alone", async () => {
		open(null);
		const before = state.items;
		server.skip = true;
		expect(await state.enqueueMerge([ID], { method: "squash", closeAfter: true })).toEqual([{ containerId: ID, reason: "It has no changes to merge." }]);
		expect(state.items).toBe(before);
	});
});

describe("retryMerge", () => {
	const failed: Place = { state: "failed", position: 0, error: "CI failed.", paused: false };

	for (const [name, { before, after }] of Object.entries(orderings)) {
		test(`shows the project queued again at once, with ${name}`, async () => {
			open(failed);
			if (before) server.during = statusEvent;
			expect(await state.retryMerge(ID)).toBe(true);
			expect(place()).toEqual({ state: "queued", position: 1, error: null, paused: false });
			if (after) statusEvent();
			await settled();
			expect(place()).toEqual({ state: "queued", position: 1, error: null, paused: false });
		});
	}

	test("a refused retry leaves the failed row", async () => {
		open(failed);
		server.fail = true;
		expect(await state.retryMerge(ID)).toBe(false);
		expect(place()).toEqual(failed);
		expect(state.error).toBe("It is not done.");
	});
});

test("an event with an unchanged status still brings the new queue place with the re-read", async () => {
	open(null);
	server.place = { state: "queued", position: 1, error: null, paused: false };
	statusEvent();
	expect(place()).toBeNull();
	await settled();
	expect(place()).toEqual({ state: "queued", position: 1, error: null, paused: false });
});

test("events that keep coming while it is read again do not keep the new queue place off the row", async () => {
	// Another tab: the queue moves the project along, and every step is announced while the re-read is on its way.
	open(null);
	server.hold = true;
	server.place = { state: "preparing", position: 1, error: null, paused: false };
	statusEvent();
	await new Promise((resolve) => setTimeout(resolve, 400));
	expect(server.held.length).toBe(1);
	state.handle("container.status", { containerId: ID, status: "done", agentState: "running", error: null, activity: null });
	server.held.shift()!.resolve();
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(place()?.state).toBe("preparing");
	// What the event said is kept over the older read.
	expect(state.byId(ID)?.agentState).toBe("running");
});
