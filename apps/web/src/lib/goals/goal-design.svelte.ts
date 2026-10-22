/**
 * A goal's Design tab: what its agent wrote in `goals/<slug>/design/` of the workspace home (research.json, rules.md,
 * system.json, and the preview screens as a prototype manifest, prototype.json), read through the workspace's file
 * route. Comments on the screens are kept here until Refine, which sends them to the goal's agent as one message (the
 * prototype's Refine message), so it makes the next round.
 */
import { manifestView, parseManifest, prototypeRefineMessage, type ManifestView } from "@yard/shared/canvas";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export interface DesignReference {
	title: string;
	source: string;
	url?: string;
	/** A workspace path (or an address) of its picture. */
	image?: string;
	kept: boolean;
	note?: string;
}

export interface DesignRule {
	text: string;
	source: string | null;
	slop: boolean;
	a11y: boolean;
}

export interface DesignSystem {
	name: string;
	draft: number | null;
	colors: { name: string; value: string }[];
	type: { body?: string; ui?: string; code?: string };
	components: string[];
}

export type DesignTab = "research" | "rules" | "system" | "screens";

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** research.json: the references, without the entries that are not one. */
export function parseResearch(text: string): DesignReference[] {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return [];
	}
	if (!Array.isArray(data)) return [];
	return data.flatMap((entry): DesignReference[] => {
		if (!entry || typeof entry !== "object") return [];
		const e = entry as Record<string, unknown>;
		const title = str(e.title);
		if (!title) return [];
		return [{ title, source: str(e.source) ?? "", url: str(e.url), image: str(e.image), kept: e.kept === true, note: str(e.note) }];
	});
}

/** rules.md: one `- ` line per rule, its source in brackets, `(slop)` and `(a11y)` marks. */
export function parseRules(text: string): DesignRule[] {
	return text.split("\n").flatMap((line): DesignRule[] => {
		const m = /^\s*[-*]\s+(.+)$/.exec(line);
		if (!m) return [];
		let body = m[1]!;
		const slop = /\(slop\)/i.test(body);
		const a11y = /\(a11y\)/i.test(body);
		body = body.replace(/\((slop|a11y)\)/gi, "");
		const source = /\[([^\]]+)\]/.exec(body)?.[1]?.trim() ?? null;
		body = body.replace(/\[[^\]]+\]/g, "").replace(/\s+/g, " ").trim().replace(/[\s·:-]+$/, "");
		return body ? [{ text: body, source, slop, a11y }] : [];
	});
}

/** system.json, with what is missing left empty. */
export function parseSystem(text: string): DesignSystem | null {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return null;
	}
	if (!data || typeof data !== "object") return null;
	const d = data as Record<string, unknown>;
	const colors = Array.isArray(d.colors) ? d.colors.flatMap((c) => (c && typeof c === "object" && str((c as { name?: unknown }).name) && str((c as { value?: unknown }).value) ? [{ name: str((c as { name: string }).name)!, value: str((c as { value: string }).value)! }] : [])) : [];
	const type = d.type && typeof d.type === "object" ? (d.type as Record<string, unknown>) : {};
	return {
		name: str(d.name) ?? "Design system",
		draft: typeof d.draft === "number" ? d.draft : null,
		colors,
		type: { body: str(type.body), ui: str(type.ui), code: str(type.code) },
		components: Array.isArray(d.components) ? d.components.flatMap((c) => (str(c) ? [str(c)!] : [])) : [],
	};
}

/** A colour the agent wrote that a style can take: a hex, rgb()/hsl() or oklch() value; anything else is not drawn. */
export const safeColor = (value: string): string | null => (/^#[0-9a-f]{3,8}$/i.test(value) || /^(rgb|rgba|hsl|hsla|oklch|oklab)\([0-9.,%\s/-]+\)$/i.test(value) ? value : null);

type Loaded<T> = { state: "loading" } | { state: "missing" } | { state: "error"; error: string } | { state: "ok"; value: T };

export class GoalDesignState {
	tab = $state<DesignTab>("screens");
	research = $state.raw<Loaded<DesignReference[]>>({ state: "loading" });
	rules = $state.raw<Loaded<DesignRule[]>>({ state: "loading" });
	system = $state.raw<Loaded<DesignSystem>>({ state: "loading" });
	screens = $state.raw<Loaded<ManifestView>>({ state: "loading" });
	/** Every rule, not only the first five. */
	allRules = $state(false);
	/** Comments on the screens, by screen id, not sent yet. */
	comments = $state.raw<Record<string, string[]>>({});
	/** The comment being written, by screen id. */
	drafts = $state<Record<string, string>>({});
	/** The screen whose comment box is open. */
	commenting = $state<string | null>(null);
	/** The screen shown large. */
	zoomed = $state<string | null>(null);
	refining = $state(false);
	#reading = 0;

	constructor(
		readonly session: WorkspaceSession,
		readonly slug: string,
	) {}

	get dir(): string {
		return `goals/${this.slug}/design`;
	}

	/** Where a picture loads from: an address as it is, a workspace path through the file route. */
	src(path: string): string {
		return /^https?:\/\//.test(path) ? path : this.session.fileUrl(path);
	}

	async #read(name: string): Promise<string | null> {
		const res = await fetch(this.session.fileUrl(`${this.dir}/${name}`), { credentials: "include" });
		if (res.status === 404) return null;
		if (!res.ok) throw new Error(`${name} could not be read (${res.status}).`);
		return res.text();
	}

	async #one<T>(name: string, parse: (text: string) => T | string | null, set: (v: Loaded<T>) => void, n: number): Promise<void> {
		try {
			const text = await this.#read(name);
			if (n !== this.#reading) return;
			if (text === null) return set({ state: "missing" });
			const value = parse(text);
			// A string is the parser's own reason.
			set(value === null ? { state: "error", error: `${name} is not in the expected format.` } : typeof value === "string" ? { state: "error", error: value } : { state: "ok", value });
		} catch (err) {
			if (n === this.#reading) set({ state: "error", error: err instanceof Error ? err.message : String(err) });
		}
	}

	/** No design yet: every part is missing, and nothing is read. */
	none(): void {
		++this.#reading;
		this.research = { state: "missing" };
		this.rules = { state: "missing" };
		this.system = { state: "missing" };
		this.screens = { state: "missing" };
	}

	/** Reads the four files again (what is on screen stays until each one is in). */
	load(): Promise<void> {
		const n = ++this.#reading;
		return Promise.all([
			this.#one("research.json", parseResearch, (v) => (this.research = v), n),
			this.#one("rules.md", parseRules, (v) => (this.rules = v), n),
			this.#one("system.json", parseSystem, (v) => (this.system = v), n),
			this.#one(
				"prototype.json",
				(text) => {
					const parsed = parseManifest(text);
					return parsed.ok ? manifestView(parsed.manifest, this.dir) : parsed.error;
				},
				(v) => (this.screens = v),
				n,
			),
		]).then(() => undefined);
	}

	get references(): DesignReference[] {
		return this.research.state === "ok" ? this.research.value : [];
	}

	get ruleList(): DesignRule[] {
		return this.rules.state === "ok" ? this.rules.value : [];
	}

	get manifest(): ManifestView | null {
		return this.screens.state === "ok" ? this.screens.value : null;
	}

	get commentCount(): number {
		return Object.values(this.comments).reduce((n, list) => n + list.length, 0);
	}

	comment(screenId: string): void {
		const text = this.drafts[screenId]?.trim();
		if (!text) return;
		this.comments = { ...this.comments, [screenId]: [...(this.comments[screenId] ?? []), text] };
		this.drafts[screenId] = "";
	}

	removeComment(screenId: string, index: number): void {
		this.comments = { ...this.comments, [screenId]: (this.comments[screenId] ?? []).filter((_, i) => i !== index) };
	}

	/** The message Refine sends: the prototype's Refine message for the screens of the latest round. */
	refineMessage(): string | null {
		const view = this.manifest;
		if (!view || this.commentCount === 0) return null;
		const comments = Object.entries(this.comments).flatMap(([screen, list]) => list.map((text) => ({ screen, text })));
		return prototypeRefineMessage({ title: view.title, dir: this.dir, round: view.round, screens: view.screens, comments, changes: view.changes });
	}

	/** Sends the comments to the goal's agent; they are cleared once it has the message. */
	async refine(chatId: string | null, onerror: (message: string) => void): Promise<boolean> {
		const text = this.refineMessage();
		if (!text || !chatId || this.refining) return false;
		this.refining = true;
		try {
			const chat = this.session.chats.controller(chatId, null);
			const sent = await chat.send(text);
			if (!sent) {
				onerror(chat.problem?.message ?? "The goal's agent could not be asked.");
				return false;
			}
			this.comments = {};
			this.commenting = null;
			return true;
		} finally {
			this.refining = false;
		}
	}
}
