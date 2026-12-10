/**
 * `yard runner config show | set`: an installed runner's settings (token, mode, data directory, API) and where each
 * one comes from, changed without going through the whole setup. The parts that decide (masking, sources, what wins,
 * keeping the old token when a new one is refused) are here and tested; cli.ts brings the handshake, the Docker step
 * and following the service.
 */
import { join } from "node:path";
import { parseDisplay, parseGpu } from "./declared.ts";
import { layoutRoot } from "./layout.ts";
import type { PersistedConfig } from "./persist.ts";

export type Source = "saved" | "environment" | "default" | "flag";

/** `yrt_…9f2c`: enough to tell two tokens apart, nothing to sign in with. */
export function maskToken(token: string): string {
	const prefix = token.match(/^[a-z]+_/i)?.[0] ?? token.slice(0, 3);
	return token.length <= prefix.length + 8 ? `${prefix}…` : `${prefix}…${token.slice(-4)}`;
}

export const CONFIG_KEYS = ["token", "mode", "data-dir", "api", "home-root", "debug", "gpu", "display"] as const;
export type ConfigKey = (typeof CONFIG_KEYS)[number];
export const isConfigKey = (key: string | undefined): key is ConfigKey => CONFIG_KEYS.includes(key as ConfigKey);

/** The environment variable that overrides a setting, when one is set: the environment wins over what is saved. */
export function envOverride(key: ConfigKey, env: Record<string, string | undefined>): string | null {
	const name = { token: "RUNNER_TOKEN", mode: env.RUNNER_DRIVER !== undefined ? "RUNNER_DRIVER" : "RUNNER_MODE", "data-dir": "RUNNER_DATA_DIR", api: env.YARD_SERVER?.trim() ? "YARD_SERVER" : "RUNNER_API_URL", "home-root": "RUNNER_HOME_ROOT", debug: "YARD_DEBUG", gpu: "RUNNER_GPU", display: "RUNNER_DISPLAY" }[key];
	return env[name] !== undefined && env[name] !== "" ? name : null;
}

export interface ConfigInput {
	dataDir: string;
	/** `flag` when `--data-dir` named it. */
	dataDirSource: Source;
	env: Record<string, string | undefined>;
	persisted: PersistedConfig | null;
	defaultApiUrl: string;
	/** From the owner record or the running runner's status. */
	runnerId: string | null;
	/** The data directory's service: its name and state, null when none is installed. */
	service: { name: string; state: string; enabled: boolean | null } | null;
}

export interface ConfigView {
	dataDir: { value: string; source: Source };
	api: { value: string; source: Source };
	token: { value: string | null; confirmedAt: string | null; source: Source | null };
	runner: { id: string | null };
	mode: { value: string; source: Source };
	homeRoot: { value: string; source: Source };
	/** `off`, or what is logged in more detail (`git`). */
	debug: { value: string; source: Source };
	/** `auto` (detected), `off`, or a GPU's name set by hand. */
	gpu: { value: string; source: Source };
	/** `auto` (detected), `on` or `off`. */
	display: { value: string; source: Source };
	service: ConfigInput["service"];
}

/** Each setting with where it came from. The token only ever masked. */
export function configView(input: ConfigInput): ConfigView {
	const { env, persisted } = input;
	const tokenEnv = envOverride("token", env);
	const token = tokenEnv ? env.RUNNER_TOKEN! : (persisted?.token ?? null);
	const apiEnv = envOverride("api", env);
	const modeEnv = envOverride("mode", env);
	const mode = env.RUNNER_MODE ?? (env.RUNNER_DRIVER === "process" ? "direct" : env.RUNNER_DRIVER === "docker" ? "docker" : undefined);
	return {
		dataDir: { value: input.dataDir, source: input.dataDirSource },
		api: apiEnv ? { value: env[apiEnv]!.replace(/\/$/, ""), source: "environment" } : persisted?.apiUrl ? { value: persisted.apiUrl, source: "saved" } : { value: input.defaultApiUrl, source: "default" },
		token: { value: token ? maskToken(token) : null, confirmedAt: tokenEnv ? null : (persisted?.enrolledAt ?? null), source: token ? (tokenEnv ? "environment" : "saved") : null },
		runner: { id: input.runnerId },
		mode: modeEnv && mode ? { value: mode, source: "environment" } : persisted?.mode ? { value: persisted.mode, source: "saved" } : { value: "docker", source: "default" },
		homeRoot: envOverride("home-root", env) ? { value: env.RUNNER_HOME_ROOT!, source: "environment" } : persisted?.homeRoot ? { value: persisted.homeRoot, source: "saved" } : { value: join(layoutRoot(input.dataDir), "home"), source: "default" },
		debug: envOverride("debug", env) ? { value: env.YARD_DEBUG!, source: "environment" } : persisted?.debug ? { value: persisted.debug, source: "saved" } : { value: "off", source: "default" },
		gpu: envOverride("gpu", env) ? { value: parseGpu(env.RUNNER_GPU), source: "environment" } : persisted?.gpu ? { value: persisted.gpu, source: "saved" } : { value: "auto", source: "default" },
		display: envOverride("display", env) ? { value: parseDisplay(env.RUNNER_DISPLAY), source: "environment" } : persisted?.display ? { value: persisted.display, source: "saved" } : { value: "auto", source: "default" },
		service: input.service,
	};
}

/** The table `yard runner config show` prints. */
export function formatConfigView(view: ConfigView): string[] {
	const row = (label: string, value: string, source?: Source | null) => `${label.padEnd(16)}${source ? `${value.padEnd(38)} (${source})` : value}`;
	const token = view.token.value ? `${view.token.value}, ${view.token.source === "environment" ? "from the environment" : view.token.confirmedAt ? `confirmed ${view.token.confirmedAt.slice(0, 10)}` : "not confirmed yet"}` : "none: not enrolled (yard runner up --token <token>)";
	const service = view.service ? `${view.service.name} (${view.service.state}${view.service.enabled ? ", enabled at boot" : ""})` : "none (runs in a terminal: yard runner start)";
	return [
		row("data directory", view.dataDir.value, view.dataDir.source),
		row("api", view.api.value, view.api.source),
		row("token", token, view.token.source),
		row("computer", view.runner.id ?? "not connected yet"),
		row("mode", view.mode.value, view.mode.source),
		row("workspaces", view.homeRoot.value, view.homeRoot.source),
		row("debug", view.debug.value, view.debug.source),
		row("gpu", view.gpu.value === "auto" ? "auto (detected)" : view.gpu.value, view.gpu.source),
		row("display", view.display.value === "auto" ? "auto (detected)" : view.display.value, view.display.source),
		row("service", service),
	];
}

/** What `set` says when the environment sets the same thing: the environment wins, so the saved value would not be used. */
export function envWinsNotice(key: ConfigKey, env: Record<string, string | undefined>, where: string | null): string | null {
	const name = envOverride(key, env);
	if (!name) return null;
	return `${name} is set in this computer's environment${where ? ` (${where})` : ""}, and the environment wins over saved settings. Change ${name} there instead${key === "token" ? ", or remove it so the saved token is used" : ""}.`;
}

export type TokenCheck = { ok: true; runnerId: string; /** The organization the token belongs to, when the API says (org runners only). */ org?: string | null } | { ok: false; refused: boolean; reason: string };

/**
 * `config set token`: the new token is checked with a handshake first and saved only when the API accepts it. A refused
 * (or unconfirmable) token leaves the saved one, and the running service, as they were.
 */
export async function setToken(deps: {
	token: string;
	apiUrl: string;
	check: (apiUrl: string, token: string) => Promise<TokenCheck>;
	save: (patch: Partial<PersistedConfig>) => void;
	now?: () => Date;
}): Promise<TokenCheck> {
	const result = await deps.check(deps.apiUrl, deps.token);
	if (result.ok) deps.save({ apiUrl: deps.apiUrl, token: deps.token, enrolledAt: (deps.now?.() ?? new Date()).toISOString() });
	return result;
}
