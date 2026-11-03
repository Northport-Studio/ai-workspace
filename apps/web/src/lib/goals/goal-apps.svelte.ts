/**
 * A goal's Apps tab: the apps of its repositories, the app changes its agents proposed (each a diff against the config
 * that applies now), and the secrets that need a value. Apply and Reject go through the chat card's routes, so the
 * card in the chat shows the same outcome; a stage's proposal is saved to its project, the goal chat's to the workspace.
 */
import type { components } from "@yard/shared/client";
import { DB_ENGINES } from "@yard/shared/protocol";
import type { AppConfigDiffItem, AppRowUrl } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import { appsApi } from "#lib/apps/client.ts";
import { errorText } from "#lib/format/nav.ts";

export type GoalAppsDto = components["schemas"]["GoalApps"];
export type GoalAppProposalDto = components["schemas"]["GoalAppProposal"];

export const proposalId = (p: Pick<GoalAppProposalDto, "messageId" | "index">): string => `${p.messageId}:${p.index}`;

/** "new service · WebSocket gateway for live messages", "changes web · forwards /gateway". */
export function proposalSummary(p: GoalAppProposalDto): string {
	const what = p.kind === "add" ? `new ${p.spec.kind}` : "change";
	return p.why ? `${what} · ${p.why}` : what;
}

export function diffItems(proposals: GoalAppProposalDto[]): AppConfigDiffItem[] {
	return proposals.map((p) => ({ id: proposalId(p), name: p.name, kind: p.kind, summary: proposalSummary(p), lines: p.lines, secrets: p.secrets }));
}

/** "Proposed by stage 2", or by the goal agent when they come from its own chat (or from several places). */
export function proposedBy(proposals: GoalAppProposalDto[]): string {
	const stages = [...new Set(proposals.map((p) => p.stage))];
	return stages.length === 1 && stages[0] !== null ? `Proposed by stage ${stages[0]}` : "Proposed by the goal agent";
}

/** "Apply both" for two, else "Apply all". */
export const applyAllLabel = (n: number): string => (n === 2 ? "Apply both" : "Apply all");

export class GoalAppsState {
	data = $state.raw<GoalAppsDto | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** `apply:<id>`, `reject:<id>`, `all`, `reject-all`. */
	busy = $state<string | null>(null);
	#reading = 0;

	constructor(readonly goalId: string) {}

	get proposals(): GoalAppProposalDto[] {
		return this.data?.proposals ?? [];
	}

	async load(): Promise<void> {
		const n = ++this.#reading;
		try {
			const data = await unwrap(api.GET("/v1/goals/{id}/apps", { params: { path: { id: this.goalId } } }));
			if (n !== this.#reading) return;
			this.data = data;
			this.error = null;
		} catch (err) {
			if (n === this.#reading) this.error = errorText(err);
		} finally {
			if (n === this.#reading) this.loaded = true;
		}
	}

	#find(id: string): GoalAppProposalDto | undefined {
		return this.proposals.find((p) => proposalId(p) === id);
	}

	#apply(p: GoalAppProposalDto) {
		// Secrets are left out: the API takes the proposal's own, and generates what it says to generate.
		return appsApi.confirmProposal(p.chatId, p.messageId, p.index, { layer: p.containerId ? "project" : "workspace", ...(p.containerId ? { projectId: p.containerId } : {}), name: p.name, spec: p.spec });
	}

	async #run(busy: string, work: () => Promise<unknown>, onerror: (message: string) => void): Promise<void> {
		if (this.busy) return;
		this.busy = busy;
		try {
			await work();
		} catch (err) {
			onerror(errorText(err));
		} finally {
			this.busy = null;
			await this.load();
		}
	}

	apply(id: string, onerror: (message: string) => void): Promise<void> {
		const p = this.#find(id);
		return p ? this.#run(`apply:${id}`, () => this.#apply(p), onerror) : Promise.resolve();
	}

	reject(id: string, onerror: (message: string) => void): Promise<void> {
		const p = this.#find(id);
		return p ? this.#run(`reject:${id}`, () => appsApi.skipProposal(p.chatId, p.messageId, p.index), onerror) : Promise.resolve();
	}

	/** Applies every waiting change in order; stops at the first that fails. */
	applyAll(onerror: (message: string) => void): Promise<void> {
		const list = [...this.proposals];
		return this.#run(
			"all",
			async () => {
				for (const p of list) await this.#apply(p);
			},
			onerror,
		);
	}

	rejectAll(onerror: (message: string) => void): Promise<void> {
		const list = [...this.proposals];
		return this.#run(
			"reject-all",
			async () => {
				for (const p of list) await appsApi.skipProposal(p.chatId, p.messageId, p.index);
			},
			onerror,
		);
	}
}

type ResolvedAppDto = components["schemas"]["ResolvedApp"];

/** What an app runs, in a few words, as the Apps panel says it. */
export function appDetail(app: ResolvedAppDto): string {
	const spec = app.spec;
	const ports = spec.ports.map((port) => `:${port.port}`).join(" ");
	if (spec.kind === "database" && spec.engine) return [`${spec.engine} ${spec.version ?? DB_ENGINES[spec.engine].version}`, ports].filter(Boolean).join(", ");
	const what = spec.kind === "static" ? (spec.publishDir ? `publishes ${spec.publishDir}` : spec.build) : spec.kind === "dockerfile" ? (spec.file ?? "Dockerfile") : spec.start;
	return [spec.workdir ? `${spec.workdir}/` : null, what, ports].filter(Boolean).join(", ");
}

/** A team app opens through Yard, which signs the visitor in to its host first. */
export function appUrls(app: ResolvedAppDto): AppRowUrl[] {
	return (app.instance?.urls ?? []).map((link) => ({ ...link, href: link.visibility === "team" ? `/open-app?url=${encodeURIComponent(link.url)}` : link.url }));
}
