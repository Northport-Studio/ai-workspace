import { z } from "zod";

/**
 * The runner's environment, one schema: every variable `loadConfig` and the CLI read, with what it means. Values stay
 * strings (config.ts turns them into the config, with what was saved at install as the fallback); the schema refuses
 * what can never work, at start-up, naming the variable. `bun run release:env` writes `.env.example` from it.
 *
 * Meta: `description` (the comment in the example), `example` (the value shown, normally the default), `set` (written
 * uncommented in the development `.env.example`), `internal` (set by Yard itself or by tests; left out of the example).
 */
export type EnvMeta = {
	description: string;
	example?: string;
	set?: boolean;
	internal?: boolean;
};

const text = (meta: EnvMeta) => z.string().optional().meta(meta);
const number = (meta: EnvMeta) =>
	z
		.string()
		.optional()
		.refine((v) => v === undefined || v.trim() === "" || Number.isFinite(Number(v)), "must be a number")
		.meta(meta);
const oneOf = (values: [string, ...string[]], meta: EnvMeta) => z.enum(values).optional().meta(meta);
/** `1`/`true` is on; anything else is off (or the default, when unset). */
const flag = (meta: EnvMeta) => z.string().optional().meta(meta);

export const RunnerEnvSchema = z.object({
	YARD_SERVER: text({ description: "The Yard this machine talks to (its API address). Unset: the one saved at `yard connect`, else https://api.useyard.app." }),
	RUNNER_API_URL: text({ description: "The older name of YARD_SERVER, still read after it for one release (runner-compose.yml before version 5 set it).", internal: true }),
	RUNNER_TOKEN: text({ description: "The runner's token, for a runner configured only by its environment (a compose install); it overrides the saved one." }),
	RUNNER_ORG_TOKEN: text({ description: "`yard runner add-org <org-id>` without a token argument: the token to add the organization with." }),
	RUNNER_DATA_DIR: text({ description: "Everything the runner owns. Default: /var/lib/yard as root on Linux, else ~/.yard. `--data-dir` sets it.", example: "/var/lib/yard", set: true }),
	RUNNER_MODE: oneOf(["docker", "direct"], { description: "`docker`: one container per workspace. `direct`: no containers (no isolation between agents and this machine). Default: the choice saved at install, else docker." }),
	RUNNER_DRIVER: oneOf(["docker", "process"], {
		description: "The low-level switch tests use: `process` runs commands with no isolation and needs RUNNER_UNSAFE_NO_ISOLATION=1. Default: follows RUNNER_MODE.",
		example: "docker",
		set: true,
	}),
	RUNNER_POSIX_MODE: oneOf(["host", "numeric", "off"], {
		description: "Workspace file owners: `host` creates accounts (useradd, needs root), `numeric` uses ids only, `off` keeps the runner's own user. Default: host as root on Linux, else off.",
		example: "host",
		set: true,
	}),
	RUNNER_HOME_ROOT: text({ description: "Where workspace homes live, one directory per workspace user. Default: home/ in the data directory." }),
	RUNNER_BOX_IMAGE: text({ description: "The image boxes run; setup pulls it when it names a registry, otherwise builds it.", example: "yard-box:latest", set: true }),
	RUNNER_BOX_IDLE_MINUTES: number({ description: "Stop a box with no terminal, turn or request for this long (0 = never).", example: "30", set: true }),
	RUNNER_AGENT_CONCURRENCY: number({ description: "Agent turns that may run at once, unless Agents at once is set in the runner's settings in the app.", example: "4", set: true }),
	RUNNER_AGENT_SETTLE_MS: number({ description: "Pause between two queued agent turns starting.", example: "1000" }),
	RUNNER_AGENT_LOAD_SETTLE_MS: number({ description: "The same pause once the machine's load came back down.", example: "5000" }),
	RUNNER_LOAD_GATE: flag({ description: "`0`: the load monitor does not read the machine (tests and the demo).", example: "1" }),
	RUNNER_OOM_POLL_MS: number({ description: "How often run directories are looked at for memory kills, and busy boxes' cgroups read.", example: "5000" }),
	RUNNER_BACKGROUND_POLL_MS: number({ description: "How often the processes finished turns left behind are looked at.", example: "2000" }),
	RUNNER_BACKGROUND_STOP_GRACE_MS: number({ description: "How long such a process gets to stop before SIGKILL.", example: "5000" }),
	RUNNER_SHARE_HOST_DISPLAY: flag({ description: "Desktop runners only: boxes open windows on the machine's own screen (weakens isolation; see docs/runner.md).", set: true }),
	RUNNER_GPU: text({ description: "The GPU this runner reports: `auto` (detected), `off`, or a GPU's name (direct mode). Wins over `yard runner config set gpu`." }),
	RUNNER_DISPLAY: text({ description: "Whether this runner reports a desktop session: auto (detected), on or off. Wins over `yard runner config set display`." }),
	RUNNER_TRASH_HOURS: number({ description: "Hours a deleted container's directory stays in trash/ (0 = keep).", example: "24", set: true }),
	RUNNER_ARCHIVE_DAYS: number({ description: "Days an archived workspace's local copy stays in archive/ (0 = keep).", example: "30", set: true }),
	RUNNER_HOUSEKEEPING_PING_URL: text({ description: "The ping URL of a cron monitor: POSTed after each hourly housekeeping run, <url>/fail when it threw." }),
	RUNNER_KEEP_AWAKE: flag({ description: "macOS: keep the machine from idle-sleeping while the runner runs. On by default; 0 turns it off.", example: "1" }),
	RUNNER_BLOCK_METADATA: flag({ description: "Drop traffic from box networks to the cloud metadata address. On by default; 0 turns it off.", example: "1" }),
	RUNNER_AUTO_UPDATE: flag({ description: "Install newer runner builds without being asked, between jobs." }),
	RUNNER_COMPOSE_VERSION: text({ description: "The version of runner-compose.yml this runner was deployed from; that file sets it.", internal: true }),
	RUNNER_UNSAFE_NO_ISOLATION: flag({ description: "Lets RUNNER_DRIVER=process start: commands run with no isolation. Tests only.", internal: true }),
	RUNNER_ENABLE_FAKE_AGENT: flag({ description: "Offers the scripted test agent. Tests only.", internal: true }),
	RUNNER_NETWORK_POOL: text({ description: "The range the runner's Docker networks take their subnets from; `docker` passes no --subnet.", example: "10.213.0.0/16" }),
	RUNNER_NETWORK_PREFIX: number({ description: "The size of each network's subnet, 20 to 28.", example: "24" }),
	RUNNER_QUOTA_BOXES: number({ description: "Per-organization limit on running boxes; unset or not positive is unlimited." }),
	RUNNER_QUOTA_APPS: number({ description: "Per-organization limit on running apps; unset or not positive is unlimited." }),
	RUNNER_QUOTA_CPU: number({ description: "Per-organization limit on CPU cores; unset or not positive is unlimited." }),
	RUNNER_QUOTA_MEMORY_MB: number({ description: "Per-organization limit on memory in MB; unset or not positive is unlimited." }),
	RUNNER_APP_MEMORY: text({ description: "What one hosted app container may use: memory (e.g. 2g).", example: "2g" }),
	RUNNER_APP_CPUS: text({ description: "What one hosted app container may use: CPUs.", example: "2" }),
	RUNNER_APP_PIDS: number({ description: "What one hosted app container may use: processes.", example: "1024" }),
	RUNNER_DIRECT_LISTEN: text({ description: "The runner's own domain: host:port to serve browsers on. Unset: off." }),
	RUNNER_DIRECT_CERT: text({ description: "The runner's own domain: the TLS certificate file (unset behind a proxy that terminates TLS)." }),
	RUNNER_DIRECT_KEY: text({ description: "The runner's own domain: the TLS key file." }),
	RUNNER_LOCAL_DIRECT: flag({ description: "Local direct: a loopback listener for Yard for desktop's window (its port in the control status). On for desktop runners; 0 turns it off.", example: "1" }),
	RUNNER_HOSTING_LISTEN: text({ description: "Where hosting's proxy listens; wins over the address set in Yard. Default: Yard's Listen address, else 0.0.0.0:443." }),
	RUNNER_HOSTING_PROXY_NAME: text({ description: "The runner's id in yard-proxy-<id>. Default: the id in <data>/runner-id." }),
	RUNNER_HOSTING_CERT: text({ description: "Hosting with TLS manual: the certificate file." }),
	RUNNER_HOSTING_KEY: text({ description: "Hosting with TLS manual: the key file." }),
	RUNNER_HOSTING_ACME_EMAIL: text({ description: "Hosting with http01 or dns01: the Let's Encrypt account email." }),
	RUNNER_HOSTING_DNS_TOKEN_FILE: text({ description: "Hosting with dns01: a 0600 file with a Cloudflare API token that may edit the zone's DNS." }),
	RUNNER_HOSTING_WEB_URL: text({ description: "Where visitors of team apps sign in. Default: the web app's, from the API." }),
	RUNNER_HOSTING_TUNNEL_PORT: number({ description: "The proxy's tunnel entrypoint on 127.0.0.1, for the edge tunnel.", example: "7481" }),
	YARD_DEBUG: text({ description: "What is logged in more detail: `git` logs every git command with its timing. Wins over `yard runner config set debug`." }),
});

/** The environment checked against the schema: an error names every variable that can never work, and why. */
export function checkRunnerEnv(env: Record<string, string | undefined>): void {
	const result = RunnerEnvSchema.safeParse(env);
	if (result.success) return;
	const problems = result.error.issues.map((i) => `${String(i.path[0])}=${JSON.stringify(env[String(i.path[0])])}: ${i.message}`);
	throw new Error(`The runner's environment has values that cannot work:\n  ${problems.join("\n  ")}`);
}
