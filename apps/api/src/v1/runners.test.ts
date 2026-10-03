import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sha256Hex } from "@yard/shared";
import type { LinkMessage } from "@yard/shared/protocol";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.dev", "Alex Kim");
	orgId = (await body(await owner.post("/v1/orgs", { name: "Northport" }))).id;
});
afterAll(() => t.close());

const hashOf = async (id: string) => (await t.deps.db.query.runner.findFirst({ where: (r, { eq }) => eq(r.id, id) }))!.tokenHash;

/** A connected runner that answers `runner.rotateToken` the way it is told to. */
function fakeRunner(runnerId: string, answer: (token: string) => { ok: true; fromEnv: boolean } | { code: string }) {
	const closed: { code: number; reason: string }[] = [];
	const socket = {
		send(message: LinkMessage) {
			if (message.type !== "rpc.req" || message.method !== "runner.rotateToken") return;
			const result = answer((message.params as { token: string }).token);
			queueMicrotask(() =>
				void t.deps.links.receive(runnerId, "code" in result ? { type: "rpc.res", id: message.id, ok: false, error: { code: result.code, message: result.code } } : { type: "rpc.res", id: message.id, ok: true, result }),
			);
		},
		close(code: number, reason: string) {
			closed.push({ code, reason });
			t.deps.links.detach(runnerId, socket);
		},
	};
	t.deps.links.attach(runnerId, socket, { capabilities: { os: "linux", arch: "x64", hostname: "fake", cpus: 1, memBytes: 1, docker: null, gpu: [], driver: "process", posixMode: "off" } as never, version: "0.9.0", instance: "fake" });
	return { closed };
}

describe("runner tokens", () => {
	test("the register dialog's names are the API's: lowercase letters, numbers and dashes, 3 to 40", async () => {
		for (const name of ["my pc", "-edge", "ab", "a".repeat(41), "under_score"]) expect((await owner.post(`/v1/orgs/${orgId}/runners`, { name })).status).toBe(400);
		expect((await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "  My-PC-01 " }))).runner.name).toBe("my-pc-01");
	});

	test("rotating an online runner's token hands it the new one first, then revokes the old one", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "online-01" }));
		let received = "";
		const fake = fakeRunner(created.runner.id, (token) => ((received = token), { ok: true, fromEnv: true }));
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/rotate-token`, {});
		expect(res.status).toBe(200);
		const rotated = await body(res);
		expect(rotated).toMatchObject({ delivered: true, fromEnv: true });
		expect(received).toBe(rotated.token);
		expect(await hashOf(created.runner.id)).toBe(await sha256Hex(rotated.token));
		expect(rotated.compose.env).toContain(`RUNNER_TOKEN=${rotated.token}`);
		// It took the new token, so its connection stays.
		expect(fake.closed).toEqual([]);
		expect(t.deps.links.isOnline(created.runner.id)).toBe(true);
	});

	test("a runner that cannot take the new token (too old, or it failed to save it) is revoked anyway and disconnected", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "older-01" }));
		const fake = fakeRunner(created.runner.id, () => ({ code: "unknown_method" }));
		const rotated = await body(await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/rotate-token`, {}));
		expect(rotated.delivered).toBe(false);
		expect(await hashOf(created.runner.id)).toBe(await sha256Hex(rotated.token));
		expect(fake.closed.map((c) => c.code)).toEqual([4003]);
		expect(rotated.command).toBe(`yard runner up --api ${t.deps.env.PUBLIC_API_URL} --token ${rotated.token}`);
	});

	test("only this organization's admins rotate its runners' tokens", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "guarded-01" }));
		const before = await hashOf(created.runner.id);
		const outsider = await t.signUp("mallory@elsewhere.dev");
		const other = (await body(await outsider.post("/v1/orgs", { name: "Elsewhere" }))).id;
		expect((await outsider.post(`/v1/orgs/${other}/runners/${created.runner.id}/rotate-token`, {})).status).toBe(404);
		expect((await outsider.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/rotate-token`, {})).status).toBe(404);
		expect((await outsider.post(`/v1/admin/runners/${created.runner.id}/rotate-token`, {})).status).toBe(403);
		expect(await hashOf(created.runner.id)).toBe(before);
	});
});
