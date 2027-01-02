/**
 * The project home's system (plan O, O7 and O53): `GET /v1/projects/{project}/home` in one call, and running the
 * project from `#m-run`. Running it is the project's hosted app (A[apps]) put on a machine: "Run locally" moves it to
 * the caller's own computer (or starts it there when it is already on it), "Run on box" to the org's hosting box;
 * Stop stops it. The runner hosts it either way; the API never runs anything itself.
 */
import type { HostedApp, ProjectHome, ProjectHomeApp, ProjectHomeMachine } from "@yard/shared/contract";
import { readProtoManifest } from "@yard/shared/objects";
import { writeText } from "@yard/shared/ui/dnd/clipboard.ts";
import { api, unwrap } from "#lib/api.ts";
import { hostingApi } from "#lib/apps/hosted-client.ts";
import { errorText } from "#lib/format/nav.ts";
import { dataUrl, mimeOf, prototypesApi } from "#lib/prototypes/client.ts";
import { recall, remember } from "#lib/state/recall.ts";
import { runningOn, targetProblem, type RunChoice } from "./project-home.ts";

export interface ProjectHomeClient {
	home(project: string): Promise<ProjectHome>;
	move(app: string, runnerId: string): Promise<HostedApp>;
	wake(app: string): Promise<HostedApp>;
	stop(app: string): Promise<HostedApp>;
	/** A prototype's poster (its newest round's first screen) as an address an `<img>` loads; null when it has none. */
	poster(prototype: string): Promise<string | null>;
}

/** The poster of a prototype bundle, read as the Prototypes list reads it. */
async function posterOf(id: string): Promise<string | null> {
	const read = readProtoManifest(JSON.parse((await prototypesApi.file(id, "prototype.json")).content));
	if (!read.ok) return null;
	const current = read.manifest.rounds.toSorted((a, b) => b.round - a.round)[0];
	const first = current?.tracks.find((t) => t.kind === "screen")?.clips[0];
	const poster = first ? (first.kind === "image" ? first.src : first.image) : undefined;
	return poster ? dataUrl(await prototypesApi.file(id, poster), mimeOf(poster)) : null;
}

export const projectHomeApi: ProjectHomeClient = {
	home: (project) => unwrap(api.GET("/v1/projects/{project}/home", { params: { path: { project } } })),
	move: (app, runnerId) => hostingApi.move(app, runnerId),
	wake: (app) => hostingApi.wake(app),
	stop: (app) => hostingApi.stop(app),
	poster: posterOf,
};

/** The run card's app from what the hosting routes answer. */
const asHomeApp = (a: HostedApp): ProjectHomeApp => ({ id: a.id, title: a.title, subdomain: a.subdomain, url: a.url, status: a.status, runsOn: a.runsOn, uptime: a.uptime.days });

/** What a project's home showed last, for the next time it is opened. */
const homeKey = (project: string) => `project-home.${project}`;
const postersKey = (project: string) => `project-home.posters.${project}`;

export class ProjectHomeState {
	home = $state.raw<ProjectHome | null>(null);
	loading = $state(true);
	error = $state<string | null>(null);
	/** A run that is being started or stopped: its button shows it. */
	busy = $state<RunChoice | "stop" | null>(null);
	/** Why the last run did not start. */
	runError = $state<string | null>(null);
	/** The Playtest sheet is open. */
	playtest = $state(false);
	/** The playtest link was just copied. */
	copied = $state(false);
	/** The prototype cards' posters, by prototype id, as they are read (a card without one shows its icon). */
	posters = $state.raw<Record<string, string>>({});

	readonly #client: ProjectHomeClient;
	#project: string;
	#seq = 0;

	constructor(project: string, client: ProjectHomeClient = projectHomeApi) {
		this.#project = project;
		this.#client = client;
		this.#recall();
	}

	get project(): string {
		return this.#project;
	}

	/** Another project: what its home showed last, if it was open before, and read again behind it. */
	use(project: string): void {
		if (project === this.#project) return;
		this.#project = project;
		this.#recall();
		void this.load();
	}

	#recall(): void {
		this.home = recall<ProjectHome>(homeKey(this.#project)) ?? null;
		this.posters = recall<Record<string, string>>(postersKey(this.#project)) ?? {};
	}

	async load(): Promise<void> {
		const seq = ++this.#seq;
		this.loading = true;
		this.error = null;
		try {
			const home = await this.#client.home(this.#project);
			if (seq === this.#seq) {
				this.home = remember(homeKey(this.#project), home);
				void this.#posters(seq, home);
			}
		} catch (e) {
			if (seq === this.#seq) this.error = errorText(e);
		} finally {
			if (seq === this.#seq) this.loading = false;
		}
	}

	/** The app the run card shows: the project's first. */
	get app(): ProjectHomeApp | null {
		return this.home?.run.app ?? null;
	}

	/** Running on the caller's own computer now. */
	get runningLocally(): boolean {
		return runningOn(this.app, this.home?.run.local ?? null);
	}

	/** Runs the app on `target`: moved there with its saves, or started there when it is already on it. */
	async run(where: "local" | "box"): Promise<boolean> {
		const home = this.home;
		const app = home?.run.app;
		const target: ProjectHomeMachine | null = home ? home.run[where] : null;
		const why = !app ? "Deploy a demo first: it is what runs" : targetProblem(target, where === "local" ? "computer" : "box");
		if (why || !app || !target) {
			this.runError = why;
			return false;
		}
		this.busy = where;
		this.runError = null;
		try {
			const next = app.runsOn?.id === target.id ? await this.#client.wake(app.id) : await this.#client.move(app.id, target.id);
			this.#setApp(asHomeApp(next));
			return true;
		} catch (e) {
			this.runError = errorText(e);
			return false;
		} finally {
			this.busy = null;
		}
	}

	/**
	 * A chat run card's Playtest (`?playtest=<run>`): the sheet opens on the live app's link; when the app is not
	 * running it is started on the org's box, so the link works. No app: the sheet offers to build one.
	 */
	async openPlaytest(): Promise<void> {
		this.playtest = true;
		const app = this.app;
		if (!app || (app.status === "live" && app.url) || this.busy) return;
		if (targetProblem(this.home?.run.box ?? null, "box")) return;
		await this.run("box");
	}

	/** Copies the playtest link; "Copied" shows for a moment. */
	async copy(url: string, write: (text: string) => Promise<void> = writeText): Promise<void> {
		try {
			await write(url);
			this.copied = true;
			setTimeout(() => (this.copied = false), 1500);
		} catch (e) {
			this.runError = errorText(e);
		}
	}

	async stop(): Promise<boolean> {
		const app = this.app;
		if (!app) return false;
		this.busy = "stop";
		this.runError = null;
		try {
			this.#setApp(asHomeApp(await this.#client.stop(app.id)));
			return true;
		} catch (e) {
			this.runError = errorText(e);
			return false;
		} finally {
			this.busy = null;
		}
	}

	/** Reads the shown prototypes' posters; one that cannot be read keeps its icon. */
	async #posters(seq: number, home: ProjectHome): Promise<void> {
		const read = await Promise.all(home.prototypes.rows.map(async (p) => [p.id, await this.#client.poster(p.id).catch(() => null)] as const));
		if (seq !== this.#seq) return;
		this.posters = remember(postersKey(home.project.id), Object.fromEntries(read.filter((r): r is readonly [string, string] => !!r[1])));
	}

	#setApp(app: ProjectHomeApp): void {
		const home = this.home;
		if (!home) return;
		this.home = remember(homeKey(home.project.id), { ...home, apps: home.apps.map((a) => (a.id === app.id ? app : a)), run: { ...home.run, app } });
	}
}
