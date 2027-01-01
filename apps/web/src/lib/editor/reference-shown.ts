// What a reference shows and what its host answers: plain data, apart from the editor so app state can use it
// without loading Tiptap (`load.svelte.ts`). The editor side is `references.svelte.ts`.
import { parseCodeTarget, referenceLabel, type Reference } from "@yard/shared/doc";
import type { DocEmbedData, ReferenceKind, ReferenceOptionRow } from "@yard/shared/ui";
import type { EditorFiles } from "./attachments.svelte.ts";

/** What a reference shows. */
export interface ReferenceShown {
	kind: ReferenceKind;
	title: string;
	/** The kind in a word: `NOTE`, `REPO`, `PDF`. */
	label?: string;
	meta?: string;
	/** Address of the picture, for an image. */
	src?: string;
	/** A few lines of it, on a line of its own: a note's first lines, a link's description, what an object is. */
	text?: string;
	/** A small picture beside its title (a link's picture, a prototype's first screen). */
	thumb?: string;
	/** Its state in a word or two, beside its title: "Archived", "2 not kept". */
	status?: string;
	/** What it points at is not there. */
	missing?: boolean;
	/** A prototype's screens as it shows them on a line of its own: the kept ones, each with its picture. */
	screens?: ReferenceScreen[];
}

/** A screen of a prototype as a reference shows it. */
export interface ReferenceScreen {
	id: string;
	name: string;
	src: string;
}

/** Something the picker offers. `id` is unique among the options given together. */
export interface ReferenceOption extends ReferenceOptionRow {
	ref: Reference;
	/** Picking it opens the picker on this scope instead of putting anything in: a repository, then a file of it. */
	next?: ReferenceScope;
}

/** Which things a picker lists. `code:<repo>` lists a repository's files, `code:<repo>/<path>` the lines of one. */
export type ReferenceScope = "block" | "repo" | "any" | `kind:${string}` | `code:${string}`;

/** What the picker says while it lists a scope: its name, the search field's hint, and what shows with nothing to list. */
export interface ReferencePrompt {
	label: string;
	placeholder: string;
	empty: string;
}

/** What the editor needs from its host to show, open and add references. */
export interface EditorReferences {
	/** What a reference points at right now. Called inside an effect: what it reads reactively keeps the card up to date. */
	show(ref: Reference): ReferenceShown;
	/**
	 * A run or a hosted app on a line of its own (`[[run:…]]`, `[[app:…]]`) as a live card with its state (`DocEmbed`
	 * kinds `run` and `app`); null to draw it as a plain reference. Read inside an effect: the card follows the run.
	 */
	embed?(ref: Reference): DocEmbedData | null;
	/** A reference was pressed. */
	open(ref: Reference): void;
	/** One screen of a prototype reference was pressed. Without it, the reference opens as a whole. */
	openScreen?(ref: Reference, screenId: string): void;
	/** What can be referenced, in the order to offer it. Read reactively while the picker is open. */
	options(scope: ReferenceScope): ReferenceOption[];
	/** What matches the search in a scope the host searches itself (a repository's files, a line range); null for the others, which the picker filters by their words. */
	search?(scope: ReferenceScope, query: string): ReferenceOption[] | null;
	/** What the picker says for a scope; null keeps its own words. */
	prompt?(scope: ReferenceScope): ReferencePrompt | null;
	/** More options are still being fetched. */
	readonly loading: boolean;
	/** The picker opened (the host may start fetching what it lists) or closed. */
	picking?(open: boolean): void;
	/** An option was chosen. Resolves to the reference to put in, once whatever it needs (linking the block) is done; rejects with a readable message. */
	pick(option: ReferenceOption): Promise<Reference>;
	/** Picking did not work. */
	failed?(error: unknown): void;
	/** A file was uploaded and is now referenced. */
	uploaded?(path: string, size: number): void;
	/**
	 * What "/" offers to reference. Without it: blocks and repositories (a spec beside its canvas). The Docs app offers
	 * objects of the org (`kind:object`, an embed with a live preview) and people and agents (`kind:person`) instead.
	 */
	readonly offers?: { blocks?: boolean; repos?: boolean; objects?: boolean; people?: boolean };
}

const KIND_LABEL: Record<Reference["kind"], string> = { image: "Image", file: "File", link: "Link", block: "Block", repo: "Repository", code: "Code", doc: "Doc", project: "Project", prototype: "Prototype", canvas: "Canvas", research: "Research project", branch: "Branch", pr: "Pull request", issue: "Issue", task: "Task", cycle: "Cycle", "calendar-entry": "Calendar entry", conversation: "Conversation", "conversation-message": "Message", person: "Person", date: "Date", object: "Object", run: "Run", app: "App" };
const shortUrl = (url: string): string => url.replace(/^https?:\/\//i, "").replace(/\/$/, "");

/** A reference alone on its line (`[[run:run_1]](Nightly)`, as Chat or an agent writes one): pasted, it becomes its card. */
const REFERENCE_LINE = /^[ \t]*\[\[[a-z-]+:[^\]\n]+\]\](\([^\n]*\))?[ \t]*$/m;
export const hasReferenceLine = (text: string): boolean => REFERENCE_LINE.test(text);

/** What a reference shows where nothing can look its target up (a note on the canvas): its own words. */
export function plainReference(ref: Reference, files: EditorFiles | null): ReferenceShown {
	const title = referenceLabel(ref);
	switch (ref.kind) {
		case "image":
			return { kind: "image", title, label: KIND_LABEL.image, meta: ref.target, src: files?.url(ref.target) };
		case "link":
			return { kind: "link", title, label: KIND_LABEL.link, meta: shortUrl(ref.target) };
		case "block":
			return { kind: "block", title, label: KIND_LABEL.block };
		case "code": {
			const code = parseCodeTarget(ref.target)!;
			const range = code.from === undefined ? "" : `:${code.from}${code.to && code.to !== code.from ? `-${code.to}` : ""}`;
			const at = files?.codeHref?.(code.repo, code.path, code.from);
			const meta = `${code.repo}/${code.path}${range}`;
			return at && !at.known ? { kind: "code", title, label: KIND_LABEL.code, meta: `${meta}, not in this workspace`, missing: true } : { kind: "code", title, label: KIND_LABEL.code, meta };
		}
		case "object":
			// Only a host that looks objects up (the Docs app) knows what it is: alone it reads as its label.
			return { kind: "doc", title, label: KIND_LABEL.object };
		// A run or a hosted app as a chip or a plain card, where the host draws no live card (`EditorReferences.embed`).
		case "run":
			return { kind: "task", title, label: KIND_LABEL.run, meta: ref.target };
		case "app":
			return { kind: "project", title, label: KIND_LABEL.app, meta: ref.target };
		default:
			return { kind: ref.kind, title, label: KIND_LABEL[ref.kind], meta: ref.target };
	}
}
