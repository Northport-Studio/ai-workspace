import { describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { signRelease, verifyRelease } from "@yard/shared/release-signing";
import { tempDir } from "@yard/shared/testing";
import { autoUpdateOn, decideUpdate, type GuardPlan, loadHistory, record, runGuard, saveHistory, setAutoUpdate, UPDATE_POLICY, type UpdateHistory } from "./desktop-update.ts";
import { loadPersistedConfig, updatePersistedConfig } from "./persist.ts";
import { installUpdate } from "./update.ts";

const empty: UpdateHistory = { entries: [], failures: {} };
const now = new Date("2026-11-11T12:00:00.000Z");
const tmp = () => tempDir("yard-desktop-update-");

function keys() {
	const { publicKey, privateKey } = generateKeyPairSync("ed25519");
	return { pub: publicKey.export({ type: "spki", format: "der" }).toString("base64"), priv: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64") };
}

describe("when a desktop runner updates", () => {
	test("local mode requires separate online-update consent, including after an upgrade", () => {
		const dir = tmp();
		updatePersistedConfig(dir, { desktop: true, apiUrl: "http://127.0.0.1:8787", autoUpdate: true });
		expect(autoUpdateOn(dir)).toBe(false);
		setAutoUpdate(dir, true);
		expect(autoUpdateOn(dir)).toBe(true);
		setAutoUpdate(dir, false);
		expect(autoUpdateOn(dir)).toBe(false);
	});

	test("idle: at once; busy: when idle, and after 24 hours new turns wait", () => {
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: false, now, history: empty, signed: true })).toEqual({ action: "install" });
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: true, now, history: empty, signed: true })).toEqual({ action: "wait", drain: false, since: now.toISOString() });
		const waited: UpdateHistory = { ...empty, waiting: { version: "0.15.0", since: new Date(now.getTime() - UPDATE_POLICY.deadlineMs).toISOString() } };
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: true, now, history: waited, signed: true })).toMatchObject({ action: "wait", drain: true });
		// The deadline counts for the build it was started for, not a newer one.
		expect(decideUpdate({ latest: "0.16.0", current: "0.14.0", busy: true, now, history: waited, signed: true })).toMatchObject({ action: "wait", drain: false });
	});

	test("an unsigned build, or one that failed twice, is not installed", () => {
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: false, now, history: empty, signed: false })).toMatchObject({ action: "none", reason: expect.stringContaining("not signed") });
		let h = record(empty, { from: "0.14.0", to: "0.15.0", at: now.toISOString(), outcome: "rolled_back" });
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: false, now, history: h, signed: true })).toEqual({ action: "install" });
		h = record(h, { from: "0.14.0", to: "0.15.0", at: now.toISOString(), outcome: "rolled_back" });
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: false, now, history: h, signed: true })).toMatchObject({ action: "none" });
		expect(decideUpdate({ latest: "0.15.1", current: "0.14.0", busy: false, now, history: h, signed: true })).toEqual({ action: "install" });
	});

	test("with automatic updates off, a signed build is only offered until the person presses Update now", () => {
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: false, now, history: empty, signed: true, auto: false })).toEqual({ action: "offer" });
		// Never offered unsigned, nor when there is nothing newer.
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: false, now, history: empty, signed: false, auto: false })).toMatchObject({ action: "none" });
		expect(decideUpdate({ latest: "0.14.0", current: "0.14.0", busy: false, now, history: empty, signed: true, auto: false })).toEqual({ action: "none" });
		// "Update now" for this version: installs like an automatic update (when idle), this once.
		const asked: UpdateHistory = { ...empty, available: { version: "0.15.0", since: now.toISOString() }, installNow: "0.15.0" };
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: false, now, history: asked, signed: true, auto: false })).toEqual({ action: "install" });
		expect(decideUpdate({ latest: "0.15.0", current: "0.14.0", busy: true, now, history: asked, signed: true, auto: false })).toMatchObject({ action: "wait" });
		expect(decideUpdate({ latest: "0.16.0", current: "0.14.0", busy: false, now, history: asked, signed: true, auto: false })).toEqual({ action: "offer" });
		const done = record(asked, { from: "0.14.0", to: "0.15.0", at: now.toISOString(), outcome: "installed" });
		expect(done.available).toBeNull();
		expect(done.installNow).toBeNull();
	});

	test("the switch is saved in config.json, on unless turned off, and keeps the other settings", () => {
		const dir = tmp();
		updatePersistedConfig(dir, { desktop: true });
		expect(autoUpdateOn(dir)).toBe(true);
		setAutoUpdate(dir, false);
		expect(autoUpdateOn(dir)).toBe(false);
		expect(loadPersistedConfig(dir)).toMatchObject({ desktop: true, autoUpdate: false });
		setAutoUpdate(dir, true);
		expect(autoUpdateOn(dir)).toBe(true);
	});

	test("a signature holds only for its own file, checksum and key", () => {
		const k = keys();
		const sha = "a".repeat(64);
		const signature = signRelease(k.priv, "yard-darwin-arm64.tar.gz", sha);
		expect(verifyRelease({ name: "yard-darwin-arm64.tar.gz", sha256: sha, signature }, [k.pub])).toBe(true);
		expect(verifyRelease({ name: "yard-windows-x64.zip", sha256: sha, signature }, [k.pub])).toBe(false);
		expect(verifyRelease({ name: "yard-darwin-arm64.tar.gz", sha256: "b".repeat(64), signature }, [k.pub])).toBe(false);
		expect(verifyRelease({ name: "yard-darwin-arm64.tar.gz", sha256: sha, signature }, [keys().pub])).toBe(false);
		expect(verifyRelease({ name: "yard-darwin-arm64.tar.gz", sha256: sha }, [k.pub])).toBe(false);
	});

	test("an unsigned or wrongly signed build is refused before it is downloaded", async () => {
		const k = keys();
		let fetched = 0;
		const fetch = (async () => {
			fetched++;
			return new Response("x");
		}) as unknown as typeof globalThis.fetch;
		const file = { name: "yard-linux-x64.tar.gz", os: "linux", arch: "x64", size: 1, sha256: "c".repeat(64), url: "https://api.example.com/x" };
		const update = { current: "0.14.0", latest: "0.15.0", kind: "minor" as const, file };
		const exec = async () => ({ code: 0, stdout: "", stderr: "" });
		expect(await installUpdate(update, "/nonexistent/yard", exec, { fetch, requireSignature: [k.pub] }).catch((e: Error) => e.message)).toContain("not signed");
		expect(await installUpdate({ ...update, file: { ...file, signature: signRelease(keys().priv, file.name, file.sha256) } }, "/nonexistent/yard", exec, { fetch, requireSignature: [k.pub] }).catch((e: Error) => e.message)).toContain("does not match");
		expect(fetched).toBe(0);
	});
});

describe("the update guard", () => {
	const plan = (dataDir: string, deadlineIn: number): GuardPlan => ({ dataDir, target: "/x/yard", previous: "/x/yard.prev", from: "0.14.0", to: "0.15.0", deadline: new Date(Date.now() + deadlineIn).toISOString() });
	/** The guard, with putting the previous build back and restarting recorded in `calls`. */
	const guard = (dataDir: string, deadlineIn: number, calls: string[], deps: Omit<Parameters<typeof runGuard>[1], "restore" | "restart">) =>
		runGuard(plan(dataDir, deadlineIn), { restore: async () => void calls.push("restore"), restart: async () => void calls.push("restart"), ...deps });

	test("keeps the new build once it is online, and the app says so once", async () => {
		const dir = tmp();
		let polls = 0;
		const calls: string[] = [];
		const outcome = await guard(dir, 60_000, calls, {
			readStatus: () => (++polls < 3 ? { version: "0.15.0", connected: false } : { version: "0.15.0", connected: true }),
			sleep: async () => {},
		});
		expect(outcome).toBe("installed");
		expect(calls).toEqual([]);
		const h = loadHistory(dir);
		expect(h.entries).toEqual([{ from: "0.14.0", to: "0.15.0", at: expect.any(String), outcome: "installed" }]);
		expect(h.notice).toMatchObject({ to: "0.15.0" });
	});

	test("puts the previous build back when the new one is not online in time (YRD-UPDATE-001)", async () => {
		const dir = tmp();
		saveHistory(dir, { ...empty, waiting: { version: "0.15.0", since: now.toISOString() } });
		let t = Date.now();
		const calls: string[] = [];
		const outcome = await guard(dir, UPDATE_POLICY.onlineWithinMs, calls, {
			readStatus: () => ({ version: "0.14.0", connected: true }),
			now: () => t,
			sleep: async (ms) => void (t += ms),
		});
		expect(outcome).toBe("rolled_back");
		expect(calls).toEqual(["restore", "restart"]);
		const h = loadHistory(dir);
		expect(h.entries[0]).toMatchObject({ outcome: "rolled_back", to: "0.15.0" });
		expect(h.failures["0.15.0"]).toBe(1);
		expect(h.waiting).toBeUndefined();
	});
});
