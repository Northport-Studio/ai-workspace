/**
 * Hosters, first slice: a hoster enrols with its token, proves its machine,
 * shows as online, and serves its domain with the built-in static app.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDevice } from "./device.ts";
import { hostExec } from "./exec.ts";
import { type HosterDaemon, startHoster } from "./hoster/daemon.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let root: Person;
let orgId: string;
const running: HosterDaemon[] = [];

/** A hoster process on a machine of its own (its own data directory and machine id). */
function hosterOn(token: string, machine: string, dir = mkdtempSync(join(tmpdir(), "yard-hoster-")), domain = "preview.northport.dev") {
	const daemon = startHoster({ apiUrl: stack.url, token, domain, listen: "127.0.0.1:0", tls: "off" }, { device: () => loadDevice(dir, hostExec, { machineId: machine, hostname: machine }), backoffMinMs: 50 });
	running.push(daemon);
	return { daemon, dir };
}

type Listed = { id: string; name: string; online: boolean; domain: string | null; device: string; hostname: string | null };
const hosters = async () => (await alex.json<{ hosters: Listed[] }>(`/v1/orgs/${orgId}/hosters`)).hosters;

beforeAll(async () => {
	stack = await bootStack({ IGNORE_INITIAL_ADMIN: "force" });
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	root = await stack.signUp("root@northport.dev", "Root Admin");
	expect((await root.request("/v1/admin/claim", { method: "POST", json: {} })).status).toBe(200);
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
});
afterAll(async () => {
	for (const d of running) d.stop();
	await stack.stop();
});

describe("hosters", () => {
	test("a hoster enrols, pins its machine, shows online, and serves hello.<domain>", async () => {
		const created = await alex.json<{ hoster: { id: string }; token: string; command: string }>(`/v1/orgs/${orgId}/hosters`, { json: { name: "preview-01" } });
		expect(created.command).toContain(`--token ${created.token}`);
		const { daemon } = hosterOn(created.token, "box-a");
		await until(() => daemon.connected(), 8000, "the hoster to connect");
		expect((await hosters())[0]).toMatchObject({ name: "preview-01", online: true, domain: "preview.northport.dev", device: "pinned", hostname: "box-a" });

		const at = (host: string, path = "/") => fetch(`http://127.0.0.1:${daemon.port}${path}`, { headers: { host } });
		const hello = await at("hello.preview.northport.dev");
		expect(hello.status).toBe(200);
		expect(await hello.text()).toContain("It works");
		expect((await (await at("yard.preview.northport.dev", "/healthz")).json()) as object).toMatchObject({ hoster: "yard", connected: true });
		expect((await at("someapp.preview.northport.dev")).status).toBe(404);
	});

	test("another machine with the token is refused until Reset device; a wrong token is fatal", async () => {
		const created = await alex.json<{ hoster: { id: string }; token: string }>(`/v1/orgs/${orgId}/hosters`, { json: { name: "preview-02" } });
		const first = hosterOn(created.token, "box-b", undefined, "two.northport.dev");
		await until(() => first.daemon.connected(), 8000, "the first machine");
		first.daemon.stop();

		const other = hosterOn(created.token, "box-c", undefined, "two.northport.dev");
		await until(() => other.daemon.fatal() !== null, 8000, "the other machine to be refused");
		expect(other.daemon.fatal()).toContain("Reset device");
		other.daemon.stop();

		await alex.json(`/v1/orgs/${orgId}/hosters/${created.hoster.id}/reset-device`, { method: "POST" });
		const moved = hosterOn(created.token, "box-c", undefined, "two.northport.dev");
		await until(() => moved.daemon.connected(), 8000, "the new machine after the reset");
		expect((await hosters()).find((h) => h.name === "preview-02")).toMatchObject({ online: true, hostname: "box-c" });

		const wrong = hosterOn("yhs_not_a_token", "box-d", undefined, "two.northport.dev");
		await until(() => wrong.daemon.fatal() !== null, 8000, "a wrong token to be refused");
		expect(wrong.daemon.fatal()).toContain("token");
	});

	test("rotating the token disconnects the hoster; the old token no longer gets in", async () => {
		const created = await alex.json<{ hoster: { id: string }; token: string }>(`/v1/orgs/${orgId}/hosters`, { json: { name: "preview-03" } });
		const { daemon, dir } = hosterOn(created.token, "box-e", undefined, "three.northport.dev");
		await until(() => daemon.connected(), 8000, "connect");
		const rotated = await alex.json<{ token: string }>(`/v1/orgs/${orgId}/hosters/${created.hoster.id}/rotate-token`, { method: "POST" });
		await until(() => daemon.fatal() !== null, 8000, "the old token to stop working");
		const again = hosterOn(rotated.token, "box-e", (() => {
			const next = mkdtempSync(join(tmpdir(), "yard-hoster-"));
			copyFileSync(join(dir, "device.key"), join(next, "device.key"));
			return next;
		})(), "three.northport.dev");
		await until(() => again.daemon.connected(), 8000, "the same machine with the new token");
	});

	test("an official hoster is bound to its declared domain, shows to every org, and no other hoster can take the domain", async () => {
		const official = await root.json<{ hoster: { id: string; kind: string }; token: string; command: string }>("/v1/admin/hosters", { json: { name: "official-01", domain: "official.example.net" } });
		expect(official.hoster.kind).toBe("official");
		expect(official.command).toContain("--domain official.example.net");

		// Its token with another domain is refused, and never goes online.
		const wrong = hosterOn(official.token, "box-f", undefined, "other.example.net");
		await until(() => wrong.daemon.fatal() !== null, 8000, "the hoster to be refused another domain");
		wrong.daemon.stop();
		expect((await hosters()).find((h) => h.id === official.hoster.id)).toMatchObject({ online: false, domain: "official.example.net" });

		const right = hosterOn(official.token, "box-f", undefined, "official.example.net");
		await until(() => right.daemon.connected(), 8000, "the official hoster with its own domain");
		// A member of another organization sees it too, as an official hoster.
		expect((await hosters()).find((h) => h.id === official.hoster.id)).toMatchObject({ online: true, domain: "official.example.net" });

		// An org hoster cannot take the domain; registering a second official one for it is refused.
		const org = await alex.json<{ token: string }>(`/v1/orgs/${orgId}/hosters`, { json: { name: "preview-04" } });
		const taken = hosterOn(org.token, "box-g", undefined, "official.example.net");
		await until(() => taken.daemon.fatal() !== null, 8000, "an org hoster to be refused the official domain");
		taken.daemon.stop();
		await expect(root.json("/v1/admin/hosters", { json: { name: "official-02", domain: "Official.Example.net" } })).rejects.toThrow();

		// Org admins cannot rotate, reset or remove it.
		for (const [method, suffix] of [["POST", "/rotate-token"], ["POST", "/reset-device"], ["DELETE", ""]] as const) {
			await expect(alex.json(`/v1/orgs/${orgId}/hosters/${official.hoster.id}${suffix}`, { method })).rejects.toThrow();
		}
		await root.json(`/v1/admin/hosters/${official.hoster.id}`, { method: "DELETE" });
		expect((await hosters()).some((h) => h.id === official.hoster.id)).toBe(false);
	});
});
