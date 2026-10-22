/**
 * One evaluator per entity kind, registered once into the shared kind registry. An evaluator says what the agent
 * reads of an entity (its own text and files) and which entities it holds; `collect` (`@yard/shared/entity`)
 * follows those, each once, within the size budget. What the old per-block code in `context.ts` did for notes,
 * docs and prototypes is here per kind, so a new kind adds one function and no branch.
 */
import { changeLogLines, pendingComments, PROTOTYPE_MANIFEST, ROUND_COMMENTS, roundDir } from "@yard/shared/canvas";
import { parseCodeTarget, readReference, type Reference } from "@yard/shared/doc";
import { type ContextLeaf, type EntityKind, type EntityRef, type EvaluateContext, registerBuiltinEntityKinds, setEntityEvaluator } from "@yard/shared/entity";
import type { EntityHost } from "./host.ts";

/** A doc is inlined up to this many characters. */
export const DOC_TEXT_LIMIT = 12_000;
const FILE_LIMIT = 8_000;

const hostOf = (context: EvaluateContext): EntityHost => context.host as EntityHost;
const gone = (ref: EntityRef, what: string): ContextLeaf => ({ title: ref.label ?? ref.id, summary: `${what} is gone (deleted, merged or no longer reachable)`, text: "", files: [], refs: [] });
const cut = (text: string, limit: number): string => (text.length > limit ? `${text.slice(0, limit)}\n…(shortened; read the file for the rest)` : text);

/** The entity a doc reference points at. A repository is named by the directory name the reference holds. */
export function entityOfReference(ref: Reference, host: Pick<EntityHost, "repoIdOfSlug">): EntityRef | null {
	const label = ref.title || undefined;
	const withLabel = <T extends EntityRef>(entity: T): T => (label ? { ...entity, label } : entity);
	switch (ref.kind) {
		case "doc":
		case "project":
		case "prototype":
		case "canvas":
		case "research":
			return withLabel({ kind: ref.kind, id: ref.target });
		case "block":
			return withLabel({ kind: "block", id: ref.target });
		case "image":
		case "file":
			return withLabel({ kind: "file", id: ref.target });
		case "link":
			return withLabel({ kind: "url", id: ref.target });
		case "repo": {
			const repoId = host.repoIdOfSlug(ref.target) ?? ref.target;
			return withLabel({ kind: "repo", id: repoId, repo: { repoId } });
		}
		case "code": {
			const code = parseCodeTarget(ref.target);
			if (!code) return null;
			const repoId = host.repoIdOfSlug(code.repo) ?? code.repo;
			return withLabel({ kind: "file", id: `${repoId}:${code.path}`, repo: { repoId, path: code.path, ...(code.ref ? { ref: { type: "branch" as const, name: code.ref } } : {}), ...(code.from ? { lines: { from: code.from, ...(code.to ? { to: code.to } : {}) } } : {}) } });
		}
		case "branch":
		case "pr": {
			const at = ref.target.indexOf("::");
			const slug = ref.target.slice(0, at);
			const rest = ref.target.slice(at + 2);
			const repoId = host.repoIdOfSlug(slug) ?? slug;
			return ref.kind === "pr" ? withLabel({ kind: "repo-pr", id: `${repoId}#${rest}`, repo: { repoId, ref: { type: "pr", name: rest, number: Number(rest) } } }) : withLabel({ kind: "repo-branch", id: `${repoId}@${rest}`, repo: { repoId, ref: { type: "branch", name: rest } } });
		}
	}
}

/** Every entity a piece of Markdown references, each once, in the order written. */
export function referencesOfMarkdown(markdown: string, host: Pick<EntityHost, "repoIdOfSlug">): EntityRef[] {
	const out = new Map<string, EntityRef>();
	for (let at = markdown.indexOf("[["); at >= 0; at = markdown.indexOf("[[", at + 2)) {
		const found = readReference(markdown.slice(at));
		const entity = found && entityOfReference(found.ref, host);
		if (entity) out.set(`${entity.kind}:${entity.id}`, entity);
	}
	return [...out.values()];
}

const DOC_FILE = (path: string) => ({ path, root: "" });

const evaluators: Partial<Record<EntityKind, (ref: EntityRef, host: EntityHost) => ContextLeaf | Promise<ContextLeaf>>> = {
	doc(ref, host) {
		const doc = host.doc(ref.id);
		if (!doc) return gone(ref, "This doc");
		const refs = referencesOfMarkdown(doc.markdown, host);
		for (const path of doc.files) if (!refs.some((r) => r.kind === "file" && r.id === path)) refs.push({ kind: "file", id: path });
		return { title: doc.title || "Untitled", summary: doc.archived ? "Archived doc" : "Doc", text: cut(doc.markdown, DOC_TEXT_LIMIT), files: [], refs };
	},
	async file(ref, host) {
		const from = ref.repo ? { repoId: ref.repo.repoId, ...(ref.repo.ref ? { ref: ref.repo.ref.name } : {}) } : undefined;
		const path = ref.repo?.path ?? ref.id;
		const read = await host.file(path, from);
		if (!read) return gone(ref, "This file");
		const where = from ? `${host.repoSlug(from.repoId) ?? from.repoId}${from.ref ? ` at ${from.ref}` : ""}` : "workspace";
		const lines = ref.repo?.lines;
		let text = read.text ?? "";
		if (lines && text) text = text.split("\n").slice(lines.from - 1, lines.to ?? lines.from).join("\n");
		return {
			title: path.split("/").pop() || path,
			summary: `${path} (${where}${lines ? `, lines ${lines.from}${lines.to ? `-${lines.to}` : ""}` : ""})`,
			text: read.binary ? "(not text)" : cut(text, FILE_LIMIT),
			files: [from ? { path, root: host.repoSlug(from.repoId) ?? from.repoId, ...(from.ref ? { ref: from.ref } : {}) } : DOC_FILE(path)],
			refs: [],
		};
	},
	prototype(ref, host) {
		const block = host.block(ref.id);
		if (!block || block.type !== "prototype") return gone(ref, "This prototype");
		if (!block.dir || block.round < 1) return { title: block.title || "Prototype", summary: "Not made yet", text: block.request?.what ? `Asked for: ${block.request.what}` : "", files: [], refs: [] };
		const lines: string[] = [`Round ${block.round}, ${block.screens.length} screens, in ${roundDir(block.dir, block.round)}/ (manifest ${block.dir}/${PROTOTYPE_MANIFEST}).`];
		const files: ContextLeaf["files"] = [DOC_FILE(`${block.dir}/${PROTOTYPE_MANIFEST}`)];
		for (const screen of block.screens) {
			const state = screen.kept === false ? "rejected (not kept)" : "kept";
			lines.push(`- screen “${screen.name}” [${screen.id}] — ${state}${screen.capture ? ", a capture of the page as it is today" : ""}`);
			for (const comment of pendingComments(block.comments, screen.id)) lines.push(`  - open comment${comment.author ? ` (${comment.author})` : ""}: ${comment.text.replace(/\s+/g, " ").slice(0, 600)}`);
			if (screen.page) files.push(DOC_FILE(screen.page));
			files.push(DOC_FILE(screen.image));
		}
		for (const comment of pendingComments(block.comments, ROUND_COMMENTS)) lines.push(`- open comment on the whole round${comment.author ? ` (${comment.author})` : ""}: ${comment.text.replace(/\s+/g, " ").slice(0, 600)}`);
		lines.push(...changeLogLines(block.changes, block.screens));
		if (block.sources.length) lines.push(`Made from: ${block.sources.slice(0, 30).join(", ")}`);
		return { title: block.title || "Prototype", summary: `Prototype, round ${block.round}`, text: lines.join("\n"), files, refs: [] };
	},
	research(ref, host) {
		const r = host.research(ref.id);
		if (!r) return gone(ref, "This investigation");
		return { title: r.title, summary: "Investigation", text: cut(r.notes, DOC_TEXT_LIMIT), files: r.files.map(DOC_FILE), refs: [] };
	},
	project(ref, host) {
		const p = host.project(ref.id);
		if (!p) return gone(ref, "This project");
		const refs: EntityRef[] = p.repos.map((r) => ({ kind: "repo" as const, id: r.repoId, repo: { repoId: r.repoId, ...(r.branch ? { ref: { type: "branch" as const, name: r.branch } } : {}) } }));
		for (const url of p.links) refs.push({ kind: "url", id: url });
		return { title: p.title, summary: `Project on ${p.repos.map((r) => `${host.repoSlug(r.repoId) ?? r.repoId}${r.branch ? `@${r.branch}` : ""}`).join(", ") || "no repository"}`, text: cut(p.spec, DOC_TEXT_LIMIT), files: p.files.map(DOC_FILE), refs };
	},
	canvas(ref, host) {
		const c = host.canvas(ref.id);
		if (!c) return gone(ref, "This canvas");
		return { title: c.title, summary: `Canvas with ${c.blocks.length} blocks`, text: cut(c.blocks.map((b) => `- ${b.title}${b.text ? `: ${b.text.replace(/\s+/g, " ").slice(0, 200)}` : ""}`).join("\n"), DOC_TEXT_LIMIT), files: [], refs: [] };
	},
	block(ref, host) {
		const block = host.block(ref.id);
		if (!block) return gone(ref, "This block");
		const title = ("title" in block && block.title) || block.type;
		return { title, summary: `Block (${block.type})`, text: "", files: "file" in block && typeof block.file === "string" && block.file ? [DOC_FILE(block.file)] : [], refs: [] };
	},
	repo(ref, host) {
		const repoId = ref.repo?.repoId ?? ref.id;
		const repo = host.repo(repoId);
		if (!repo) return gone(ref, "This repository");
		return { title: repo.name, summary: `Repository, default branch ${repo.defaultBranch}${ref.repo?.ref ? `, at ${ref.repo.ref.name}` : ""}`, text: repo.description ?? "", files: [], refs: [] };
	},
	async "repo-branch"(ref, host) {
		const repoId = ref.repo!.repoId;
		const name = ref.repo!.ref!.name;
		const repo = host.repo(repoId);
		const branch = await host.branch(repoId, name);
		if (!repo || !branch) return gone(ref, `The branch ${name}`);
		return {
			title: `${repo.name}@${name}`,
			summary: `Branch ${name} of ${repo.name} at ${branch.sha.slice(0, 7)}${branch.ahead ? `, ${branch.ahead} ahead of ${repo.defaultBranch}` : ""}${branch.pr ? `, pull request #${branch.pr}` : ""}`,
			text: branch.changedFiles.length ? `Changed against ${repo.defaultBranch}:\n${branch.changedFiles.slice(0, 100).map((f) => `- ${f}`).join("\n")}` : "",
			files: branch.changedFiles.slice(0, 100).map((path) => ({ path, root: host.repoSlug(repoId) ?? repoId, ref: name })),
			refs: [],
		};
	},
	async "repo-pr"(ref, host) {
		const repoId = ref.repo!.repoId;
		const number = ref.repo!.ref!.number!;
		const repo = host.repo(repoId);
		const pr = await host.pr(repoId, number);
		if (!repo || !pr) return gone(ref, `Pull request #${number}`);
		const text = [pr.body, pr.changedFiles.length ? `Changed files:\n${pr.changedFiles.slice(0, 100).map((f) => `- ${f}`).join("\n")}` : "", ...pr.comments.slice(0, 30).map((c) => `Comment by ${c.author}: ${c.text.replace(/\s+/g, " ").slice(0, 500)}`)].filter(Boolean).join("\n\n");
		return { title: `${repo.name}#${number} ${pr.title}`, summary: `Pull request #${number} (${pr.state}) ${pr.head} → ${pr.base}`, text: cut(text, DOC_TEXT_LIMIT), files: pr.changedFiles.slice(0, 100).map((path) => ({ path, root: host.repoSlug(repoId) ?? repoId, ref: pr.head })), refs: [] };
	},
	url(ref) {
		return { title: ref.label ?? ref.id, summary: "Link", text: ref.id, files: [], refs: [] };
	},
};

let registered = false;
/** Registers the evaluators once, onto the shared kind registry. */
export function registerEntityEvaluators(): void {
	if (registered) return;
	registered = true;
	registerBuiltinEntityKinds();
	for (const [kind, evaluate] of Object.entries(evaluators) as [EntityKind, NonNullable<(typeof evaluators)[EntityKind]>][]) {
		setEntityEvaluator(kind, (ref, context) => evaluate(ref, hostOf(context)));
	}
}
