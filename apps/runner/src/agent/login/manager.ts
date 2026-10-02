import { join } from "node:path";
import type { AgentLoginEvent, AgentProvider } from "@horus/shared/contract";
import type { BoxDriver, BoxSpec } from "../../box/driver.ts";
import { log } from "../../log.ts";
import { TurnCredentials } from "../creds.ts";
import { startClaudeLogin } from "./claude.ts";
import { startCodexLogin } from "./codex.ts";
import { startCursorLogin } from "./cursor.ts";
import type { LoginContext, LoginDriver } from "./driver.ts";

export interface LoginDeps {
	driver: BoxDriver;
	/** The sandbox logins run in: a box that belongs to no workspace. */
	sandbox(): Promise<BoxSpec>;
	chown(path: string): void;
	enableFake: boolean;
	timeScale?: number;
}

/**
 * Signs agent CLIs in. Each attempt gets its own empty credential directory
 * inside a sandbox box; on success the directory is packed up and handed to
 * the API, and removed here. Nothing about a person's agent account stays on
 * the runner.
 */
export class LoginManager {
	private readonly active = new Map<string, { driver: LoginDriver; abandon(): void }>();

	constructor(private readonly deps: LoginDeps) {}

	async start(loginId: string, provider: AgentProvider, emit: (event: AgentLoginEvent) => void, onEnd: () => void): Promise<void> {
		if (provider === "fake" && !this.deps.enableFake) {
			emit({ type: "error", message: "The fake agent is not enabled on this runner." });
			return onEnd();
		}
		const spec = await this.deps.sandbox();
		const creds = new TurnCredentials(this.deps.driver, spec, `login-${loginId}`, this.deps.chown);
		await creds.materialize();
		let ended = false;

		const ctx: LoginContext = {
			driver: this.deps.driver,
			spec,
			credsBoxDir: creds.boxDir,
			credsHostDir: join(spec.runDir, "creds", `login-${loginId}`),
			emit,
			timeScale: this.deps.timeScale ?? 1,
			finish: (result) => {
				if (ended) return;
				ended = true;
				this.active.delete(loginId);
				void (async () => {
					try {
						if (!result.ok) return emit({ type: "error", message: result.message });
						const collected = await creds.collect();
						if (!collected) return emit({ type: "error", message: "Signed in, but the credentials could not be read back." });
						emit({ type: "authorized", bundle: collected.bundle });
					} catch (err) {
						log.error("login_finish_failed", { loginId, error: String(err) });
						emit({ type: "error", message: "The sign-in could not be completed." });
					} finally {
						creds.dispose();
						onEnd();
					}
				})();
			},
		};

		const driver =
			provider === "claude"
				? startClaudeLogin(ctx, { command: ["claude"], env: { CLAUDE_CONFIG_DIR: creds.boxDir }, credentialFile: ".credentials.json" })
				: provider === "codex"
					? startCodexLogin(ctx)
					: provider === "cursor"
						? startCursorLogin(ctx)
						: // The fake goes through the Claude driver on purpose: tests then exercise the real state machine.
							startClaudeLogin(ctx, { command: ["bun", join(this.deps.driver.toolsDir, "fake-login.ts")], env: { FAKE_AGENT_CREDS: creds.boxDir }, credentialFile: "credentials.json" });
		this.active.set(loginId, {
			driver,
			abandon: () => {
				if (ended) return;
				ended = true;
				driver.kill();
				creds.dispose();
				onEnd();
			},
		});
	}

	submitCode(loginId: string, code: string): void {
		this.active.get(loginId)?.driver.submitCode(code);
	}

	/** Stops an attempt and removes whatever it had written. */
	cancel(loginId: string): void {
		this.active.get(loginId)?.abandon();
		this.active.delete(loginId);
	}

	stop(): void {
		for (const [id] of this.active) this.cancel(id);
	}
}
