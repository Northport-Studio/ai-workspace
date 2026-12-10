import { join } from "node:path";
import { SCRATCH_DIR } from "@yard/shared";
import type { AgentEvent } from "@yard/shared/contract";
import type { AgentTurnParams } from "@yard/shared/protocol";
import { type BoxDriver, type BoxSpec, boxCliEnv } from "../box/driver.ts";
import { gitToolingEnv } from "../git/tooling-env.ts";
import { log, redact } from "../log.ts";
import type { AgentAdapter, TurnRequest } from "./adapter.ts";
import { TurnCredentials } from "./creds.ts";
import { writeModAgent } from "./mod-agent.ts";
import type { ReturnResult } from "./returns.ts";

/** CLIs refresh their tokens as they start; a look every couple of seconds catches that long before the session ends. */
const CREDENTIALS_CHECK_MS = 2_000;

/** What a session of an agent CLI needs from its turn's parameters: all of them but the prompt. */
export type AgentSessionParams = Omit<AgentTurnParams, "prompt">;

export interface AgentSetupDeps {
	driver: BoxDriver;
	chown(path: string): void;
	/** Hands refreshed credentials to the API for an account, acknowledged (see `CredentialReturns`). */
	returnCredentials?(accountId: string, from: string, bundle: string, turnId: string): Promise<ReturnResult>;
	/** How often a running session looks for refreshed credentials. */
	credentialsCheckMs?: number;
	/** Answers the `yard` command in the box while a session with a box session runs there. */
	boxCli?: { hold(spec: BoxSpec): () => void };
}

/**
 * Everything an agent CLI gets before it starts, the same for a headless turn and a terminal session: the account's
 * credentials in a directory of the session's own (watched, and handed back as soon as the CLI refreshes them), the
 * chat's transcripts linked in so the CLI's session can be resumed, and the environment (the `YARD_TURN`/`YARD_BOX`
 * tags, the box session, GitHub, the author).
 */
export class AgentSetup {
	readonly creds: TurnCredentials;
	private releaseCli: (() => void) | undefined;
	private watch: ReturnType<typeof setInterval> | null = null;
	private returning: Promise<void> = Promise.resolve();
	private stale = false;
	private sentPrint: string | null = null;
	/** The chat's transcript folder as the box sees it (`linkSessions`), when the session has a chat. */
	sessionsDir: string | null = null;
	request!: TurnRequest;
	env!: Record<string, string>;

	constructor(
		private readonly deps: AgentSetupDeps,
		private readonly spec: BoxSpec,
		private readonly params: AgentSessionParams,
		private readonly adapter: AgentAdapter,
		/** Credentials the API has not acknowledged yet also go out on the session's own stream. */
		private readonly emit: (event: AgentEvent) => void,
	) {
		this.creds = new TurnCredentials(deps.driver, spec, params.turnId, deps.chown);
		this.releaseCli = params.boxSession ? deps.boxCli?.hold(spec) : undefined;
	}

	/**
	 * Refreshed tokens go back as soon as they appear, not only when the session ends: one cut short (the runner
	 * restarted, the box was stopped) must not take the only copy of a new refresh token with it.
	 */
	returnCredentials(): Promise<void> {
		const { params } = this;
		this.returning = this.returning
			.then(async () => {
				if (!params.credentials || this.stale) return;
				const collected = await this.creds.collect();
				if (!collected?.changed || (collected.print !== null && collected.print === this.sentPrint)) return;
				this.sentPrint = collected.print;
				const result = params.accountId && this.deps.returnCredentials ? await this.deps.returnCredentials(params.accountId, this.creds.base, collected.bundle, params.turnId) : "unavailable";
				// The API holds something newer (another turn refreshed first): this session's copy is not the one to keep.
				if (result === "stale") this.stale = true;
				else if (result === "saved") this.creds.accept(collected);
				// Not delivered yet (it waits for the link): the session's own stream carries it too, and the API keeps
				// whichever arrives first. Later bundles still follow the one the API was handed.
				else this.emit({ type: "credentials", bundle: collected.bundle });
			})
			.catch((err) => log.warn("credentials_return_failed", { turn: params.turnId, error: String(err) }));
		return this.returning;
	}

	/** Places the credentials, links the chat's transcripts and builds the environment. `headless`: `CI`/`NO_COLOR` (not for a TUI). */
	async begin(options: { headless: boolean }): Promise<void> {
		const { params, spec, adapter } = this;
		const { driver } = this.deps;
		await this.creds.materialize(params.credentials);
		if (params.credentials) {
			let stamp = this.creds.stamp();
			this.watch = setInterval(() => {
				const now = this.creds.stamp();
				if (now === stamp) return;
				stamp = now;
				void this.returnCredentials();
			}, this.deps.credentialsCheckMs ?? CREDENTIALS_CHECK_MS);
		}
		// A key never reaches a log line, and its session gets an empty config directory of its own rather than
		// whatever a CLI left in the workspace home.
		if (params.apiKey) redact(params.apiKey);
		if (params.boxSession) redact(params.boxSession);
		const credsDir = params.credentials || params.apiKey ? this.creds.boxDir : null;
		// The chat's earlier sessions, so `resume` finds its transcript; a turn of no chat keeps nothing.
		if (params.chatId && credsDir && adapter.transcriptDirs?.length) this.sessionsDir = await this.creds.linkSessions(params.chatId, params.provider, adapter.transcriptDirs);
		// A project's agent keeps its CLI's scratchpad in the project, where people see it (the Files tab), not on the box's /tmp.
		const scratchDir = spec.container ? driver.boxPath(spec, join(spec.workdir, SCRATCH_DIR)) : undefined;
		// A mod's agent: its files go into the box first, and its command runs from there.
		const modDir = params.modAgent ? await writeModAgent(driver, spec, params.modAgent) : undefined;
		this.request = { model: params.model, effort: params.effort, resume: params.resume, credsDir, apiKey: params.apiKey, toolsDir: driver.toolsDir, tools: params.tools, scratchDir, ...(modDir ? { modDir } : {}) };
		// Every process the session starts inherits both tags: what it leaves running is found by them (`background.ts`).
		const env: Record<string, string> = { ...adapter.env(this.request), YARD_TURN: params.turnId, YARD_BOX: spec.id, ...(options.headless ? { CI: "1", NO_COLOR: "1" } : {}) };
		// The `yard` command in the box acts for this session's person, in this workspace (and project) only.
		// GitHub for this session's `git fetch`: the environment of this process, never a file. No `gh`: pull requests
		// are Yard's, so the session has no GH_TOKEN and its `gh` config is an empty directory.
		Object.assign(env, gitToolingEnv(driver, params.github, { gh: false }));
		env.GH_CONFIG_DIR = `${this.creds.boxDir}/gh-none`;
		if (params.boxSession) Object.assign(env, { YARD_BOX_SESSION: params.boxSession, ...boxCliEnv(driver, spec) });
		if (params.author) {
			env.GIT_AUTHOR_NAME = params.author.name;
			env.GIT_AUTHOR_EMAIL = params.author.email;
			env.GIT_COMMITTER_NAME = params.author.name;
			env.GIT_COMMITTER_EMAIL = params.author.email;
		}
		this.env = env;
	}

	/** The CLI is done: no more watching, and what it refreshed goes back before the session is reported done. */
	async finish(): Promise<void> {
		if (this.watch) clearInterval(this.watch);
		this.watch = null;
		await this.returnCredentials();
	}

	/** Removes the credentials from the box (the transcripts stay in the chat's folder) and lets the `yard` command go. */
	async dispose(): Promise<void> {
		if (this.watch) clearInterval(this.watch);
		this.watch = null;
		await this.returning;
		this.creds.dispose();
		this.releaseCli?.();
		this.releaseCli = undefined;
	}
}
