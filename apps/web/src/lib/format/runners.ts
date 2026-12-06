import { updateKind } from "@yard/shared";
import type { components } from "@yard/shared/client";
import type { RunnerChoice } from "@yard/shared/ui";

type Runner = components["schemas"]["Runner"];
type RunnerBusy = components["schemas"]["RunnerBusy"];

const BUSY_WHAT: Record<RunnerBusy["work"][number]["kind"], string> = { turn: "Agent turn", cli: "Terminal", background: "Background work", screenshot: "Screenshot", export: "File export" };

/** What a runner update stops, as the confirmation lists it: the project (or the workspace), what runs, and for how long. */
export function busyRows(busy: RunnerBusy, now = Date.now(), orgSlug?: string): { title: string; what: string; since: string; href?: string }[] {
	return busy.work.map((item) => {
		const minutes = Math.max(0, Math.round((now - Date.parse(item.since)) / 60_000));
		return {
			title: item.project ? item.project.title : item.workspace ? `${item.workspace.name}${item.kind === "turn" ? ", workspace chat" : ""}` : "A workspace",
			what: BUSY_WHAT[item.kind],
			since: minutes < 1 ? "just started" : minutes < 60 ? `for ${minutes} min` : `for ${Math.floor(minutes / 60)} h ${minutes % 60} min`,
			href: busyHref(item, orgSlug),
		};
	});
}

/** The chat a busy item runs in: its project's page, or the workspace's for its own chat. Only when the chat is known. */
function busyHref(item: RunnerBusy["work"][number], orgSlug: string | undefined): string | undefined {
	if (!orgSlug || !item.chatId || !item.workspace) return undefined;
	const base = `/${orgSlug}/w/${item.workspace.slug}`;
	return item.project ? `${base}/c/${item.project.slug}` : base;
}

/** What a runner runs at once when nothing else is set (`RUNNER_AGENT_CONCURRENCY` on the machine changes it). */
export const DEFAULT_AGENT_CONCURRENCY = 4;

/** What was typed into an "agents at once" field: a number from 1 to 64, null for empty (the runner's own setting), or undefined when it is neither. */
export function parseAgentConcurrency(text: string): number | null | undefined {
	const value = text.trim();
	if (!value) return null;
	const n = Number(value);
	return /^\d+$/.test(value) && n >= 1 && n <= 64 ? n : undefined;
}

/** `Linux · 32 CPU · 128 GB · RTX 4090`, or a hint while a runner has never connected. */
export function runnerSpec(runner: Runner): string {
	const caps = runner.capabilities;
	if (!caps) return "Waiting for its first connection";
	const os = caps.os === "linux" ? "Linux" : caps.os === "darwin" ? "macOS" : caps.os === "win32" ? "Windows" : caps.os;
	const parts = [os, `${caps.cpus} CPU`, `${Math.round(caps.memBytes / 2 ** 30)} GB`];
	if (caps.gpu.length) parts.push(caps.gpu[0]!.replace(/^NVIDIA\s+(GeForce\s+)?/i, ""));
	// The process driver is direct mode: workspaces run on the machine itself, with no container around them.
	if (caps.driver === "process") parts.push("direct · not containerized");
	if (runner.version) parts.push(`v${runner.version}`);
	return parts.join(" · ");
}

/**
 * What to tell an admin when a runner is behind the newest build this API serves; null when it is current or never
 * connected. An online runner has an Update button beside it, so the command is only spelled out for an offline one.
 */
export function runnerUpdateNotice(runner: Runner, latest: string | null | undefined, updatingTo?: string | null): string | null {
	if (updatingTo && runner.version !== updatingTo) return `Updating to ${updatingTo}… it reconnects in a moment`;
	const kind = updateKind(runner.version, latest);
	if (!kind) return null;
	if (runner.updatePending) return `Updates to ${latest} when idle`;
	return `${kind === "major" ? "New major version" : "Update available"}: ${runner.version} to ${latest}${runner.online ? "" : ". Run yard update on it"}`;
}


/**
 * What a direct-mode runner is missing from its machine (`capabilities.tools`), each with what goes wrong and the
 * command that installs it there. Empty when it has everything, or does not say (Docker mode, an older runner).
 */
export function runnerToolProblems(capabilities: { os?: string; tools?: { git: string | null; gitLfs: string | null; agents: string[] } | null } | null | undefined): { text: string; command: string }[] {
	const tools = capabilities?.tools;
	if (!tools) return [];
	const windows = capabilities?.os === "win32";
	const mac = capabilities?.os === "darwin";
	const out: { text: string; command: string }[] = [];
	if (!tools.git) out.push({ text: "No git: repositories cannot be cloned", command: windows ? "winget install --id Git.Git -e" : mac ? "xcode-select --install" : "sudo apt-get install -y git" });
	if (!tools.gitLfs) out.push({ text: "No git-lfs: repositories that use Git LFS get pointer files instead of their files", command: windows ? "winget install --id GitHub.GitLFS -e; git lfs install" : mac ? "brew install git-lfs && git lfs install" : "sudo apt-get install -y git-lfs && git lfs install" });
	if (!tools.agents.length) out.push({ text: "No agent CLI: agents cannot run on this computer", command: windows ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash" });
	return out;
}

/** A runner its owner paused on their machine (local control, packages/shared/src/protocol/control.ts). */
export const PAUSED_NOTICE = "Paused by its owner: nothing new starts on it until they resume it.";

/** What the owner of a runner's machine lets Yard do there, for the runner's line; nothing for `org` (as every runner before). */
export function controlLabel(control: { level: "ask" | "approved" | "org"; paused: boolean } | null | undefined): string | null {
	if (!control || control.level === "org") return null;
	return control.level === "ask" ? "asks its owner first" : "asks its owner about new workspaces";
}

/**
 * A runner as every picker shows it (`RunnerPicker`: new workspace, recover, move, allow). `why` makes it a choice
 * that cannot be taken ("Offline"); an offline runner is one by default.
 */
export function runnerChoice(runner: Runner, why?: string | null, note?: string): RunnerChoice {
	return {
		id: runner.id,
		name: runner.name,
		kind: runner.kind,
		spec: runnerSpec({ ...runner, version: null }),
		online: runner.online,
		disabled: why === null ? undefined : (why ?? (runner.online ? undefined : "Offline")),
		note,
	};
}

/** "Windows · 16 CPU · 32 GB · real screen": a runner as remote runs describe it (`RemoteRunner`), for its row. */
export function platformSpec(r: { platform: string; spec: string }): string {
	const os = r.platform.split(" · ")[0];
	return os && os !== "unknown" ? `${os} · ${r.spec}` : r.spec;
}
