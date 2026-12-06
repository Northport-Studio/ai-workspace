/**
 * The Computers page (plan 12): each machine Yard runs on, in words people read. "Runner" stays in code, the protocol
 * and the CLI; here a runner is a computer. Plain logic, so it can be tested without a page.
 */
import type { components } from "@yard/shared/client";
import { runnerSpec } from "#lib/format/runners.ts";

type Runner = components["schemas"]["Runner"];
type WorkspaceRunners = components["schemas"]["WorkspaceRunners"];

export interface ComputerRow {
	id: string;
	name: string;
	/** Whose it is: "Yours", "Mia Chen's", "The organization's", "By Yard". */
	owner: string;
	/** `Linux · 32 CPU · 128 GB · RTX 4090 · v0.60.0`, or a hint while it never connected. */
	spec: string;
	online: boolean;
	/** What it offers beyond the spec line: KVM, Docker, a screen. */
	extras: string[];
	/** What it may do: Workspaces, Hosting, Remote work here. */
	may: string[];
	/** Who may use it. */
	who: string;
	/** Workspaces placed on it. */
	workspaces: number;
	/** This workspace runs on it. */
	home: boolean;
	/** The viewer may change its settings and see everything that runs on it. */
	manages: boolean;
	kind: Runner["kind"];
}

/** The rows, this workspace's own computer first, then the online ones, then by name. */
export function computerRows(runners: Runner[], here: WorkspaceRunners | null, viewer: { admin: boolean }): ComputerRow[] {
	const homeId = here?.home?.id ?? null;
	const allowed = new Set((here?.allowed ?? []).map((a) => a.runner.id));
	const rows = runners.map((r): ComputerRow => {
		const caps = r.capabilities as { kvm?: unknown; docker?: string | null; display?: boolean; driver?: string } | null;
		const extras = [caps?.kvm ? "KVM" : null, caps?.driver === "docker" ? "Docker" : caps?.docker ? "Docker" : null, caps?.display && caps.driver === "process" ? "Screen" : null].filter((x): x is string => !!x);
		const owner = r.kind === "personal" ? (r.mine ? "Yours" : r.owner ? `${r.owner.name}'s` : "A person's") : r.kind === "org" ? "The organization's" : "By Yard";
		const shared = allowed.has(r.id) || homeId === r.id;
		const who = r.kind === "personal" ? (shared ? `${r.mine ? "You" : (r.owner?.name ?? "Its owner")}, and this workspace` : r.mine ? "Only you" : `Only ${r.owner?.name ?? "its owner"}`) : r.kind === "org" ? "Everyone in the organization" : "Every organization";
		const may = [r.hosting.acceptsWorkspaces ? "Workspaces" : null, r.hosting.enabled ? "Hosting" : null, allowed.has(r.id) ? "Remote work from this workspace" : null].filter((x): x is string => !!x);
		return { id: r.id, name: r.name, owner, spec: runnerSpec(r), online: r.online, extras, may, who, workspaces: r.workspaceCount, home: homeId === r.id, manages: (r.kind === "org" && viewer.admin) || (r.kind === "personal" && !!r.mine), kind: r.kind };
	});
	return rows.sort((a, b) => Number(b.home) - Number(a.home) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}
