/**
 * The Publish page (prototype "mod-publish"), the system behind `PublishPage.svelte`: the mod loaded with its files,
 * then Publish's form (`PublishModState`) driven by the page's choices: where it goes (a new repo, or next to other
 * mods in a repo), who can install it, the version as patch / minor / major cards, and the checks sorted into the list
 * "Checks before it goes out". Made by the page for one mod.
 */
import type { ModDetail, ModProblem, ModPublishPlan } from "@yard/shared/contract";
import { bumpVersion } from "@yard/shared/mod";
import { api, unwrap } from "#lib/api.ts";
import { PublishModState } from "../publish-mod.svelte.ts";

export type Where = "new" | "beside";
export type Bump = "patch" | "minor" | "major";

export interface VersionChoice {
	version: string;
	bump: Bump | "first";
	label: string;
}

/** The versions to pick from: the next fix, feature and breaking change after the published one, or a first release. */
export function versionChoices(current: string, published: boolean): VersionChoice[] {
	const next = (bump: Bump, label: string): VersionChoice => ({ version: bumpVersion(current, bump), bump, label });
	return published
		? [next("patch", "fix"), next("minor", "feature"), next("major", "breaking")]
		: [{ version: current, bump: "first", label: "first release" }, next("minor", "feature"), next("major", "breaking")];
}

export interface PublishCheck {
	id: string;
	title: string;
	/** ok: nothing found; warn: it may go out, look first; fail: it stops the publish; pending: not run yet. */
	state: "ok" | "warn" | "fail" | "pending";
	detail: string;
	found: ModProblem[];
}

const KEY = /^has (?!an email)/;
const CALLS = /^calls /;
const VERSION = /is not newer than/;

/** The plan's problems and warnings sorted into the checks the API runs (`publishChecks`), each ok when nothing is found. */
export function sortChecks(plan: ModPublishPlan | null): PublishCheck[] {
	type Found = ModProblem & { fail: boolean };
	const all: Found[] = plan ? [...plan.problems.map((p) => ({ ...p, fail: true })), ...plan.warnings.map((p) => ({ ...p, fail: false }))] : [];
	const used = new Set<Found>();
	const take = (test: (p: Found) => boolean): Found[] => {
		const found = all.filter((p) => !used.has(p) && test(p));
		for (const p of found) used.add(p);
		return found;
	};
	const rows: Array<[string, string, string, Found[]]> = [
		["keys", "No keys or personal data in the files", "keys stay in Yard's vault, each installer sets their own", take((p) => KEY.test(p.message) || /email address/.test(p.message))],
		["needs", "Asks for what it uses", "every address it calls is listed under needs in mod.json", take((p) => CALLS.test(p.message))],
		["version", "The version is newer", "than the one published before", take((p) => VERSION.test(p.message))],
		["readme", "README has a picture", "people see it before they install", take((p) => /readme/i.test(p.path))],
	];
	// Whatever is left is the mod's own check (mod.json and its files): listed first.
	rows.unshift(["manifest", "mod.json is valid", "it reads, and its files check", take(() => true)]);
	return rows.map(([id, title, detail, found]) => ({
		id,
		title,
		detail,
		state: !plan ? "pending" : found.some((p) => p.fail) ? "fail" : found.length ? "warn" : "ok",
		found: found.map(({ path, message }) => ({ path, message })),
	}));
}

/** The files of the mod as an indented tree: folders first at each level. */
export function fileTree(paths: string[]): Array<{ path: string; name: string; depth: number; folder: boolean }> {
	const rows = new Map<string, { path: string; name: string; depth: number; folder: boolean }>();
	for (const path of paths) {
		const parts = path.split("/");
		parts.forEach((name, i) => {
			const at = parts.slice(0, i + 1).join("/");
			if (!rows.has(at)) rows.set(at, { path: at, name, depth: i, folder: i < parts.length - 1 });
		});
	}
	return [...rows.values()].sort((a, b) => {
		const pa = a.path.split("/");
		const pb = b.path.split("/");
		for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
			if (pa[i] === pb[i]) continue;
			const fa = i < pa.length - 1 || (i === pa.length - 1 && a.folder);
			const fb = i < pb.length - 1 || (i === pb.length - 1 && b.folder);
			if (fa !== fb) return fa ? -1 : 1;
			return pa[i]!.localeCompare(pb[i]!);
		}
		return pa.length - pb.length;
	});
}

export class PublishPageState {
	mod = $state.raw<ModDetail | null>(null);
	form = $state.raw<PublishModState | null>(null);
	error = $state<string | null>(null);
	where = $state<Where>("beside");
	/** The repo typed for each choice, kept when switching between them. */
	newRepo = $state("");
	besideRepo = $state("");
	readonly workspaceId: string;
	readonly modId: string;
	readonly projectId: string | null;

	constructor(workspaceId: string, modId: string, projectId: string | null = null) {
		this.workspaceId = workspaceId;
		this.modId = modId;
		this.projectId = projectId;
	}

	async load(): Promise<void> {
		try {
			const mod = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws: this.workspaceId, mod: this.modId }, query: this.projectId ? { project: this.projectId } : {} } }));
			this.mod = mod;
			this.form = new PublishModState(this.workspaceId, mod);
			this.besideRepo = mod.origin?.repo ?? "";
			this.where = "beside";
			this.error = null;
		} catch (err) {
			this.error = (err as Error).message || "This mod could not load.";
		}
	}

	get choices(): VersionChoice[] {
		const mod = this.mod;
		return mod ? versionChoices(mod.version, !!mod.origin) : [];
	}

	/** The bump the checks suggest, once they ran. */
	get suggested(): Bump | null {
		return this.form?.plan?.bump ?? null;
	}

	get checks(): PublishCheck[] {
		return sortChecks(this.form?.plan ?? null);
	}

	get files(): string[] {
		return Object.keys(this.mod?.files ?? {}).sort();
	}

	get folder(): string {
		return this.form?.folder ?? "";
	}

	/** `yard mod publish …` doing the same from a terminal. */
	get command(): string {
		const form = this.form;
		if (!form) return "";
		const parts = ["yard mod publish", this.modId];
		if (form.repo.trim()) parts.push("--repo", form.repo.trim());
		parts.push("--path", form.folder.trim() || '""');
		if (form.version.trim()) parts.push("--version", form.version.trim());
		return parts.join(" ");
	}

	/** A new repo (the mod at its root) or a folder `mods/<id>` next to other mods in a repo. */
	setWhere(where: Where): void {
		const form = this.form;
		if (!form) return;
		this.where = where;
		form.create = where === "new";
		form.folder = where === "new" ? "" : (this.mod?.origin?.path ?? `mods/${this.modId}`);
		form.setRepo(where === "new" ? this.newRepo : this.besideRepo);
	}

	setRepo(where: Where, value: string): void {
		if (where === "new") this.newRepo = value;
		else this.besideRepo = value;
		if (this.where === where) this.form?.setRepo(value);
	}

	setPrivate(value: boolean): void {
		if (this.form) this.form.private = value;
	}

	/** Another version: the checks run again for it (a version not newer than the published one stops it). */
	pickVersion(version: string): void {
		const form = this.form;
		if (!form) return;
		form.version = version;
		if (form.plan && form.valid) void form.check();
	}
}
