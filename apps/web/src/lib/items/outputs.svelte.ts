/*
 * An item's Outputs tab (W13): beside its branches and files, what its agent made to be looked at: the report it
 * wrote (`.yard/report.md`), its screenshots in sets (before and after, versions), its recordings (`yard-shot
 * --record`, WebM) with comments at times in them, and how its last tests went. Plain logic plus `ItemOutputsView`,
 * which the item's page makes with `httpOutputs()` (outputs-api.ts) or a fake.
 *
 * A recording's comments are threads on the item's object with a `time` anchor (the contract's "a moment of a run's
 * log or a recording"); the recording they are about leads the body as `[name.webm] `, so one item's recordings keep
 * their own.
 */
import { SCREENSHOTS_DIR, reportFollowUps, reportParts, type ReportFollowUp } from "@yard/shared";
import type { CommentThread } from "@yard/shared/contract";
import type { CaptureForm, OutputShot, OutputShotSet, RecordingComment } from "@yard/shared/ui";
import { projectScreenshots, screenshotSets, type ScreenshotSet } from "#lib/container/project-screenshots.ts";
import type { RunCardTests, RunCardView } from "#lib/runs/run-card.ts";

/** What the tab reads and does; `httpOutputs()` is the real one. */
export interface OutputsApi {
	/** Every file of the project's directory, relative to it. */
	files(workspaceId: string, container: string): Promise<string[]>;
	/** The report's markdown; null when there is none. */
	report(containerId: string): Promise<string | null>;
	capture(workspaceId: string, body: { container: string; mode: "url" | "screen"; url?: string; width: number; height: number; fullPage: boolean }): Promise<{ path: string; warnings: string[] }>;
	record(workspaceId: string, body: { container: string; mode: "url"; url: string; width: number; height: number; seconds: number }): Promise<{ path: string; warnings: string[] }>;
	/** Where the browser loads a project's file from. */
	fileUrl(workspaceId: string, path: string, container: string): string;
	/** The item object's threads, and a new one at a time in a recording. */
	threads(objectId: string): Promise<CommentThread[]>;
	comment(objectId: string, at: number, body: string): Promise<CommentThread>;
}

export const VIEWPORTS = [
	{ value: "desktop", label: "Desktop, 1440 × 900", width: 1440, height: 900 },
	{ value: "phone", label: "Phone, 390 × 844", width: 390, height: 844 },
] as const;

const VIDEO = /\.(webm|mp4|mov)$/i;
const DIRS = [`${SCREENSHOTS_DIR}/`, "uploads/"];

/** The recordings among a project's files: `.yard/screenshots/` first, newest name first. */
export function projectRecordings(paths: readonly string[]): string[] {
	return DIRS.flatMap((dir) =>
		paths
			.filter((p) => p.startsWith(dir) && VIDEO.test(p))
			.sort()
			.reverse(),
	);
}

const name = (path: string) => path.split("/").pop() ?? path;

/** `screenshotSets` as the shared card draws them: oldest first, with where each loads from. */
export function outputSets(paths: readonly string[], srcOf: (path: string) => string): OutputShotSet[] {
	const sets = screenshotSets(projectScreenshots(paths));
	const section = (s: ScreenshotSet): OutputShotSet["section"] => (s.attached ? "attached" : s.before.length && s.after.length ? "pairs" : "screens");
	return sets.map((s) => ({
		key: s.key,
		title: s.title,
		section: section(s),
		shots: [...s.before.toReversed(), ...s.after.toReversed()].map((shot): OutputShot => ({ path: shot.path, src: srcOf(shot.path), label: shot.label, side: shot.side })),
	}));
}

const TAG = /^\[([^\]\n]+)\]\s*/;

/** The comment body for a time in a recording: its name leads it. */
export const recordingBody = (path: string, text: string) => `[${name(path)}] ${text.trim()}`;

/** A recording's comments, from the item's threads: `time` threads whose body names it. */
export function recordingComments(threads: readonly CommentThread[], path: string): RecordingComment[] {
	const file = name(path);
	return threads.flatMap((t) => {
		if (t.anchor.kind !== "time") return [];
		const first = t.comments[0];
		if (!first) return [];
		const tag = TAG.exec(first.body);
		if (tag?.[1] !== file) return [];
		return [{ id: t.id, at: t.anchor.at, author: first.author?.name ?? "Someone", text: first.body.slice(tag[0].length) }];
	});
}

/** How the item's last tests went: the newest agent turn that ran some. */
export function latestTests(cards: readonly (RunCardView | null)[]): RunCardTests | null {
	for (let i = cards.length - 1; i >= 0; i--) {
		const t = cards[i]?.tests;
		if (t) return t;
	}
	return null;
}

/** A report this many characters long folds to its start. */
export const LONG_REPORT = 1400;

export interface OutputsTarget {
	workspaceId: string;
	container: string;
	containerId: string;
	/** The item's object, for comments on recordings. */
	objectId: string | null;
	reportAt: string | null;
}

/** The Outputs tab's state for one item's project. */
export class ItemOutputsView {
	paths = $state.raw<string[]>([]);
	report = $state<string | null>(null);
	reportState = $state<"loading" | "read" | "error" | "none">("none");
	threads = $state.raw<CommentThread[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The report is folded to its start. */
	folded = $state(true);
	/** Every screenshot set shows, not only the first. */
	allShots = $state(false);
	/** The set open to compare. */
	comparing = $state<OutputShotSet | null>(null);
	commenting = $state(false);
	form = $state<CaptureForm>({ url: "http://localhost:3000", viewport: "desktop", fullPage: false, seconds: 10, busy: null, error: null, warnings: [] });

	constructor(
		private readonly api: OutputsApi,
		private readonly target: () => OutputsTarget | null,
	) {}

	readonly sets = $derived.by(() => {
		const t = this.target();
		return t ? outputSets(this.paths, (p) => this.api.fileUrl(t.workspaceId, p, t.container)) : [];
	});
	readonly recordings = $derived.by(() => {
		const t = this.target();
		if (!t) return [];
		return projectRecordings(this.paths).map((path) => ({ path, title: name(path), src: this.api.fileUrl(t.workspaceId, path, t.container), comments: recordingComments(this.threads, path) }));
	});
	readonly reportParts = $derived.by((): { title: string | null; body: string; followUps: ReportFollowUp[] } | null => {
		if (!this.report) return null;
		const { title, body } = reportParts(this.report);
		const split = reportFollowUps(body);
		return { title, body: split.body, followUps: split.items };
	});
	readonly longReport = $derived((this.reportParts?.body.length ?? 0) > LONG_REPORT);

	#containerId: string | null = null;
	#request = 0;

	/** Reads what the box has made. Reading the same box again (while work runs) keeps what shows until the answer is in. */
	async load(): Promise<void> {
		const t = this.target();
		if (!t) return;
		const request = ++this.#request;
		const last = () => request === this.#request;
		if (t.containerId !== this.#containerId) {
			this.#containerId = t.containerId;
			this.paths = [];
			this.threads = [];
			this.report = null;
			this.reportState = "none";
			this.loaded = false;
		}
		this.error = null;
		const files = this.api.files(t.workspaceId, t.container).then(
			(paths) => last() && (this.paths = paths),
			(err) => last() && (this.error = err instanceof Error ? err.message : "The project's files could not be read."),
		);
		if (!t.reportAt) this.reportState = "none";
		else if (this.reportState !== "read") this.reportState = "loading";
		const report = t.reportAt
			? this.api.report(t.containerId).then(
					(text) => {
						if (!last()) return;
						this.report = text;
						this.reportState = text ? "read" : "none";
					},
					() => last() && this.reportState !== "read" && (this.reportState = "error"),
				)
			: Promise.resolve();
		const threads = t.objectId ? this.api.threads(t.objectId).then((list) => last() && (this.threads = list), () => {}) : Promise.resolve();
		await Promise.all([files, report, threads]);
		if (last()) this.loaded = true;
	}

	toggleReport = () => (this.folded = !this.folded);
	toggleShots = () => (this.allShots = !this.allShots);
	compare = (set: OutputShotSet | null) => (this.comparing = set);

	async comment(path: string, at: number, text: string): Promise<boolean> {
		const t = this.target();
		if (!t?.objectId || !text.trim() || this.commenting) return false;
		this.commenting = true;
		try {
			const thread = await this.api.comment(t.objectId, Math.round(at * 10) / 10, recordingBody(path, text));
			this.threads = [...this.threads, thread];
			return true;
		} catch (err) {
			this.error = err instanceof Error ? err.message : "The comment could not be added.";
			return false;
		} finally {
			this.commenting = false;
		}
	}

	setForm = (patch: Partial<CaptureForm>) => (this.form = { ...this.form, ...patch });

	/** A screenshot of the page or the display, or a recording of the page; the new file shows once it is listed. */
	async capture(kind: "url" | "screen" | "record"): Promise<boolean> {
		const t = this.target();
		if (!t || this.form.busy) return false;
		const size = VIEWPORTS.find((v) => v.value === this.form.viewport) ?? VIEWPORTS[0];
		this.setForm({ busy: kind, error: null, warnings: [] });
		try {
			const done =
				kind === "record"
					? await this.api.record(t.workspaceId, { container: t.container, mode: "url", url: this.form.url.trim(), width: size.width, height: size.height, seconds: this.form.seconds })
					: await this.api.capture(t.workspaceId, { container: t.container, mode: kind, url: kind === "url" ? this.form.url.trim() : undefined, width: size.width, height: size.height, fullPage: this.form.fullPage });
			this.paths = this.paths.includes(done.path) ? this.paths : [...this.paths, done.path];
			this.setForm({ busy: null, warnings: done.warnings });
			return true;
		} catch (err) {
			this.setForm({ busy: null, error: err instanceof Error ? err.message : "It could not be captured." });
			return false;
		}
	}
}
