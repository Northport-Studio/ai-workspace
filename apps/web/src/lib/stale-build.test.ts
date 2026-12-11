// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import { RELOAD_WINDOW_MS, reloadWhenStale, type StaleDeps } from "./stale-build.ts";

function deps(stale: boolean, start = 1_000_000) {
	const store = new Map<string, string>();
	const state = { reloads: 0, now: start };
	const d: StaleDeps = {
		check: async () => stale,
		reload: () => void state.reloads++,
		storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) },
		now: () => state.now,
	};
	return { d, state };
}

const missing = () => Promise.reject(new TypeError("error loading dynamically imported module: /_app/immutable/chunks/zY8Q4vle.js"));
const settled = (p: Promise<unknown>) => Promise.race([p.then(() => "resolved", () => "rejected"), new Promise((r) => setTimeout(() => r("pending"), 20))]);
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("reloadWhenStale", () => {
	test("passes a successful load through", async () => {
		const { d, state } = deps(true);
		expect(await reloadWhenStale(async () => 42, () => d)()).toBe(42);
		expect(state.reloads).toBe(0);
	});

	test("reloads into a newer build and stays pending", async () => {
		const { d, state } = deps(true);
		expect(await settled(reloadWhenStale(missing, () => d)())).toBe("pending");
		expect(state.reloads).toBe(1);
	});

	test("passes the error on when the build is current", async () => {
		const { d, state } = deps(false);
		await expect(reloadWhenStale(missing, () => d)()).rejects.toThrow("dynamically imported module");
		expect(state.reloads).toBe(0);
	});

	test("passes the error on when the version check fails", async () => {
		const { d, state } = deps(true);
		d.check = () => Promise.reject(new Error("offline"));
		await expect(reloadWhenStale(missing, () => d)()).rejects.toThrow("dynamically imported module");
		expect(state.reloads).toBe(0);
	});

	test("reloads once per window, so a half-published build cannot loop", async () => {
		const { d, state } = deps(true);
		const load = reloadWhenStale(missing, () => d);
		void load();
		await tick();
		expect(state.reloads).toBe(1);
		await expect(load()).rejects.toThrow("dynamically imported module");
		expect(state.reloads).toBe(1);
		state.now += RELOAD_WINDOW_MS;
		void load();
		await tick();
		expect(state.reloads).toBe(2);
	});

	test("reloads without storage", async () => {
		const { d, state } = deps(true);
		d.storage = null;
		expect(await settled(reloadWhenStale(missing, () => d)())).toBe("pending");
		expect(state.reloads).toBe(1);
	});
});
