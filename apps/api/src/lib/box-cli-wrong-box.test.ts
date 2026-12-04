/**
 * A good session of this workspace that reaches `box.call` from another box (a runner older than 0.56.0 lets every box
 * of a member sweep one request folder): still refused, but said for what it is, while an unknown, forged or
 * other-workspace session keeps "Yard does not know this box's session".
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BoxCliOp, type RunnerCapabilities } from "@yard/shared/protocol";
import { container, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli, MEMBER_CLI_RUNNER_VERSION } from "./box-cli.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let otherWsId: string;
let runnerId: string;
let cli: BoxCli;
let runnerVersion: string | null = "0.55.0";
const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

type Answer = { ok: true } | { ok: false; code: string; error: string };
/** What the runner relays as found in the box of project `foundIn`, with a session issued for `issuedFor`. */
function call(issuedFor: { workspaceId: string; container: string | null }, foundIn: string | null, session?: string): Promise<Answer> {
	const token = session ?? t.deps.boxSessions.issue({ userId: alex.id, workspaceId: issuedFor.workspaceId, container: issuedFor.container, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: foundIn, session: token, request: BoxCliOp.parse({ op: "whoami" }) }).then(
		() => ({ ok: true }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.55.0", capabilities: caps }).returning();
	runnerId = r!.id;
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", runnerId, createdBy: alex.id }).returning();
	wsId = ws!.id;
	const [other] = await t.deps.db.insert(workspace).values({ orgId, slug: "borealis", name: "Borealis", status: "ready", runnerId, createdBy: alex.id }).returning();
	otherWsId = other!.id;
	for (const slug of ["menu", "orders"]) await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title: slug, instructions: slug, status: "ready", createdBy: alex.id });
	t.deps.links.capabilities = () => caps;
	t.deps.links.version = () => runnerVersion;
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("box.call from the wrong box", () => {
	test("the session's own box is answered", async () => {
		expect(await call({ workspaceId: wsId, container: "menu" }, "menu")).toEqual({ ok: true });
	});

	test("an outdated runner is named, with the version to update to", async () => {
		runnerVersion = "0.55.0";
		const answer = await call({ workspaceId: wsId, container: "menu" }, "orders");
		expect(answer).toMatchObject({ ok: false, code: "runner_outdated" });
		if (!answer.ok) {
			expect(answer.error).toContain("(0.55.0)");
			expect(answer.error).toContain(`${MEMBER_CLI_RUNNER_VERSION} or newer`);
		}
		// The workspace's box and a project's box are other boxes too.
		expect(await call({ workspaceId: wsId, container: null }, "menu")).toMatchObject({ ok: false, code: "runner_outdated" });
		expect(await call({ workspaceId: wsId, container: "menu" }, null)).toMatchObject({ ok: false, code: "runner_outdated" });
	});

	test("on a current runner it is refused as from another box", async () => {
		runnerVersion = MEMBER_CLI_RUNNER_VERSION;
		expect(await call({ workspaceId: wsId, container: "menu" }, "orders")).toMatchObject({ ok: false, code: "wrong_box" });
		runnerVersion = null;
		expect(await call({ workspaceId: wsId, container: "menu" }, "orders")).toMatchObject({ ok: false, code: "wrong_box" });
	});

	test("an unknown, forged or other-workspace session is still not known", async () => {
		runnerVersion = "0.55.0";
		const unknown = "Yard does not know this box's session";
		const forged = `${t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: "menu", kind: "turn", ref: "turn-1", ttlMs: 60_000 }).split(".")[0]}.forged`;
		for (const answer of [
			await call({ workspaceId: wsId, container: "menu" }, "orders", "bs_nothing"),
			await call({ workspaceId: wsId, container: "menu" }, "orders", forged),
			await call({ workspaceId: otherWsId, container: "menu" }, "orders"),
			await call({ workspaceId: otherWsId, container: "menu" }, "menu"),
		]) {
			expect(answer).toMatchObject({ ok: false, code: "not_found" });
			if (!answer.ok) expect(answer.error).toContain(unknown);
		}
	});
});
