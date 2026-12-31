/**
 * New project (plan O5, Pane workspace-new.html), the pure half: the key a name suggests (the same rule as the API's
 * `lib/project-key.ts`, so the field shows what the server would pick), what each part is, the request the dialog
 * sends, and the summary it shows beside the form ("6 parts · 2 repos · 8 grants").
 */
import type { CreateProjectInput, ProjectPart, ProjectTemplate, ProjectTemplateRepo } from "@yard/shared/contract";
import type { IconName } from "@yard/shared/ui/icons.ts";

export const KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;
const MAX_KEY = 6;

/** The key a name suggests: the first letters of its words (2–6), or the start of a one-word name. Mirrors the API. */
export function deriveKey(name: string): string {
	const words = name
		.normalize("NFKD")
		.replace(/[^\x00-\x7f]/g, "")
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.toUpperCase()
		.split(/[^A-Z0-9]+/)
		.filter(Boolean)
		.filter((w, _, all) => /^[A-Z]/.test(w) || !all.some((x) => /^[A-Z]/.test(x)));
	let key = words.length >= 2 ? words.map((w) => w[0]).join("") : (words[0] ?? "").slice(0, 4);
	if (key.length < 2 && words[0]) key = (key + words[0].slice(1)).slice(0, Math.max(2, key.length));
	key = key.replace(/^[0-9]+/, "").slice(0, MAX_KEY);
	if (!key) return "PRJ";
	return key.length < 2 ? `${key}X` : key;
}

/** `base` when it is free, else `base` with the lowest number from 2 that is (cut so the whole stays within 6). */
export function nextFreeKey(base: string, taken: ReadonlySet<string>): string {
	if (!taken.has(base)) return base;
	for (let n = 2; ; n++) {
		const suffix = String(n);
		const key = base.slice(0, MAX_KEY - suffix.length) + suffix;
		if (!taken.has(key)) return key;
	}
}

/** What is wrong with a typed key, or null when it may be sent. */
export function keyProblem(key: string, taken: ReadonlySet<string>): string | null {
	if (!key) return null;
	if (!KEY_PATTERN.test(key)) return "2 to 6 capital letters or digits, starting with a letter";
	if (taken.has(key)) return `${key} is taken; ${nextFreeKey(key, taken)} is free`;
	return null;
}

/** The free key in a `409 key_taken` message ("The key GULL is taken; GULL2 is free."), if it names one. */
export function suggestedKey(message: string): string | null {
	return /;\s*([A-Z][A-Z0-9]{1,5}) is free/.exec(message)?.[1] ?? null;
}

export interface PartMeta {
	label: string;
	icon: IconName;
	/** What it makes, as the summary says it. */
	makes: string;
}

export const PARTS: Record<ProjectPart, PartMeta> = {
	items: { label: "Items", icon: "circle-dot", makes: "Items: Board and Backlog" },
	docs: { label: "Docs", icon: "file-text", makes: "Docs, with the template's pages" },
	files: { label: "Files", icon: "folder", makes: "A files folder" },
	prototypes: { label: "Prototypes", icon: "frame", makes: "Prototypes" },
	channel: { label: "Channel", icon: "messages-square", makes: "A channel under Projects in Chat" },
	automations: { label: "Automations", icon: "workflow", makes: "Automations" },
	app: { label: "Hosted app", icon: "app-window", makes: "A hosted app" },
	photos: { label: "Photos", icon: "images", makes: "Photos" },
};

/** The parts a blank project starts with. */
export const BLANK_PARTS: ProjectPart[] = ["items", "docs", "files", "channel"];

/** The phone sheet's steps, in order. */
export const STEPS = ["basics", "parts", "repos", "grants", "review"] as const;
export type Step = (typeof STEPS)[number];
export const STEP_LABEL: Record<Step, string> = { basics: "Basics", parts: "Parts", repos: "Repos", grants: "Access", review: "Review" };

/** An org repo as the dialog lists it: attached or not, and the branch the project's worktree takes. */
export interface RepoRow {
	repoId: string;
	name: string;
	fullName: string;
	defaultBranch: string;
	attached: boolean;
	/** Empty: the repo's default branch. */
	branch: string;
}

export interface Grants {
	machines: string[];
	agentAccounts: string[];
	secrets: string[];
}

export interface Draft {
	name: string;
	key: string;
	runnerId: string | null;
	templateId: string | null;
	parts: ProjectPart[];
	repos: RepoRow[];
	grants: Grants;
}

/** The request Create project sends. The first attached repo is the project's main one. */
export function toInput(draft: Draft): CreateProjectInput {
	const attached = draft.repos.filter((r) => r.attached);
	return {
		name: draft.name.trim(),
		...(draft.key ? { key: draft.key } : {}),
		runnerId: draft.runnerId ?? "",
		...(draft.templateId ? { templateId: draft.templateId } : {}),
		parts: draft.parts,
		repos: attached.map((r, i) => ({ repoId: r.repoId, ...(r.branch.trim() ? { branch: r.branch.trim() } : {}), ...(i === 0 ? { main: true } : {}) })),
		grants: { machines: draft.grants.machines.filter((id) => id !== draft.runnerId), agentAccounts: draft.grants.agentAccounts, secrets: draft.grants.secrets },
	};
}

export interface Counts {
	parts: number;
	repos: number;
	grants: number;
}

export function counts(draft: Draft): Counts {
	const machines = new Set([...draft.grants.machines, ...(draft.runnerId ? [draft.runnerId] : [])]);
	return { parts: draft.parts.length, repos: draft.repos.filter((r) => r.attached).length, grants: machines.size + draft.grants.agentAccounts.length + draft.grants.secrets.length };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The foot's line: "6 parts · 2 repos · 8 grants". */
export function countsLine(c: Counts): string {
	return [plural(c.parts, "part"), plural(c.repos, "repo"), plural(c.grants, "grant")].join(" · ");
}

/** Why Create project cannot be pressed yet, or null. */
export function blocker(draft: Draft, keyError: string | null): string | null {
	if (!draft.name.trim()) return "Name the project";
	if (!draft.runnerId) return "Pick a machine for it to run on";
	if (keyError) return keyError;
	if (draft.parts.length === 0) return "Pick at least one part";
	return null;
}

/** A template's repos the dialog cannot attach: new repos and forks are made after the project, from its settings. */
export function laterRepos(template: ProjectTemplate | null): ProjectTemplateRepo[] {
	return (template?.repos ?? []).filter((r) => r.kind !== "worktree");
}

/** The dialog's first state: a blank project on the first online machine, with every agent of the caller's granted. */
export function blankDraft(runnerId: string | null, accountIds: string[] = []): Draft {
	return { name: "", key: "", runnerId, templateId: null, parts: [...BLANK_PARTS], repos: [], grants: { machines: [], agentAccounts: accountIds, secrets: [] } };
}

/** Switches the template: its parts replace the ticked ones; a blank project gets the blank parts back. */
export function withTemplate(draft: Draft, template: ProjectTemplate | null): Draft {
	return { ...draft, templateId: template?.id ?? null, parts: template ? [...template.parts] : [...BLANK_PARTS] };
}

export function toggle<T>(list: readonly T[], value: T, on: boolean): T[] {
	return on ? (list.includes(value) ? [...list] : [...list, value]) : list.filter((v) => v !== value);
}

/** Whether an org repo matches the attach picker's search: its name or `owner/name`, any case. */
export function repoMatches(repo: Pick<RepoRow, "name" | "fullName">, query: string): boolean {
	const q = query.trim().toLowerCase();
	return !q || repo.name.toLowerCase().includes(q) || repo.fullName.toLowerCase().includes(q);
}
