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

	const proof = { claims: "e30", nonce: `${Date.now()}-${"0".repeat(32)}`, mac: "0".repeat(64) };
	const asked: [BoxSpec, string][] = [];
	for (const spec of [menu, billing, menu, workspace]) {
		const dir = join(memberDir, memberCliDir(spec));
		mkdirSync(dir, { recursive: true });
		const name = `${Date.now()}-${asked.length}`;
		writeFileSync(join(dir, `${name}.json`), JSON.stringify({ proof, request: { op: "whoami" } }));
		asked.push([spec, join(dir, `${name}.result.json`)]);
	}
	await until(() => asked.every(([, result]) => existsSync(result)));
	for (const [spec, result] of asked) expect(JSON.parse(readFileSync(result, "utf8"))).toEqual({ ok: true, data: { container: spec.container } });
	expect(calls.map((c) => c.container).sort()).toEqual(["billing", "menu", "menu", null].sort());
});
