/**
 * Machines › Remote runs asking you (wave 21, docs/runner.md → Remote runs, "Asking first"): the runs waiting for the
 * viewer's permission to run on a computer they own or allowed, each with its preview (the computer, the commands,
 * the files sent, what comes back, the time limit) and its four answers; and the standing answers ("Always for this
 * project", "Always on this computer") they may take back. `?remote=<run>` (the Inbox thread's link) puts that run first.
 */
import { formatBytes, plural, REMOTE_RUN_CHOICE_LABEL, type RemoteRunChoice } from "@yard/shared";
import type { RemoteRunDto, RemoteRunGrant } from "@yard/shared/contract";
import { page } from "$app/state";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { hub } from "#lib/realtime/hub.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** The answers in the order the prompt shows them: the narrow yes first, Deny last. */
export const CHOICES: RemoteRunChoice[] = ["once", "project", "computer", "deny"];
export const choiceLabel = (c: RemoteRunChoice) => REMOTE_RUN_CHOICE_LABEL[c];

/** "12 files, 3.4 MB from atlas, web", or that a probe sends none. */
export function filesText(run: Pick<RemoteRunDto, "approval">): string {
	const p = run.approval?.preview;
	if (!p) return "";
	if (p.probe) return "No files: a probe checks the system and takes a screenshot";
	return `${plural(p.files.count, "file")}, ${formatBytes(p.files.bytes, "0 B")}${p.files.repos.length ? ` from ${p.files.repos.map((r) => r.repo).join(", ")}` : ""}`;
}

/** "Always for Windows app on alex-pc", for a standing answer's row. */
export const grantText = (g: RemoteRunGrant) => (g.choice === "project" ? `Always for ${g.containerTitle ?? "a project"} on ${g.runnerName}` : `Always on ${g.runnerName}, every project of ${g.workspaceName}`);

export class RemotePromptsSystem {
	runs = $state.raw<RemoteRunDto[]>([]);
	grants = $state.raw<RemoteRunGrant[]>([]);
	/** The run or grant being answered or revoked. */
	busy = $state<string | null>(null);
	loaded = $state(false);

	constructor(
		private readonly orgId: () => string,
		private readonly userId: () => string | null,
	) {}

	/** The run the address points at first (`?remote=`), then the newest. */
	get ordered(): RemoteRunDto[] {
		const first = page.url.searchParams.get("remote");
		return first ? [...this.runs].sort((a, b) => Number(b.id === first) - Number(a.id === first)) : this.runs;
	}

	start(): () => void {
		void this.load();
		hub.start();
		const me = this.userId();
		return me ? hub.subscribe(`user:${me}`, (e) => e.name === "remote.approval" && void this.load()) : () => {};
	}

	async load(): Promise<void> {
		const org = this.orgId();
		if (!org) return;
		try {
			const [pending, grants] = await Promise.all([unwrap(api.GET("/v1/orgs/{org}/remote-runs/pending", { params: { path: { org } } })), unwrap(api.GET("/v1/orgs/{org}/remote-runs/grants", { params: { path: { org } } }))]);
			this.runs = pending.runs as RemoteRunDto[];
			this.grants = grants.grants as RemoteRunGrant[];
		} catch {
			// A server from before the prompt: nothing to show.
			this.runs = [];
			this.grants = [];
		}
		this.loaded = true;
	}

	decide = async (run: RemoteRunDto, choice: RemoteRunChoice): Promise<void> => {
		this.busy = run.id;
		try {
			const out = await unwrap(api.POST("/v1/orgs/{org}/remote-runs/{run}/decision", { params: { path: { org: this.orgId(), run: run.id } }, body: { choice } }));
			toasts.show(choice === "deny" ? `Denied: it does not run on ${run.runnerName}` : out.error ? `It did not start: ${out.error}` : `Running on ${run.runnerName}`, out.error && choice !== "deny" ? "error" : "default");
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
			await this.load();
		}
	};

	revoke = async (g: RemoteRunGrant): Promise<void> => {
		this.busy = g.id;
		try {
			this.grants = (await unwrap(api.DELETE("/v1/orgs/{org}/remote-runs/grants/{grant}", { params: { path: { org: this.orgId(), grant: g.id } } }))).grants as RemoteRunGrant[];
			toasts.show("Taken back: those runs ask again");
		} catch (err) {
			toasts.show(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	};
}
