/**
 * `yard runner connect` against a real API: the machine shows a code, the person confirms it in the browser and picks
 * who may use the machine, and the machine gets its setup tokens, which then connect a real runner. What the machine
 * keeps about its connections (Yard for desktop's list of organizations) holds no token.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import { connectRunner, forgetConnection, loadConnections, saveConnections, waitForConfirm } from "./cli/connect.ts";
import { bootStack, type Person, type TestStack } from "./testing/stack.ts";

let stack: TestStack;
let alex: Person;
let orgId: string;

beforeAll(async () => {
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
});
afterAll(() => stack.stop());

describe("connecting a runner from the machine", () => {
	test("the code confirmed in the browser gives the machine a personal and an organization runner, and they connect", async () => {
		let shown: { code: string; url: string } | null = null;
		const connecting = connectRunner(stack.api.url, "docker", "setup", {
			onCode: (code, url) => (shown = { code, url }),
			sleep: () => Bun.sleep(20),
		});
		while (!shown) await Bun.sleep(10);
		const { code, url } = shown as { code: string; url: string };
		expect(url).toContain(`/connect?code=${code}`);
		const request = await alex.json<{ machine: { mode: string; os: string }; orgs: { id: string; canShare: boolean }[] }>(`/v1/runners/connect/${code}`);
		expect(request.machine.mode).toBe("docker");
		expect(request.orgs).toEqual([expect.objectContaining({ id: orgId, canShare: true })]);
		await alex.json(`/v1/runners/connect/${code}/approve`, { json: { personal: true, orgIds: [orgId] } });

		const result = await connecting;
		if (!result.ok) throw new Error(result.reason);
		expect(result.registrations.map((r) => [r.scope, r.orgId])).toEqual([["personal", null], ["org", orgId]]);

		// The organization's setup token connects a real runner, which shows online in the organization.
		const org = result.registrations[1]!;
		await stack.connectRunner(org.token);
		const runners = await alex.json<{ runners: { id: string; online: boolean }[] }>(`/v1/orgs/${orgId}/runners`);
		expect(runners.runners.find((r) => r.id === org.runnerId)?.online).toBe(true);

		const dir = tempDir("yard-connect-");
		saveConnections(dir, result.registrations.map((r, i) => ({ runnerId: r.runnerId, name: r.name, scope: r.scope, orgId: r.orgId, orgSlug: r.orgSlug, orgName: r.orgName, local: i === 0 ? "default" : r.orgId!, at: new Date().toISOString() })));
		expect(readFileSync(join(dir, "connections.json"), "utf8")).not.toContain("yrs_");
		expect(loadConnections(dir).map((c) => c.orgName)).toEqual([null, "Northport"]);
		forgetConnection(dir, orgId);
		expect(loadConnections(dir).map((c) => c.scope)).toEqual(["personal"]);
	}, 30_000);

	test("a connection refused in the browser ends with the reason, and nothing is made", async () => {
		let code: string | null = null;
		const connecting = connectRunner(stack.api.url, "direct", "setup", { onCode: (c) => (code = c), sleep: () => Bun.sleep(20) });
		while (!code) await Bun.sleep(10);
		await alex.json(`/v1/runners/connect/${code}/deny`, { method: "POST", json: {} });
		expect(await connecting).toEqual({ ok: false, reason: "the connection was refused in the browser" });
	}, 30_000);

	test("Yard for desktop's web app approves the code, and the computer keeps nothing until the person says yes on it", async () => {
		for (const yes of [false, true]) {
			let code: string | null = null;
			let asked: string[] | null = null;
			const connecting = connectRunner(stack.api.url, "docker", "connect", {
				onCode: (c) => (code = c),
				confirm: async (regs) => ((asked = regs.map((r) => r.scope)), yes),
				sleep: () => Bun.sleep(20),
			});
			while (!code) await Bun.sleep(10);
			await alex.json(`/v1/connect/${code}/approve`, { json: { runner: true, personal: true, orgIds: [] } });
			const result = await connecting;
			expect(asked as string[] | null).toEqual(["personal"]);
			if (yes) expect(result.ok && !!result.key && result.registrations.length === 1).toBe(true);
			else expect(result).toEqual({ ok: false, reason: "it was not confirmed on this computer" });
		}
	}, 30_000);

	test("--confirm-file: the answer written by the app is read once and removed", async () => {
		const file = join(tempDir("yard-confirm-"), "connect-confirm");
		let now = 0;
		const waiting = waitForConfirm(file, 1000, async (ms) => void (now += ms), () => now);
		writeFileSync(file, "yes\n");
		expect(await waiting).toBe(true);
		expect(existsSync(file)).toBe(false);
		writeFileSync(file, "no\n");
		expect(await waitForConfirm(file, 1000, async (ms) => void (now += ms), () => now)).toBe(false);
		now = 0;
		expect(await waitForConfirm(file, 1000, async (ms) => void (now += ms), () => now)).toBe(false);
	});
});
