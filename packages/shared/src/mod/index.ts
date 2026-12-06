/**
 * Checking a mod's folder (`yard mod check`, every draft, every load): the manifest, each view, each steps file, and
 * that what the manifest names exists. Pure: the caller parses YAML (Bun on the server and the CLI).
 */
import { ModManifest, ModStepsFile, type ModFileChange, type ModFiles, type ModManifest as Manifest, type ModProblem, type ModStep } from "../contract/mod.ts";
import { checkView, type ViewDef } from "../view/index.ts";

export type ParseFile = (path: string, text: string) => unknown;

export interface CheckedMod {
	manifest: Manifest | null;
	problems: ModProblem[];
	views: { path: string; view: ViewDef }[];
	steps: Record<string, ModStep[]>;
	rules: string | null;
}

const zodProblems = (path: string, issues: { path: PropertyKey[]; message: string }[]): ModProblem[] => issues.slice(0, 10).map((i) => ({ path: [path, ...i.path.map(String)].join(path.endsWith(".json") ? "#" : ".").replace(/#$/, ""), message: i.message }));

/** Reads a JSON or YAML file of the mod; a file that does not parse is a problem, not a throw. */
function read(files: ModFiles, path: string, parse: ParseFile, problems: ModProblem[]): unknown {
	const text = files[path];
	if (text === undefined) {
		problems.push({ path, message: "the manifest names this file, but it is not in the mod" });
		return undefined;
	}
	try {
		return path.endsWith(".json") ? JSON.parse(text) : parse(path, text);
	} catch (err) {
		problems.push({ path, message: `does not parse: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}` });
		return undefined;
	}
}

export function checkModFiles(files: ModFiles, parse: ParseFile, expectId?: string): CheckedMod {
	const problems: ModProblem[] = [];
	const out: CheckedMod = { manifest: null, problems, views: [], steps: {}, rules: null };
	const raw = read(files, "mod.json", parse, problems);
	if (raw === undefined) return out;
	const parsed = ModManifest.safeParse(raw);
	if (!parsed.success) {
		problems.push(...zodProblems("mod.json", parsed.error.issues));
		return out;
	}
	const manifest = parsed.data;
	out.manifest = manifest;
	if (expectId && manifest.id !== expectId) problems.push({ path: "mod.json#id", message: `the folder is ${expectId}, the manifest says ${manifest.id}` });
	const own = (name: string, where: string) => {
		if (!name.startsWith(`${manifest.id}.`)) problems.push({ path: where, message: `${name} must start with ${manifest.id}.` });
	};
	for (const kind of Object.keys(manifest.entities)) own(kind, `mod.json#entities.${kind}`);
	for (const name of Object.keys(manifest.actions)) own(name, `mod.json#actions.${name}`);
	for (const name of Object.keys(manifest.systems)) own(name, `mod.json#systems.${name}`);

	for (const path of manifest.views) {
		const view = read(files, path, parse, problems);
		if (view === undefined) continue;
		const checked = checkView(view);
		if (checked.ok) out.views.push({ path, view: { ...checked.view, id: checked.view.id ?? path.replace(/^views\//, "").replace(/\.(ya?ml|json)$/, "") } });
		else problems.push({ path: `${path}${checked.path ? `#${checked.path}` : ""}`, message: checked.message });
	}

	const stepFiles = new Set([...Object.values(manifest.actions).map((a) => a.steps), ...Object.values(manifest.systems).map((s) => s.steps)]);
	for (const path of stepFiles) {
		const steps = read(files, path, parse, problems);
		if (steps === undefined) continue;
		const result = ModStepsFile.safeParse(Array.isArray(steps) ? { steps } : steps);
		if (!result.success) problems.push(...zodProblems(path, result.error.issues));
		else {
			out.steps[path] = result.data.steps;
			for (const step of result.data.steps) {
				if (step.type === "script" && files[step.run] === undefined) problems.push({ path, message: `script ${step.run} is not in the mod` });
				if (step.type === "call" && !step.action.startsWith(`${manifest.id}.`) && !step.action.startsWith("core.") && !manifest.needs.includes(step.action)) problems.push({ path, message: `calls ${step.action}, which the mod does not list under needs` });
			}
		}
	}

	for (const path of Object.values(manifest.components)) read(files, path, parse, problems);
	if (manifest.settings) read(files, manifest.settings, parse, problems);
	if (manifest.rules) {
		const text = files[manifest.rules];
		if (text === undefined) problems.push({ path: manifest.rules, message: "the manifest names this file, but it is not in the mod" });
		else out.rules = text;
	}
	return out;
}

/** Which files a change touches, before and after. */
export function modChanges(before: ModFiles, after: Record<string, string | null>): ModFileChange[] {
	const changes: ModFileChange[] = [];
	for (const [path, next] of Object.entries(after).sort(([a], [b]) => a.localeCompare(b))) {
		const prev = before[path] ?? null;
		if (prev === next) continue;
		changes.push({ path, before: prev, after: next });
	}
	return changes;
}

/** The files after a change. */
export function applyModChanges(before: ModFiles, after: Record<string, string | null>): ModFiles {
	const out: ModFiles = { ...before };
	for (const [path, next] of Object.entries(after)) {
		if (next === null) delete out[path];
		else out[path] = next;
	}
	return out;
}

/** The access a new manifest asks for that the old one did not. */
export function newModNeeds(before: Pick<Manifest, "needs"> | null, after: Pick<Manifest, "needs"> | null): string[] {
	const had = new Set(before?.needs ?? []);
	return (after?.needs ?? []).filter((n) => !had.has(n));
}

/**
 * Three-way merge of a By Yard update under a copy's own changes, file by file: a file only Yard changed takes
 * Yard's; only the copy changed keeps the copy's; both changed the same way is fine; both differently is a conflict
 * (the copy's stays, Yard's is shown beside it).
 */
export function mergeModUpdate(base: ModFiles, ours: ModFiles, theirs: ModFiles): { files: ModFiles; conflicts: { path: string; ours: string | null; theirs: string | null }[] } {
	const files: ModFiles = { ...ours };
	const conflicts: { path: string; ours: string | null; theirs: string | null }[] = [];
	for (const path of new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)])) {
		const b = base[path] ?? null;
		const o = ours[path] ?? null;
		const t = theirs[path] ?? null;
		if (t === b || t === o) continue;
		if (o === b) {
			if (t === null) delete files[path];
			else files[path] = t;
			continue;
		}
		conflicts.push({ path, ours: o, theirs: t });
	}
	return { files, conflicts };
}

/** The surfaces a mod shows in, for the Mods page filter. */
export function modSurfaces(checked: CheckedMod): string[] {
	const out = new Set<string>();
	for (const { view } of checked.views) for (const slot of view.slots) out.add(slot);
	if (checked.manifest && Object.values(checked.manifest.actions).some((a) => a.tool)) out.add("agent.tools");
	if (checked.rules) out.add("agent.rules");
	return [...out].sort();
}
