/**
 * What a project gets of a context plan: the blocks to link onto its canvas (each from the sheet it is on), the
 * other files to copy into its directory, the files Yard writes for things that have none, the manifest of it all,
 * and what the API needs besides (the repositories to check out, the titles an AI name is made from, what the
 * prototypes still ask). Making a project and linking into it later both go through here, so they hold the same.
 */
import { linkable, prototypeBrief, pendingComments } from "@yard/shared/canvas";
import { entityKey, type ContextItem, type ContextPlan, type EntityRef } from "@yard/shared/entity";
import type { ContextManifestEntry, ProjectPlan } from "@yard/shared/protocol";
import type { DocsHost } from "./chat/context-host.ts";

export interface ProjectContext {
	plan: ProjectPlan;
	/** Directory names under `repos/` of the repositories the context reads: checked out (read only, unless chosen) in the project. */
	repos: string[];
	/** The blocks given (not followed into): what the project's row keeps as linked. */
	linked: string[];
	/** Each block's title and the start of a note's text: what an AI name is made from besides the instructions. */
	named: { title: string; excerpt?: string }[];
	/** What each prototype among the context still asks of its screens: added to the first instructions. */
	briefs: string[];
	/** The first prototype's title: a project made from one alone is called that. */
	prototypeTitle: string;
}

/** A thing's key in the manifest: the same thing on another sheet is another thing. */
export const manifestKey = (ref: EntityRef): string => `${entityKey(ref)}${ref.scope?.sheetId ? `@${ref.scope.sheetId}` : ""}`;

/**
 * Where a file of the plan is in the project's directory: the same path, except a block's own files (its text, its
 * metadata), which come to the project's own canvas, and a repository's, which are under its checkout.
 */
function projectPath(file: ContextPlan["files"][number]): string {
	if (file.root === "home") return file.entity.kind === "block" ? file.path.replace(/^sheets\/sht_[0-9a-z]+\//, "") : file.path;
	const lines = file.lines ? `#L${file.lines.from}${file.lines.to ? `-${file.lines.to}` : ""}` : "";
	return `${file.repo}/${file.path}${lines}`;
}

export async function projectContextOf(plan: ContextPlan, host: DocsHost, options: { leaveOut?: ReadonlySet<string> } = {}): Promise<ProjectContext> {
	const groups = new Map<string | null, string[]>();
	const linked: string[] = [];
	const named: ProjectContext["named"] = [];
	const briefs: string[] = [];
	let prototypeTitle = "";
	for (const item of plan.items) {
		if (item.ref.kind !== "block") continue;
		const block = await host.block(item.ref);
		if (!block || !linkable(block) || options.leaveOut?.has(block.id)) continue;
		const sheet = item.ref.scope?.sheetId ?? null;
		groups.set(sheet, [...(groups.get(sheet) ?? []), block.id]);
		if (!item.via || item.via.kind !== "block") linked.push(block.id);
		const snap = await host.sheet(sheet);
		named.push({ title: item.title, ...(block.type === "note" ? { excerpt: snap?.notes.get(block.id)?.slice(0, 400) } : {}) });
		if (block.type === "prototype") {
			prototypeTitle ||= block.title;
			const brief = prototypeBrief({ title: block.title, dir: block.dir, round: block.round, screens: block.screens, comments: pendingComments(block.comments), changes: block.changes });
			if (brief) briefs.push(brief);
		}
	}
	// A block brings its own files (its text, its upload, its prototype's round): only the rest is copied as files.
	const files = [...new Set(plan.files.filter((f) => f.root === "home" && !f.generated && f.entity.kind !== "block").map((f) => f.path))];
	const manifest: ContextManifestEntry[] = plan.items.map((item: ContextItem) => ({
		key: manifestKey(item.ref),
		kind: item.kind,
		title: item.title,
		...(item.via ? { via: manifestKey(item.via) } : {}),
		files: item.files.map(projectPath),
		...(item.about ? { about: item.about } : {}),
	}));
	const repos = [...new Set(plan.files.flatMap((f) => (f.root === "repo" && f.repo ? [f.repo] : [])))];
	return {
		plan: { blocks: [...groups].map(([sheet, ids]) => ({ sheet, ids: [...new Set(ids)] })), files, generated: plan.generated, manifest },
		repos,
		linked: [...new Set(linked)],
		named,
		briefs,
		prototypeTitle,
	};
}

/** The entries of `next` merged over those of `current`, by key: what `.yard/context.json` and the project's row hold. */
export const mergeManifest = (current: readonly ContextManifestEntry[], next: readonly ContextManifestEntry[]): ContextManifestEntry[] => [...new Map([...current, ...next].map((entry) => [entry.key, entry])).values()];
