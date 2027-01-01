/**
 * Integrations built by agents (plan A, A64). An integration is a folder `.yard/integrations/<name>/` in a project's
 * home: `integration.yaml` (`yard/integration@1`), its script and `tests/`. A person describes it; an agent writes it in
 * the integration's own chat, in the project's box. When the agent's turn ends the API reads `integration.yaml` back
 * (`fs.read`), checks it, records a version and runs the tests in the box (`actions.step`: a command, never on the
 * API). A test that fails and then passes on the retry is flaky.
 *
 * Nothing here holds a secret value: the manifest names secrets, the tests get none.
 */
import { RequestError, notFound } from "@yard/shared";
import type { BuiltIntegration, BuiltIntegrationDetail, BuiltIntegrationVersion } from "@yard/shared/contract";
import { IntegrationBundle } from "@yard/shared/objects";
import { and, asc, desc, eq } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { chat, integration, integrationVersion, user, workspace } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import type { TurnEnd } from "../chat/engine/helpers.ts";
import { ensureObject } from "../objects.ts";

export type IntegrationRow = typeof integration.$inferSelect;
type Deps = Pick<AppDeps, "db" | "links" | "chats">;

export const INTEGRATIONS_DIR = ".yard/integrations";
export const integrationPath = (name: string): string => `${INTEGRATIONS_DIR}/${name}`;
const MANIFEST_MAX = 256 * 1024;
const LOG_KEEP = 16 * 1024;
const TEST_TIMEOUT_MS = 10 * 60_000;

export function builtIntegrationDto(r: IntegrationRow): BuiltIntegration {
	return {
		id: r.objectId,
		name: r.name,
		title: r.title,
		projectId: r.projectId,
		path: integrationPath(r.name),
		version: r.version,
		prompt: r.prompt,
		buildState: r.buildState,
		buildError: r.buildError,
		tests: { state: r.testsState, total: r.testsTotal, passed: r.testsPassed, flaky: r.testsFlaky, testedAt: r.testedAt?.toISOString() ?? null },
		secrets: r.spec?.secrets ?? [],
		loginId: r.loginId,
		createdBy: r.createdBy,
		createdAt: r.createdAt.toISOString(),
		updatedAt: r.updatedAt.toISOString(),
	};
}

export const builtIntegrationDetail = (r: IntegrationRow): BuiltIntegrationDetail => ({ ...builtIntegrationDto(r), testsLog: r.testsLog, chatId: r.chatId });

export async function integrationById(db: Db, id: string): Promise<IntegrationRow | null> {
	const [row] = await db.select().from(integration).where(eq(integration.objectId, id));
	return row ?? null;
}

export async function listOrgIntegrations(db: Db, orgId: string): Promise<IntegrationRow[]> {
	return db.select().from(integration).where(eq(integration.orgId, orgId)).orderBy(asc(integration.name));
}

export async function integrationVersions(db: Db, objectId: string): Promise<BuiltIntegrationVersion[]> {
	const rows = await db.select().from(integrationVersion).where(eq(integrationVersion.objectId, objectId)).orderBy(desc(integrationVersion.number));
	return rows.map((v) => ({ id: v.id, number: v.number, prompt: v.prompt, testsTotal: v.testsTotal, testsPassed: v.testsPassed, createdBy: v.createdBy, createdAt: v.createdAt.toISOString() }));
}

/** What `bun test` printed at its end: `N pass`, `M fail`. Null when it printed neither (it did not run). */
export function parseBunTest(log: string): { passed: number; failed: number } | null {
	const pass = [...log.matchAll(/^\s*(\d+) pass\b/gm)].pop();
	const fail = [...log.matchAll(/^\s*(\d+) fail\b/gm)].pop();
	if (!pass && !fail) return null;
	return { passed: Number(pass?.[1] ?? 0), failed: Number(fail?.[1] ?? 0) };
}

/** The tests' outcome from a first run and, when that failed, a retry: what failed first and passed after is flaky. */
export function testsOutcome(first: { passed: number; failed: number } | null, retry: { passed: number; failed: number } | null): Pick<IntegrationRow, "testsState" | "testsTotal" | "testsPassed" | "testsFlaky"> {
	if (!first) return { testsState: "failing", testsTotal: 0, testsPassed: 0, testsFlaky: 0 };
	const total = first.passed + first.failed;
	if (total === 0) return { testsState: "untested", testsTotal: 0, testsPassed: 0, testsFlaky: 0 };
	if (first.failed === 0) return { testsState: "passing", testsTotal: total, testsPassed: total, testsFlaky: 0 };
	const stillFailing = retry ? Math.min(first.failed, retry.failed) : first.failed;
	const flaky = first.failed - stillFailing;
	return { testsState: stillFailing === 0 ? "flaky" : "failing", testsTotal: total, testsPassed: total - stillFailing, testsFlaky: flaky };
}

function buildPrompt(row: IntegrationRow, ask: string, first: boolean): string {
	const dir = `~/${integrationPath(row.name)}`;
	return [
		first ? `Build the integration "${row.title}" (name ${row.name}) in ${dir}/.` : `Change the integration "${row.title}" in ${dir}/ (version ${row.version}).`,
		"",
		ask,
		"",
		`1. Write ${dir}/integration.yaml: \`schema: yard/integration@1\`, \`name: ${row.name}\`, \`title\`, \`version\` (${row.version + 1}), \`entry\` (default script.ts), \`inputs\` (name: {type, description, required}), \`secrets\` (the names of the secrets it reads, upper case) and \`login\` when it signs in with a vault login.`,
		`2. Write the script it names: it reads its inputs as JSON from the first argument and its secrets from the environment. Never write a secret value, a token or a password into a file.`,
		`3. Write tests in ${dir}/tests/*.test.ts (bun test) that check what it does without reaching the outside service when they can (a recorded answer).`,
		`4. Run \`cd ${dir} && bun test tests\` and fix it until they pass. End with one line saying what it does.`,
	].join("\n");
}

/** The integration's own chat in its project (made the first time an agent works on it). */
async function integrationChat(deps: Deps, row: IntegrationRow, userId: string): Promise<typeof chat.$inferSelect> {
	if (row.chatId) {
		const existing = await deps.chats.byId(row.chatId);
		if (existing && !existing.closedAt) return existing;
	}
	const [made] = await deps.db.insert(chat).values({ workspaceId: row.projectId, containerId: null, userId, blockTitle: `Integration: ${row.title}` }).returning();
	await deps.db.update(integration).set({ chatId: made!.id }).where(eq(integration.objectId, row.objectId));
	deps.chats.announce(made!);
	return made!;
}

/** A project live on a connected runner, or a 409 that says why not. */
async function liveRunner(deps: Pick<AppDeps, "db" | "links">, projectId: string): Promise<string> {
	const [ws] = await deps.db.select({ runnerId: workspace.runnerId, status: workspace.status }).from(workspace).where(eq(workspace.id, projectId));
	if (!ws) throw notFound("workspace_not_found");
	if (ws.status !== "ready" || !ws.runnerId) throw new RequestError(409, "workspace_not_ready", "This project is not ready yet.");
	if (!deps.links.isOnline(ws.runnerId)) throw new RequestError(409, "runner_offline", "The computer for this project is offline.");
	return ws.runnerId;
}

export class BuiltIntegrations {
	constructor(private readonly deps: Deps) {}

	install(): void {
		this.deps.chats.turnEnded.push((end) => this.onTurnEnd(end));
	}

	/** A new integration: its object, its row, and the first build (the project must be live). */
	async create(input: { orgId: string; projectId: string; name: string; title: string; prompt: string; agentId?: string; userId: string }): Promise<IntegrationRow> {
		await liveRunner(this.deps, input.projectId);
		const [taken] = await this.deps.db.select({ id: integration.objectId }).from(integration).where(and(eq(integration.orgId, input.orgId), eq(integration.name, input.name)));
		if (taken) throw new RequestError(409, "integration_exists", `There is an integration named ${input.name} already.`);
		const objectId = await ensureObject(this.deps.db, { kind: "integration", refId: integrationPath(input.name), orgId: input.orgId, projectId: input.projectId, title: input.title, path: integrationPath(input.name) });
		const [row] = await this.deps.db
			.insert(integration)
			.values({ objectId, orgId: input.orgId, projectId: input.projectId, name: input.name, title: input.title, prompt: input.prompt, createdBy: input.userId })
			.onConflictDoNothing()
			.returning();
		if (!row) throw new RequestError(409, "integration_exists", `There is an integration named ${input.name} already.`);
		return this.build(row, input.userId, { agentId: input.agentId }, true);
	}

	/** Sends the agent the prompt (a new one asks for a change) and marks the integration `building`. */
	async build(row: IntegrationRow, userId: string, ask: { prompt?: string; agentId?: string } = {}, first = false): Promise<IntegrationRow> {
		if (row.buildState === "building") throw new RequestError(409, "integration_building", "An agent is building it right now.");
		await liveRunner(this.deps, row.projectId);
		const [me] = await this.deps.db.select().from(user).where(eq(user.id, userId));
		if (!me) throw notFound("user_not_found");
		const chatRow = await integrationChat(this.deps, row, userId);
		const prompt = ask.prompt ?? row.prompt;
		await this.deps.chats.send(chatRow, me, { text: buildPrompt(row, prompt, first || row.version === 0), ...(ask.agentId ? { agentId: ask.agentId } : {}) });
		const [updated] = await this.deps.db
			.update(integration)
			.set({ buildState: "building", buildError: null, testsState: "writing", ...(ask.prompt && row.version === 0 ? { prompt: ask.prompt } : {}) })
			.where(eq(integration.objectId, row.objectId))
			.returning();
		return updated!;
	}

	private async onTurnEnd(end: TurnEnd): Promise<void> {
		if (end.continues || end.held) return;
		const [row] = await this.deps.db.select().from(integration).where(and(eq(integration.chatId, end.chat.id), eq(integration.buildState, "building")));
		if (!row) return;
		if (!end.ok) {
			await this.fail(row, end.error?.message ?? (end.cancelled ? "The agent was stopped." : "The agent's turn failed."));
			return;
		}
		await this.collect(row, end.userId).catch((err) => this.fail(row, err instanceof Error ? err.message : String(err)));
	}

	private async fail(row: IntegrationRow, error: string): Promise<void> {
		await this.deps.db.update(integration).set({ buildState: "failed", buildError: error.slice(0, 1000), testsState: row.version ? row.testsState : "writing" }).where(eq(integration.objectId, row.objectId));
	}

	/** After a build: reads and checks `integration.yaml`, records the version, runs the tests. */
	async collect(row: IntegrationRow, userId: string | null): Promise<IntegrationRow> {
		const runnerId = await liveRunner(this.deps, row.projectId);
		const read = await this.deps.links.call(runnerId, "fs.read", { root: { workspaceId: row.projectId, scope: "workspace" }, path: `${integrationPath(row.name)}/integration.yaml`, maxBytes: MANIFEST_MAX, encoding: "auto" });
		if (read.encoding !== "utf8" || read.truncated) throw new Error("integration.yaml is not a text file of a usable size.");
		let raw: unknown;
		try {
			raw = Bun.YAML.parse(read.content);
		} catch (err) {
			throw new Error(`integration.yaml is not YAML: ${err instanceof Error ? err.message : String(err)}`);
		}
		const parsed = IntegrationBundle.safeParse(raw);
		if (!parsed.success) throw new Error(`integration.yaml: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
		if (parsed.data.name !== row.name) throw new Error(`integration.yaml names "${parsed.data.name}", not "${row.name}".`);
		const number = row.version + 1;
		const spec = { ...parsed.data, version: number };
		await this.deps.db.insert(integrationVersion).values({ objectId: row.objectId, number, spec, prompt: row.prompt, createdBy: userId }).onConflictDoNothing();
		const [updated] = await this.deps.db
			.update(integration)
			.set({ version: number, spec, title: spec.title, buildState: "idle", buildError: null })
			.where(eq(integration.objectId, row.objectId))
			.returning();
		return this.test(updated!);
	}

	/** Runs the tests in the project's box; a failing run is tried once more to tell flaky from failing. */
	async test(row: IntegrationRow): Promise<IntegrationRow> {
		const runnerId = await liveRunner(this.deps, row.projectId);
		const once = async (attempt: number) => {
			const r = await this.deps.links.call(
				runnerId,
				"actions.step",
				{ workspaceId: row.projectId, runId: `integration-${row.objectId}-${row.version}-${attempt}`, slug: "integration", stepId: "tests", run: `cd "${integrationPath(row.name)}" && bun test tests 2>&1`, env: {}, secretNames: [], timeoutMs: TEST_TIMEOUT_MS },
				{ timeoutMs: TEST_TIMEOUT_MS + 30_000 },
			);
			return { log: r.log, counts: parseBunTest(r.log), ok: r.exitCode === 0 };
		};
		const first = await once(1);
		const retry = first.ok || !first.counts ? null : await once(2);
		const outcome = testsOutcome(first.counts, retry?.counts ?? null);
		const log = (retry ? `${first.log}\n--- retry ---\n${retry.log}` : first.log).slice(-LOG_KEEP);
		const [updated] = await this.deps.db
			.update(integration)
			.set({ ...outcome, testsLog: log, testedAt: new Date() })
			.where(eq(integration.objectId, row.objectId))
			.returning();
		await this.deps.db.update(integrationVersion).set({ testsTotal: outcome.testsTotal, testsPassed: outcome.testsPassed }).where(and(eq(integrationVersion.objectId, row.objectId), eq(integrationVersion.number, row.version)));
		return updated!;
	}
}
