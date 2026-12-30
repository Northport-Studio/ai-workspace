/**
 * The Deploy panel (A69): a new demo of a project, or a new deploy of a hosted app. Holds the fields, which
 * runners may host it (an offline one cannot be picked), whether the subdomain is free on the org's hosting
 * domain (checked a moment after typing stops), and the steps the deploy went through.
 */
import type { DeployRequest, DeployStep, HostedApp, RunnerTile, SubdomainAvailability } from "@yard/shared/contract";
import { AppSubdomain } from "@yard/shared/objects";
import { errorText } from "#lib/format/nav.ts";
import type { Notice } from "#lib/files/folder.svelte.ts";
import { hostingApi, type HostingClient } from "./hosted-client.ts";
import { suggestSubdomain } from "./hosted.ts";

export type Access = DeployRequest["access"];
export type Persistence = DeployRequest["persistence"];

/** Runs `run` after `ms`; returns a function that cancels it. Tests pass one that runs at once. */
export type Schedule = (run: () => void, ms: number) => () => void;
const timer: Schedule = (run, ms) => {
	const id = setTimeout(run, ms);
	return () => clearTimeout(id);
};

export const CHECK_AFTER_MS = 300;
export const STOP_AFTER_DAYS = 7;

/** The steps a deploy goes through, before the server says how each went. */
export const PLANNED_STEPS: DeployStep[] = [
	{ id: "pull", label: "Pull the code", state: "pending", ms: null, note: null },
	{ id: "volume", label: "Set up storage", state: "pending", ms: null, note: null },
	{ id: "start", label: "Start the app", state: "pending", ms: null, note: null },
	{ id: "address", label: "Give it its address", state: "pending", ms: null, note: null },
	{ id: "post", label: "Post the link", state: "pending", ms: null, note: null },
];

export interface DeployDeps {
	client?: HostingClient;
	notify?: Notice;
	schedule?: Schedule;
	/** The app a deploy made or changed, for the list. */
	ondeployed?: (app: HostedApp) => void;
}

export interface DeployTarget {
	org: string | null;
	/** The project a new demo goes into; null when the scope is every project. */
	project: string | null;
	domain: string | null;
	runners: readonly RunnerTile[];
}

export class DeployState {
	open = $state(false);
	/** The app deployed again; null for a new demo. */
	app = $state.raw<HostedApp | null>(null);
	title = $state("");
	runsOn = $state<string | null>(null);
	subdomain = $state("");
	/** The subdomain was typed, so the title no longer makes it. */
	subdomainTyped = $state(false);
	access = $state<Access>("link");
	password = $state("");
	persistence = $state<Persistence>("keep");
	stopAfter = $state(true);
	availability = $state.raw<SubdomainAvailability | null>(null);
	checking = $state(false);
	busy = $state(false);
	steps = $state.raw<DeployStep[]>([]);
	result = $state.raw<HostedApp | null>(null);
	error = $state<string | null>(null);

	readonly #client: HostingClient;
	readonly #notify: Notice;
	readonly #schedule: Schedule;
	readonly #ondeployed: (app: HostedApp) => void;
	#cancelCheck: (() => void) | null = null;
	#checkSeq = 0;

	constructor(
		private readonly target: () => DeployTarget,
		deps: DeployDeps = {},
	) {
		this.#client = deps.client ?? hostingApi;
		this.#notify = deps.notify ?? (() => {});
		this.#schedule = deps.schedule ?? timer;
		this.#ondeployed = deps.ondeployed ?? (() => {});
	}

	get runners(): readonly RunnerTile[] {
		return this.target().runners;
	}

	/** Runners an app may go to: online ones with hosting on. */
	pickable(runner: RunnerTile): boolean {
		return runner.online && runner.hosting;
	}

	get address(): string | null {
		const domain = this.target().domain;
		return domain && this.subdomain ? `${this.subdomain}.${domain}` : null;
	}

	get subdomainValid(): boolean {
		return AppSubdomain.safeParse(this.subdomain).success;
	}

	/** Why the panel cannot deploy yet, or null when it can. */
	get blocker(): string | null {
		if (!this.app && !this.target().project) return "Pick a project first";
		if (!this.app && !this.title.trim()) return "Give it a name";
		if (!this.runsOn) return "Pick where it runs";
		if (!this.subdomainValid) return "Letters, digits and dashes only";
		if (this.availability && this.availability.subdomain === this.subdomain && !this.availability.available) return "That address is taken";
		if (this.access === "password" && this.password.length < 8) return "The password needs 8 characters or more";
		return null;
	}

	get ready(): boolean {
		return !this.busy && this.blocker === null;
	}

	get done(): boolean {
		return this.result !== null;
	}

	/** Opens the panel for a new demo, or for `app` to deploy again with its settings. */
	start(app: HostedApp | null = null): void {
		this.open = true;
		this.app = app;
		this.steps = [];
		this.result = null;
		this.error = null;
		this.password = "";
		this.availability = null;
		const first = this.runners.find((r) => this.pickable(r));
		if (app) {
			this.title = app.title;
			this.subdomain = app.subdomain;
			this.subdomainTyped = true;
			this.access = app.access;
			this.persistence = app.persistence;
			this.stopAfter = app.stopAfterDays !== null;
			const own = app.runsOn && this.runners.find((r) => r.id === app.runsOn?.id);
			this.runsOn = own && this.pickable(own) ? own.id : (first?.id ?? null);
		} else {
			this.title = "";
			this.subdomain = "";
			this.subdomainTyped = false;
			this.access = "link";
			this.persistence = "keep";
			this.stopAfter = true;
			this.runsOn = first?.id ?? null;
		}
		this.#check();
	}

	close(): void {
		this.open = false;
		this.#cancelCheck?.();
		this.#cancelCheck = null;
	}

	setTitle(title: string): void {
		this.title = title;
		if (!this.subdomainTyped) {
			this.subdomain = suggestSubdomain(title);
			this.#check();
		}
	}

	setSubdomain(value: string): void {
		this.subdomain = value.trim().toLowerCase();
		this.subdomainTyped = this.subdomain !== "";
		this.#check();
	}

	setRunner(id: string): void {
		const runner = this.runners.find((r) => r.id === id);
		if (runner && this.pickable(runner)) this.runsOn = id;
	}

	setAccess(access: Access): void {
		this.access = access;
	}

	setPassword(password: string): void {
		this.password = password;
	}

	setPersistence(persistence: Persistence): void {
		this.persistence = persistence;
	}

	setStopAfter(on: boolean): void {
		this.stopAfter = on;
	}

	/** Asks whether the subdomain is free, `CHECK_AFTER_MS` after the last change; only the latest answer counts. */
	#check(): void {
		this.#cancelCheck?.();
		this.#cancelCheck = null;
		const { org } = this.target();
		const sub = this.subdomain;
		if (!org || !this.subdomainValid) {
			this.checking = false;
			this.availability = null;
			return;
		}
		const seq = ++this.#checkSeq;
		this.checking = true;
		this.#cancelCheck = this.#schedule(() => {
			this.#client
				.available(org, sub, this.app?.id)
				.then((answer) => {
					if (seq === this.#checkSeq) this.availability = answer;
				})
				.catch(() => {
					if (seq === this.#checkSeq) this.availability = null;
				})
				.finally(() => {
					if (seq === this.#checkSeq) this.checking = false;
				});
		}, CHECK_AFTER_MS);
	}

	body(): DeployRequest {
		return {
			...(this.app ? {} : { title: this.title.trim() }),
			runsOn: this.runsOn ?? "",
			subdomain: this.subdomain,
			access: this.access,
			...(this.access === "password" ? { password: this.password } : {}),
			persistence: this.persistence,
			stopAfterDays: this.stopAfter ? STOP_AFTER_DAYS : null,
		};
	}

	async submit(): Promise<void> {
		if (!this.ready) return;
		const project = this.target().project;
		this.busy = true;
		this.error = null;
		this.result = null;
		this.steps = PLANNED_STEPS.map((s, i) => (i === 0 ? { ...s, state: "running" } : s));
		try {
			const out = this.app ? await this.#client.redeploy(this.app.id, this.body()) : await this.#client.create(project!, this.body());
			this.steps = out.steps;
			this.result = out.app;
			this.app = out.app;
			this.#ondeployed(out.app);
			const failed = out.steps.find((s) => s.state === "failed");
			if (failed) this.error = failed.note ?? `${failed.label} failed`;
			else this.#notify(out.app.status === "waiting" ? `${out.app.title} waits for its runner` : `${out.app.title} is deployed`);
		} catch (err) {
			this.steps = [];
			this.error = errorText(err);
		} finally {
			this.busy = false;
		}
	}
}
