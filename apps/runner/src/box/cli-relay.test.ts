import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "bun:test";
import { type BoxCliCall, BoxCliRelay } from "./cli-relay.ts";
import { type BoxSpec, memberCliDir } from "./driver.ts";

const relays: BoxCliRelay[] = [];
afterEach(() => {
	for (const relay of relays.splice(0)) relay.stop();
});

async function until(check: () => boolean, ms = 5_000): Promise<void> {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error("timed out");
		await Bun.sleep(25);
	}
}

/** A proof as the box's `yard` writes it: the session's public half names the box's project (none for the workspace's). */
function proofFor(container: string | null) {
	const claims = Buffer.from(JSON.stringify({ userId: "usr_a", workspaceId: "ws_1", ...(container ? { container } : {}), kind: "turn", ref: "t1", exp: 0 })).toString("base64url");
	return { claims, nonce: `${Date.now()}-${"0".repeat(32)}`, mac: "0".repeat(64) };
}

test("a folder shared by two boxes (a runner before 0.56.0): each answers only its own box's requests", async () => {
	const memberDir = mkdtempSync(join(tmpdir(), "yard-member-"));
	const member = { id: "usr_a", user: "ym-1-a", uid: 62005, dir: memberDir };
	// Both boxes look in the same folder, as every box did when it was `run/cli` for all of them.
	const box = (container: string) => ({ id: "shared", workspaceId: "ws_1", container, runDir: mkdtempSync(join(tmpdir(), "yard-run-")), member }) as unknown as BoxSpec;
	const menu = box("menu");
	const calls: BoxCliCall[] = [];
	const relay = new BoxCliRelay(async (params) => {
		calls.push(params);
		return { ok: true, data: {} };
	});
	relays.push(relay);
	relay.hold(menu);
	const dir = join(memberDir, memberCliDir(menu));
	mkdirSync(dir, { recursive: true });
	const foreign = join(dir, `${Date.now()}-billing.json`);
	writeFileSync(foreign, JSON.stringify({ proof: proofFor("billing"), request: { op: "whoami" } }));
	writeFileSync(join(dir, `${Date.now()}-menu.json`), JSON.stringify({ proof: proofFor("menu"), request: { op: "whoami" } }));
	await until(() => calls.length === 1);
	await Bun.sleep(600);
	// The other box's request is still there, untouched, and was never sent.
	expect(calls.map((c) => c.container)).toEqual(["menu"]);
	expect(existsSync(foreign)).toBe(true);
	expect(existsSync(foreign.replace(/\.json$/, ".result.json"))).toBe(false);
});

test("a member working in two boxes gets each request answered as from the box it was made in", async () => {
	// One member directory for the whole workspace, as every box mounts it at `/home/members/<member>`.
	const memberDir = mkdtempSync(join(tmpdir(), "yard-member-"));
	const member = { id: "usr_a", user: "ym-1-a", uid: 62005, dir: memberDir };
	const box = (container: string | null) => ({ id: container ? `ctr-ws_1-${container}` : "ws-ws_1", workspaceId: "ws_1", container, runDir: mkdtempSync(join(tmpdir(), "yard-run-")), member }) as unknown as BoxSpec;
	const calls: BoxCliCall[] = [];
	const relay = new BoxCliRelay(async (params) => {
		calls.push(params);
		return { ok: true, data: { container: params.container } };
	});
	relays.push(relay);
	const workspace = box(null);
	const menu = box("menu");
	const billing = box("billing");
	for (const spec of [workspace, menu, billing]) relay.hold(spec);

	const asked: [BoxSpec, string][] = [];
	for (const spec of [menu, billing, menu, workspace]) {
		const dir = join(memberDir, memberCliDir(spec));
		mkdirSync(dir, { recursive: true });
		const name = `${Date.now()}-${asked.length}`;
		writeFileSync(join(dir, `${name}.json`), JSON.stringify({ proof: proofFor(spec.container), request: { op: "whoami" } }));
		asked.push([spec, join(dir, `${name}.result.json`)]);
	}
	await until(() => asked.every(([, result]) => existsSync(result)));
	for (const [spec, result] of asked) expect(JSON.parse(readFileSync(result, "utf8"))).toEqual({ ok: true, data: { container: spec.container } });
	expect(calls.map((c) => c.container).sort()).toEqual(["billing", "menu", "menu", null].sort());
});
