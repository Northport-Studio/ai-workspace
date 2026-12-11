import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
// @ts-expect-error Svelte ships no types for its internal client entry.
import { flush as flushSync } from "svelte/internal/client";
import "#lib/testing/runes.ts";
import type { follow as followType } from "./store.fake.svelte.ts";
import type { monitorsOf as monitorsOfType } from "./store.svelte.ts";

/*
 * An effect that uses the store reads each list once: a finished read must not run it again, or it releases the store
 * and reads everything anew, without end (the sidebar's Monitors row flickered "unconfigured").
 */

const reads: string[] = [];
const GET = async (path: string) => {
	reads.push(path);
	return { data: path.endsWith("/waiting") ? { count: 0 } : { flows: [], monitors: [] }, response: new Response() };
};
mock.module("#lib/api.ts", () => ({ api: { GET }, ApiRequestError, settle, unwrap: async (call: Promise<{ data: unknown }>) => (await call).data }));
mock.module("#lib/realtime/hub.ts", () => ({ hub: { subscribe: () => () => {} } }));

let follow: typeof followType;
let monitorsOf: typeof monitorsOfType;
beforeAll(async () => {
	({ follow } = await import("./store.fake.svelte.ts"));
	({ monitorsOf } = await import("./store.svelte.ts"));
});

const settled = async () => {
	for (let i = 0; i < 5; i++) {
		await new Promise((done) => setTimeout(done, 0));
		flushSync();
	}
};

describe("monitors store", () => {
	test("an effect using it reads each list once and keeps what it read", async () => {
		reads.length = 0;
		const store = monitorsOf("ws_once");
		const stop = follow(store, ["waiting", "flows", "cron"]);
		flushSync();
		await settled();
		expect(reads.length).toBe(3);
		expect([...store.loaded].sort()).toEqual(["cron", "flows", "waiting"]);
		stop();
		expect(store.loaded.size).toBe(0);
	});

	test("a list read again does not empty the store under an effect that started after another view", async () => {
		reads.length = 0;
		const store = monitorsOf("ws_flicker");
		// The Monitors page (or a tab's drafts line) holds the lists when the sidebar's row starts following them.
		const page = store.use(["waiting", "flows", "cron"]);
		await settled();
		const stop = follow(store, ["waiting", "flows", "cron"]);
		await settled();
		page();
		reads.length = 0;
		// A monitor changed: one list is read again.
		await store.load("flows");
		await settled();
		expect(reads).toEqual(["/v1/workspaces/{ws}/monitors/flows"]);
		expect([...store.loaded].sort()).toEqual(["cron", "flows", "waiting"]);
		stop();
	});
});
