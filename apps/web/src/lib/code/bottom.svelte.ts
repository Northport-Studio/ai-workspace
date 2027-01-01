/**
 * The Code app's bottom panel (plan A20–A22): Problems, Terminal and Git under the editor. Whether it is open, which
 * tab, its height; the machine the worktree's project runs on (the terminal's title) and the agent run working in the
 * project now (the Problems tab's "Claude is fixing 2 of these in run #1201").
 */
import { api, unwrap } from "#lib/api.ts";

export type BottomTab = "problems" | "terminal" | "run" | "git";

export interface AgentRun {
	id: string;
	number: number;
	title: string;
}

export interface BottomIO {
	machine(workspaceId: string): Promise<string | null>;
	agentRun(orgId: string, projectId: string): Promise<AgentRun | null>;
}

export const httpBottomIO: BottomIO = {
	machine: async (ws) => (await unwrap(api.GET("/v1/workspaces/{ws}", { params: { path: { ws } } }))).runner?.name ?? null,
	agentRun: async (org, project) => {
		const { runs } = await unwrap(api.GET("/v1/orgs/{org}/runs", { params: { path: { org }, query: { project, kind: "agent", status: "running", limit: 1 } } }));
		const run = runs[0];
		return run ? { id: run.id, number: run.number, title: run.title } : null;
	},
};

const MIN = 120;
const MAX = 800;

export class CodeBottom {
	open = $state(false);
	tab = $state<BottomTab>("problems");
	height = $state(260);
	maximized = $state(false);
	machine = $state<string | null>(null);
	run = $state.raw<AgentRun | null>(null);

	constructor(private readonly io: BottomIO = httpBottomIO) {}

	/** ⌃`: opens on the terminal, or closes. */
	toggle(tab: BottomTab = "terminal"): void {
		if (this.open && this.tab === tab) this.open = false;
		else this.show(tab);
	}

	show(tab: BottomTab): void {
		this.tab = tab;
		this.open = true;
	}

	close(): void {
		this.open = false;
		this.maximized = false;
	}

	resize(px: number): void {
		this.height = Math.min(MAX, Math.max(MIN, Math.round(px)));
	}

	async load(workspaceId: string, orgId: string | undefined, running: boolean): Promise<void> {
		const [machine, run] = await Promise.all([this.io.machine(workspaceId).catch(() => null), orgId && running ? this.io.agentRun(orgId, workspaceId).catch(() => null) : Promise.resolve(null)]);
		this.machine = machine;
		this.run = run;
	}
}
