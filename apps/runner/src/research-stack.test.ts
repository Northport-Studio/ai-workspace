import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { eq } from "../../api/node_modules/drizzle-orm/index.js";
import { researchUse } from "../../api/src/db/schema/index.ts";
import type { AgentAccount, AgentLoginState, AskSessionDto, ConversationMessageDto } from "@yard/shared/contract";
import type { BoxSpec } from "./box/driver.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

/**
 * `yard research …` in a box against the real API and a real runner (W19): the process driver's boxes (Docker is not
 * needed), the runner relaying `$YARD_RUN_DIR/cli` to the API's `box.call`, and the real `docker/box/yard.ts` run as
 * a subprocess with a turn's box session. The research doc is written into the project's files by the runner's doc
 * rooms. Then an Ask question handed to the scripted agent runs `yard research show` in its own turn, and the answer's
 * run card carries the research that turn used.
 */
// Each `yard` is a bun process and a round trip through the runner's relay.
setDefaultTimeout(60_000);

let stack: TestStack;
let alex: Person;
let hannah: Person;
let orgId: string;
let shop: string;
let billing: string;
let runner: Awaited<ReturnType<TestStack["startRunner"]>>;
const releases: (() => void)[] = [];
const YARD = join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts");

/** A project's own box, with the relay answering it, as while a turn runs there. */
function boxOf(workspaceId: string): BoxSpec {
	const spec = runner.test.runner.boxes.spec(runner.test.runner.account(workspaceId), null);
	releases.push(runner.test.runner.boxCli.hold(spec));
	mkdirSync(join(spec.runDir, "cli"), { recursive: true });
	return spec;
}
/** Runs the real `yard` in `box` for `who`, with the session a turn `turn` there gets. */
async function yard(box: BoxSpec, argv: string[], opts: { who?: Person; turn?: string; stdin?: string } = {}) {
	const session = stack.api.deps.boxSessions.issue({ userId: (opts.who ?? alex).id, workspaceId: box.workspaceId, container: null, kind: "turn", ref: opts.turn ?? "trn_stack_1", ttlMs: 60_000 });
	// None of this process's own `YARD_*` (run inside a box, its `YARD_CLI_DIR` would send the request to that box's relay).
	const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("YARD_")));
	const proc = Bun.spawn(["bun", YARD, ...argv], {
		env: { ...env, YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir },
		cwd: box.home,
		...(opts.stdin !== undefined ? { stdin: new Blob([opts.stdin]) } : {}),
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, out, err };
}
const usesOf = (researchId: string) => stack.api.deps.db.select().from(researchUse).where(eq(researchUse.researchId, researchId));

const NOTES = "Shadow maps cast shadows in real time [1].\n\n## Details\n\n### Cascades\n\nSplit the view frustum into 3-4 cascades.\n";
let shopBox: BoxSpec;
let billingBox: BoxSpec;
let csm = "";

beforeAll(async () => {
	stack = await bootStack({ YARD_ENABLE_FAKE_AGENT: "1" });
	alex = await stack.signUp("alex@northport.dev", "Alex K");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const invite = await alex.json<{ url: string }>(`/v1/orgs/${orgId}/invites`, { json: { role: "member" } });
	hannah = await stack.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.json(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, { method: "POST", json: {} });
	runner = await stack.startRunner(alex, orgId);
	const made = async (name: string) => {
		const id = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name, runnerId: runner.runnerId } })).id;
		await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${id}`)).status === "ready", 15_000, "workspace");
		return id;
	};
	shop = await made("Shop");
	billing = await made("Billing");
	await alex.json(`/v1/workspaces/${shop}/share/members/${hannah.id}`, { method: "PUT", json: { role: "viewer" } });
	shopBox = boxOf(shop);
	billingBox = boxOf(billing);
	writeFileSync(join(shopBox.home, "notes.md"), NOTES);
}, 120_000);
afterAll(async () => {
	for (const release of releases) release();
	await stack.stop();
});

describe("yard research in a box, against the real API and runner", () => {
	test("new files research in the box's project, its doc written by the runner", async () => {
		const r = await yard(shopBox, ["research", "new", "Cascaded shadow maps", "--layer", "topic", "--category", "Rendering/Shadows", "--file", "notes.md", "--source", "GPU Gems 3 https://developer.nvidia.com/gpugems/gpugems3", "--tag", "shadows"]);
		expect(r.err).toBe("");
		expect(r.code).toBe(0);
		csm = r.out.match(/^Filed (res_\w+)\s+Cascaded shadow maps under Rendering\/Shadows \(this project\)$/m)?.[1] ?? "";
		expect(csm).toMatch(/^res_/);
		// The doc is in the project's files (the runner's rooms), read back through the API.
		const shown = await alex.json<{ markdown: string | null }>(`/v1/research/${csm}`);
		expect(shown.markdown ?? "").toContain("Split the view frustum");
	});

	test("search and list find it in its project; another project's box does not see it until it is shared", async () => {
		const found = await yard(shopBox, ["research", "search", "shadow", "cascaded"]);
		expect(found.code).toBe(0);
		expect(found.out).toMatch(new RegExp(`${csm}\\s+v1\\s+topic\\s+own\\s+Rendering/Shadows\\s+Cascaded shadow maps`));
		const listed = await yard(shopBox, ["research", "list"]);
		expect(listed.out).toContain(csm);
		expect((await yard(billingBox, ["research", "search", "shadow"])).out).not.toContain(csm);

		const shared = await yard(shopBox, ["research", "share", csm, "--scope", "projects", "--to", billing]);
		expect(shared.code).toBe(0);
		expect(shared.out.trim()).toBe(`${csm} is shared as projects with 1 project.`);
		const there = await yard(billingBox, ["research", "search", "shadow"]);
		expect(there.out).toMatch(new RegExp(`${csm}\\s+v1\\s+topic\\s+shared`));
	});

	test("show prints the doc and its sources and records a use with the turn; cite records another", async () => {
		const shown = await yard(shopBox, ["research", "show", csm, "--depth", "details"], { turn: "trn_show" });
		expect(shown.code).toBe(0);
		expect(shown.out).toContain(`${csm}  Cascaded shadow maps`);
		expect(shown.out).toContain("topic · Rendering/Shadows · v1");
		expect(shown.out).toContain("Split the view frustum into 3-4 cascades.");
		expect(shown.out).toContain("[1] GPU Gems 3 https://developer.nvidia.com/gpugems/gpugems3");
		const cited = await yard(shopBox, ["research", "cite", csm], { turn: "trn_cite" });
		expect(cited.out.trim()).toBe(`Recorded the use of ${csm}.`);
		const uses = await usesOf(csm);
		expect(uses.map((u) => [u.runId, u.projectId, u.version]).sort()).toEqual([
			["trn_cite", shop, 1],
			["trn_show", shop, 1],
		]);
	});

	test("update makes v2 from stdin; a viewer cannot file or revise; unknown research is not found", async () => {
		const updated = await yard(shopBox, ["research", "update", csm, "-"], { stdin: `${NOTES}\n### Stabilising\n\nSnap each cascade to texels.\n` });
		expect(updated.code).toBe(0);
		expect(updated.out.trim()).toBe(`${csm} is now v2`);
		expect((await yard(shopBox, ["research", "show", csm, "--depth", "details"])).out).toContain("Snap each cascade to texels.");

		const denied = await yard(shopBox, ["research", "new", "Hannah's notes", "--layer", "topic", "--category", "Rendering", "--file", "notes.md"], { who: hannah });
		expect(denied.code).not.toBe(0);
		expect(denied.err).toMatch(/view|edit|permission|not allowed/i);
		expect((await yard(shopBox, ["research", "update", csm, "-"], { who: hannah, stdin: "x" })).code).not.toBe(0);
		const missing = await yard(shopBox, ["research", "show", "res_nothing_here"]);
		expect(missing.code).not.toBe(0);
		expect(missing.err).toMatch(/no research|not found/i);
	});

	test("an Ask answer's run card carries the research the agent's turn used", async () => {
		const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "fake" } });
		await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`, { json: {} });
		await until(async () => (await alex.json<AgentLoginState>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code", 10_000, "the sign-in");
		await alex.json(`/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" } });
		await until(async () => (await alex.json<{ accounts: AgentAccount[] }>("/v1/agent-accounts")).accounts[0]?.status === "active", 10_000, "the agent");

		const session = await alex.json<AskSessionDto>(`/v1/orgs/${orgId}/ask`, { json: { lookingAt: [], fresh: true, projectId: shop } });
		const conv = session.conversation!.id;
		const question = await alex.json<ConversationMessageDto>(`/v1/conversations/${conv}/messages`, { json: { body: `@fake-agent What do we know about shadows?\n@@yard research show ${csm}\n@@say Cascades, see the research.`, attachments: [], alsoInChannel: false } });
		// The answer is a reply in the question's thread.
		const messages = async () => (await alex.json<{ messages: ConversationMessageDto[] }>(`/v1/conversations/${conv}/messages?limit=50&thread=${question.id}`)).messages;
		await until(async () => (await messages()).some((m) => m.byAgent && m.run?.status === "succeeded" && m.run.research.length > 0), 90_000, "the answer's run with its research");
		const answer = (await messages()).find((m) => m.byAgent && m.run)!;
		expect(answer.run!.research).toEqual([{ id: csm, title: "Cascaded shadow maps", layer: "topic", version: 2, docId: expect.any(String), homeProjectId: shop }]);
		// The use is the agent's real turn (the run's), not a test session's.
		const turn = (await usesOf(csm)).map((u) => u.runId).find((id) => id !== "trn_show" && id !== "trn_cite");
		expect(turn).toBeTruthy();
	}, 120_000);
});
