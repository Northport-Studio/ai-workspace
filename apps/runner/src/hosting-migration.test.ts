/**
 * A machine that ran a hoster, after the update (docs/hosting.md, Migration):
 * the API's migration made its hoster a runner with the same id, token hash
 * and device pin; on the machine, the runner's first start moves
 * `hoster.json` (and the hoster's device key) into its own config. It then
 * connects over /ws/runner with the old token, proves the machine it is
 * pinned to without waiting for an admin, and its apps still point at it.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256Hex } from "@yard/shared";
import { loadDevice } from "./device.ts";
import { hostExec } from "./exec.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let orgId: string;
let runner: TestRunner | null = null;

const schema = async () => (await import(join(import.meta.dir, "..", "..", "api", "src", "db", "schema", "index.ts"))) as typeof import("../../api/src/db/schema/index.ts");

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
});
afterAll(async () => {
	await runner?.stop();
	await stack.stop();
});

test("a former hoster's machine reconnects as its runner with the old token, on the machine it is pinned to", async () => {
	const { runner: runnerTable, hostingDomain } = await schema();
	const db = stack.api.deps.db;

	// The machine as the hoster left it: hoster.json with its token, and its device key in the hoster's directory.
	const data = mkdtempSync(join(tmpdir(), "yard-former-hoster-"));
	const token = `yhs_${"a".repeat(43)}`;
	mkdirSync(join(data, "hoster"), { recursive: true });
	writeFileSync(join(data, "hoster", "hoster.json"), JSON.stringify({ apiUrl: stack.url, token, domain: "preview.northport.dev", listen: "127.0.0.1:0", tls: "off" }), { mode: 0o600 });
	const device = await loadDevice(join(data, "hoster"), hostExec);

	// The API as its migration left it: the hoster's row is a hosting-only runner, pinned, its domain verified.
	await db.insert(runnerTable).values({ id: "hst_formerhoster0000000000000", scope: "org", orgId, name: "preview-01", tokenHash: await sha256Hex(token), devicePublicKey: device.info.publicKey, deviceMachineIdHash: device.info.machineIdHash, deviceHostname: device.info.hostname, devicePinnedAt: new Date(), hostingEnabled: true, hostingDomain: "preview.northport.dev", acceptsWorkspaces: false });
	await db.insert(hostingDomain).values({ runnerId: "hst_formerhoster0000000000000", domain: "preview.northport.dev", token: "f".repeat(32), status: "verified", method: "migrated", verifiedAt: new Date() });

	// `yard update`, then the runner starts on that data directory: its config is read, and the hoster's moves in.
	runner = createTestRunner({ RUNNER_DATA_DIR: data });
	expect(runner.config.token).toBe(token);
	expect(runner.config.apiUrl).toBe(stack.url);
	expect(runner.config.hosting.listen).toBe("127.0.0.1:0");
	expect(existsSync(join(data, "hosting", "hoster.json.migrated"))).toBe(true);
	const link = runner.runner.connect(stack.url, runner.config.token!, { backoffMinMs: 40 });
	await link.waitUntilConnected(10_000);
	expect(link.runnerId).toBe("hst_formerhoster0000000000000");

	// Same machine, same key: no device change waits for an admin, and the runner shows online with hosting on.
	const listed = await alex.json<{ runners: { id: string; online: boolean; device: { state: string; change: unknown } | null; hosting: { enabled: boolean; domain: string | null; domainStatus: string | null; acceptsWorkspaces: boolean } }[] }>(`/v1/orgs/${orgId}/runners`);
	const me = listed.runners.find((r) => r.id === "hst_formerhoster0000000000000")!;
	expect(me).toMatchObject({ online: true, device: { state: "pinned", change: null }, hosting: { enabled: true, domain: "preview.northport.dev", domainStatus: "verified", acceptsWorkspaces: false } });
	// It is told its hosting settings on welcome, with the verified domain.
	await until(() => runner!.runner.hosting.state.enabled, 8000, "hosting.configure on welcome");
}, 60_000);
