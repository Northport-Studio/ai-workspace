/**
 * One run's page (W43, `/[org]/[scope]/runs/[run]`): `GET /v1/runs/{id}/detail` (the run, its steps, its log's tail,
 * artifacts, failing tests, moves between machines, the object its comments hang on), read again while it runs and
 * when the org hears it started or ended. The step whose log is open and the tab shown are kept here; a diagnosis's
 * fix goes through `RunFixes`.
 */
import type { RunDetail, RunStep } from "@yard/shared/contract";
import type { RunTimelineStep } from "@yard/shared/ui";
import { errorText } from "#lib/format/nav.ts";
import { subscribeTopic } from "#lib/realtime/topics.ts";
import { RunFixes } from "./diagnosis.svelte.ts";
import { formatDuration } from "./kpis.ts";
import type { RunApi } from "./runs-api.ts";

export type RunTab = "steps" | "log" | "artifacts" | "comments";

const LIVE_MS = 4000;

/** A step as the timeline draws it: its time in words. */
export function timelineStep(s: RunStep): RunTimelineStep {
	const time = s.durationMs != null ? formatDuration(s.durationMs) : s.startedAt ? new Date(s.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;
	return { id: s.id, label: s.label, kind: s.kind, status: s.status, time, detail: s.detail, added: s.added, removed: s.removed, log: s.log };
}

/** "12 KB", "3.4 MB". */
export function sizeText(bytes: number | null): string {
	if (bytes == null) return "";
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** What the run's head says under its title: kind, where, when, how long, the tests. */
export function runFacts(d: RunDetail): string[] {
	const r = d.run;
	const out: string[] = [];
	if (d.machineName) out.push(`on ${d.machineName}`);
	else if (r.location === "web") out.push("on the web runner");
	if (r.startedAt) out.push(new Date(r.startedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
	if (r.durationMs != null) out.push(formatDuration(r.durationMs));
	if (r.testsPassed != null || r.testsFailed != null) out.push(`${r.testsPassed ?? 0} passed · ${r.testsFailed ?? 0} failed`);
	if (r.costCents) out.push(`$${(r.costCents / 100).toFixed(2)}`);
	return out;
}

export class RunPage {
	detail = $state.raw<RunDetail | null>(null);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** 404: no such run, or not one this person can open. */
	missing = $state(false);
	tab = $state<RunTab>("steps");
	/** The step whose log lines are open. */
	openStep = $state<string | null>(null);
	readonly fixes: RunFixes;
	#seq = 0;
	#timer: ReturnType<typeof setInterval> | null = null;

	constructor(
		private readonly http: RunApi,
		private readonly id: () => string | null,
	) {
		this.fixes = new RunFixes(http);
	}

	readonly steps: RunTimelineStep[] = $derived((this.detail?.steps ?? []).map(timelineStep));
	readonly running: boolean = $derived(this.detail?.run.status === "running" || this.detail?.run.status === "queued");
	readonly facts: string[] = $derived(this.detail ? runFacts(this.detail) : []);
	/** The tabs and their counts. */
	readonly tabs: { id: RunTab; label: string; count: number | null }[] = $derived([
		{ id: "steps", label: "Steps", count: this.detail?.steps.length ?? null },
		{ id: "log", label: "Log", count: this.detail?.log.total || null },
		{ id: "artifacts", label: "Artifacts", count: this.detail?.artifacts.length ?? null },
		...(this.detail?.objectId ? [{ id: "comments" as const, label: "Comments", count: null }] : []),
	]);

	async load(): Promise<void> {
		const id = this.id();
		if (!id) return;
		const seq = ++this.#seq;
		try {
			const d = await this.http.detail(id);
			if (seq !== this.#seq) return;
			this.detail = d;
			this.error = null;
			this.missing = false;
		} catch (err) {
			if (seq !== this.#seq) return;
			if ((err as { status?: number }).status === 404) this.missing = true;
			else this.error = errorText(err);
		} finally {
			if (seq === this.#seq) this.loaded = true;
		}
		this.#live();
	}

	/** Reads again while it runs, and when the org hears this run started or ended. Returns the stop. */
	watch(orgId: string): () => void {
		const off = subscribeTopic("org", orgId, ["run.started", "run.ended"], (event) => {
			if (event.payload.runId === this.id()) void this.load();
		});
		return () => {
			off();
			this.#stopLive();
		};
	}

	#live(): void {
		if (this.running && !this.#timer) this.#timer = setInterval(() => void this.load(), LIVE_MS);
		else if (!this.running) this.#stopLive();
	}

	#stopLive(): void {
		if (this.#timer) clearInterval(this.#timer);
		this.#timer = null;
	}

	/** Where an artifact opens (`download`: where it is saved); null without a run or an artifact route. */
	artifactHref(path: string, download = false): string | null {
		const id = this.id();
		return id && this.http.artifactUrl ? this.http.artifactUrl(id, path, download) : null;
	}

	show(tab: RunTab): void {
		this.tab = tab;
	}

	toggleStep(id: string | null): void {
		this.openStep = id;
	}
}
