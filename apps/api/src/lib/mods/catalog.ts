/**
 * Mods, step 1 (docs/public/mods/; plan 03): where a mod's files come from, whether it is on where someone stands,
 * and the kinds it adds. By Yard mods ship in `mods/` at the repo root; local mods (made with AI, by hand, or a copy
 * of a By Yard one) keep their folder in `mod_source`, changed only through drafts (`drafts.ts`).
 *
 * On or off: the most specific install decides (me, then the project, the workspace, the org). With none, a By Yard
 * mod is on, and a local mod is on in its own home (the workspace, the person, or the whole org).
 *
 * Project mods (plan 16) are the folders under `.yard/mods/` in a project's repos, read through the workspace's
 * computer (`project-mods.ts`) and kept here a short while: seen and on in that project only, never edited here.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { RequestError } from "@yard/shared";
import { type ActiveMod, type ModFiles, type ModInstallDto, type ModLink, type ModSummary, modProvider } from "@yard/shared/contract";
import { agentNeeds, checkModFiles, rebaseModFiles, foldOf, grantedNeeds, guardedNeeds, isCoreFeatureMod, modSurfaces, parseNeeds, type CheckedMod, type FeatureKey, type FoldTarget } from "@yard/shared/mod";
import { MODULE_PREFIX, modFrames } from "@yard/shared/view";
import { and, eq, or, sql } from "drizzle-orm";
import type { Db } from "../../db/client.ts";
import { modDraft, modInstall, modKv, modSource } from "../../db/schema/index.ts";
import { CHECKLIST_FILES, CHECKLIST_ID } from "../checklist/core-mod.ts";
import { registerStoreKind } from "../entities/store.ts";
import { featuresOffAt } from "../feature-switch.ts";
import type { Broker } from "../../ws/broker.ts";

export type ModHome = "byyard" | "org" | "workspace" | "user" | "project";

export interface ModEntry {
	id: string;
	/** `github`: a local folder installed from a repo; it changes only by `update` (as a draft) or a copy's own drafts. */
	source: "byyard" | "local" | "github" | "project";
	home: ModHome;
	origin: { repo: string; path: string; ref: string; sha: string } | null;
	/** The workspace, user, org or project id of a local mod's home; null for By Yard. */
	homeId: string | null;
	files: ModFiles;
	rev: number;
	checked: CheckedMod;
	/** A copy of a By Yard mod. */
	copiedFrom: { id: string; version: string } | null;
	baseFiles: ModFiles | null;
}

/** Where someone stands when they ask which mods are on. */
export interface ModPlace {
	orgId: string;
	workspaceId: string;
	userId: string;
	projectId?: string | null;
}

export const parseModFile = (_path: string, text: string): unknown => Bun.YAML.parse(text);

/**
 * The folder a shipped mod keeps its Svelte pages in (`mods/<mod>/pages/`): Yard's own code, built into the web app as
 * the module `yard:<mod>`. It is not one of the mod's files here (the API runs no mod code, and a copy kept in the
 * database could not build it); a copy draws the module by name instead.
 */
const PAGES_DIR = "pages";
/**
 * The folders of a shipped mod that are Yard's own code, built in rather than read as the mod's files: its pages, the
 * code only they use (`lib/`) and its REST routes (`api/`).
 */
const BUILT_DIRS = new Set([PAGES_DIR, "lib", "api"]);

let modulesCache: string[] | null = null;

/** The modules this Yard ships: `yard:<mod>` for each `mods/<mod>/pages/`. */
export function shippedModules(): string[] {
	if (modulesCache) return modulesCache;
	const out: string[] = [];
	for (const name of modFolders()) {
		try {
			if (statSync(join(MODS_DIR, name, PAGES_DIR)).isDirectory()) out.push(`${MODULE_PREFIX}${name}`);
		} catch {
			// No pages: a mod of views and actions only.
		}
	}
	return (modulesCache = out);
}

/** The folders of `mods/` that are a mod (they have a `mod.json`); anything else there (`package.json`, `node_modules`) is not. */
function modFolders(): string[] {
	try {
		return readdirSync(MODS_DIR)
			// A core feature's id (spec D5) is never a mod folder, even one left behind: the core owns that id.
			.filter((name) => !name.startsWith(".") && name !== "node_modules" && !isCoreFeatureMod(name) && existsSync(join(MODS_DIR, name, "mod.json")))
			.sort();
	} catch {
		// No mods folder: no mods (said once by `byYardMods`).
		return [];
	}
}

/** A mod's folder checked as this Yard runs it, under the id it is kept as. */
export const checkMod = (files: ModFiles, id?: string, shipped = false): CheckedMod => checkModFiles(files, parseModFile, id, { modules: shippedModules(), shipped });

const MODS_DIR = process.env.YARD_MODS_DIR ?? join(import.meta.dir, "../../../../../mods");

function readFolder(dir: string, prefix = ""): ModFiles {
	const out: ModFiles = {};
	for (const name of readdirSync(dir).sort()) {
		if (name.startsWith(".") || (prefix === "" && BUILT_DIRS.has(name))) continue;
		const full = join(dir, name);
		if (statSync(full).isDirectory()) Object.assign(out, readFolder(full, `${prefix}${name}/`));
		else out[`${prefix}${name}`] = readFileSync(full, "utf8");
	}
	return out;
}

let byYardCache: Map<string, ModEntry> | null = null;

/** Yard's own mods, read once from `mods/`. A mod with problems still lists (with them), but is never on. */
export function byYardMods(): Map<string, ModEntry> {
	if (byYardCache) return byYardCache;
	const out = new Map<string, ModEntry>();
	const ids = modFolders();
	// Without them the Mods list is empty and no mod's views load: say so once, loudly (the core's pages still show).
	if (ids.length === 0) console.error(`[mods] no Yard mods at ${MODS_DIR}: copy the repo's mods/ folder there, or set YARD_MODS_DIR`);
	for (const id of ids) {
		// The folder's name is the mod's id: a copy of a folder under another name is a mod of its own.
		const files = rebaseModFiles(readFolder(join(MODS_DIR, id)), id);
		out.set(id, { id, source: "byyard", home: "byyard", homeId: null, origin: null, files, rev: 0, checked: checkMod(files, id, true), copiedFrom: null, baseFiles: null });
	}
	// The checklist is core (spec D5) and runs on the mod runtime: always on, never on the Mods page (`isCoreMod`).
	const checklist = rebaseModFiles(CHECKLIST_FILES, CHECKLIST_ID);
	out.set(CHECKLIST_ID, { id: CHECKLIST_ID, source: "byyard", home: "byyard", homeId: null, origin: null, files: checklist, rev: 0, checked: checkMod(checklist, CHECKLIST_ID, true), copiedFrom: null, baseFiles: null });
	byYardCache = out;
	for (const entry of out.values()) ensureKinds(entry);
	return out;
}

/**
 * Whether an entry is part of Yard rather than a mod (spec D5): the checklist, which still runs on the mod runtime.
 * It is always on, and the Mods page, the catalog and `yard mod` leave it out. A local copy under its id is not core.
 */
export const isCoreMod = (entry: Pick<ModEntry, "id" | "source">): boolean => entry.source === "byyard" && isCoreFeatureMod(entry.id);

type SourceRow = typeof modSource.$inferSelect;

export function localEntry(row: SourceRow): ModEntry {
	const byYard = row.copiedFrom ? byYardMods().get(row.copiedFrom) : undefined;
	const files = rebaseModFiles(row.files, row.modId);
	return {
		id: row.modId,
		source: row.origin ? "github" : "local",
		home: row.home,
		homeId: row.homeId,
		origin: row.origin ?? null,
		files,
		rev: row.rev,
		checked: checkMod(files, row.modId),
		copiedFrom: row.copiedFrom ? { id: row.copiedFrom, version: row.baseVersion ?? byYard?.checked.manifest?.version ?? "0.0.0" } : null,
		baseFiles: row.baseFiles ?? null,
	};
}

/** Whether a local mod's home is visible from a place: the org's always, a workspace's there, a person's to them. */
const homeVisible = (row: Pick<SourceRow, "home" | "homeId">, place: Pick<ModPlace, "workspaceId" | "userId">): boolean =>
	row.home === "org" || (row.home === "workspace" && row.homeId === place.workspaceId) || (row.home === "user" && row.homeId === place.userId);

const projectMods = new Map<string, ModEntry[]>();

/** A project's `.yard/mods`, as last read from its repos (`project-mods.ts`). */
export function setProjectMods(projectId: string, entries: ModEntry[]): void {
	projectMods.set(projectId, entries);
	for (const entry of entries) if (entry.checked.manifest) ensureKinds(entry);
}

export const projectModsOf = (projectId: string | null | undefined): ModEntry[] => (projectId ? (projectMods.get(projectId) ?? []) : []);

/**
 * Every mod someone can see from a place: By Yard ones, unless a local copy with the same id replaces them there, and
 * in a project its `.yard/mods` (a project mod never replaces one with the same id).
 */
export async function visibleMods(db: Db, place: ModPlace): Promise<ModEntry[]> {
	const rows = await db.select().from(modSource).where(eq(modSource.orgId, place.orgId));
	const local = rows.filter((row) => homeVisible(row, place)).map(localEntry);
	const out = new Map<string, ModEntry>();
	for (const [id, entry] of byYardMods()) out.set(id, entry);
	for (const entry of local) {
		out.set(entry.id, entry);
		ensureKinds(entry);
	}
	for (const entry of projectModsOf(place.projectId)) if (!out.has(entry.id)) out.set(entry.id, entry);
	return [...out.values()].sort((a, b) => (a.checked.manifest?.name ?? a.id).localeCompare(b.checked.manifest?.name ?? b.id));
}

/** One mod as seen from a place, or a 404. */
export async function findMod(db: Db, place: ModPlace, modId: string): Promise<ModEntry> {
	const [row] = await db
		.select()
		.from(modSource)
		.where(and(eq(modSource.orgId, place.orgId), eq(modSource.modId, modId)));
	if (row && homeVisible(row, place)) {
		const entry = localEntry(row);
		ensureKinds(entry);
		return entry;
	}
	const byYard = byYardMods().get(modId) ?? projectModsOf(place.projectId).find((m) => m.id === modId) ?? foldedStub(modId);
	if (!byYard) throw new RequestError(404, "mod_not_found", `No mod "${modId}"`);
	return byYard;
}

/**
 * A folded mod whose folder is gone (plan O59): its id keeps resolving, as a By Yard mod with nothing in it but where
 * it went, so old links and installs still find it.
 */
function foldedStub(modId: string): ModEntry | null {
	const fold = foldOf(modId);
	if (!fold) return null;
	const manifest = { id: modId, name: modId.charAt(0).toUpperCase() + modId.slice(1).replace(/-/g, " "), version: "1.0.0", by: "yard", description: `Folded into ${fold.into}.`, foldedInto: fold.into };
	const files: ModFiles = { "mod.json": JSON.stringify(manifest) };
	return { id: modId, source: "byyard", home: "byyard", homeId: null, origin: null, files, rev: 0, checked: checkMod(files, modId, true), copiedFrom: null, baseFiles: null };
}

/**
 * The core app a mod was folded into (plan O59): its manifest's `foldedInto`, or an org install row marked by
 * `POST /orgs/{org}/mods/fold`. Null while it is still a mod. A folded mod is never on, but the feature it is stays on.
 */
export function foldedInto(entry: ModEntry, installs: InstallRow[]): FoldTarget | null {
	const declared = entry.checked.manifest?.foldedInto;
	if (declared) return declared;
	const row = installs.find((i) => i.modId === entry.id && i.foldedInto);
	return (row?.foldedInto as FoldTarget | null | undefined) ?? null;
}

type InstallRow = typeof modInstall.$inferSelect;

export async function installsOf(db: Db, orgId: string, modId?: string): Promise<InstallRow[]> {
	return db
		.select()
		.from(modInstall)
		.where(modId ? and(eq(modInstall.orgId, orgId), eq(modInstall.modId, modId)) : eq(modInstall.orgId, orgId));
}

/** The installs that bear on a place, most specific first. */
function relevant(installs: InstallRow[], modId: string, place: ModPlace): InstallRow[] {
	const order: [InstallRow["scope"], string | null | undefined][] = [
		["user", place.userId],
		["project", place.projectId],
		["workspace", place.workspaceId],
		["org", place.orgId],
	];
	const out: InstallRow[] = [];
	for (const [scope, scopeId] of order) {
		if (!scopeId) continue;
		const hit = installs.find((i) => i.modId === modId && i.scope === scope && i.scopeId === scopeId);
		if (hit) out.push(hit);
	}
	return out;
}

/** Whether a mod is on at a place. A mod with problems is never on. */
export function isOn(entry: ModEntry, installs: InstallRow[], place: ModPlace): boolean {
	if (!entry.checked.manifest || entry.checked.problems.length > 0) return false;
	if (isCoreMod(entry)) return true;
	if (foldedInto(entry, installs)) return false;
	const decided = relevant(installs, entry.id, place)[0];
	if (decided) return decided.enabled;
	if (entry.source === "byyard") return true;
	return entry.home === "org" || (entry.home === "workspace" && entry.homeId === place.workspaceId) || (entry.home === "user" && entry.homeId === place.userId) || (entry.home === "project" && entry.homeId === place.projectId);
}

/**
 * A new workspace's starting set: a workspace install, off, for each By Yard mod not in `startOn` (the env's
 * `NEW_WORKSPACE_MODS`; `all` leaves every mod on). A mod the org already turned on or off for itself is left to that.
 * Workspaces made before keep every mod as it was.
 */
export async function seedWorkspaceMods(db: Db, orgId: string, workspaceId: string, by: string, startOn: readonly string[]): Promise<void> {
	if (startOn.includes("all")) return;
	const decided = new Set((await installsOf(db, orgId)).filter((i) => i.scope === "org").map((i) => i.modId));
	const values = [...byYardMods().values()]
		// A folded mod (plan O59) is never on: nothing to decide.
		.filter((entry) => !startOn.includes(entry.id) && !decided.has(entry.id) && !entry.checked.manifest?.foldedInto && !isCoreMod(entry))
		.map((entry) => ({ orgId, modId: entry.id, scope: "workspace" as const, scopeId: workspaceId, source: "byyard" as const, version: entry.checked.manifest?.version ?? "0.0.0", enabled: false, installedBy: by }));
	if (values.length) await db.insert(modInstall).values(values).onConflictDoNothing();
}

/**
 * The item an old project (a container) became, as a value for an insert (plan D, DM42): `mod_install` and `mod_kv`
 * rows of scope `project` carry it beside `scope_id`. Null for every other scope, and while the container has no item.
 */
export const modItemId = (scope: string, scopeId: string) => (scope === "project" ? sql<string | null>`(select "id" from "item" where "container_id" = ${scopeId})` : null);

const installDto = (row: InstallRow): ModInstallDto => ({ scope: row.scope, scopeId: row.scopeId, enabled: row.enabled, version: row.version, settings: row.settings ?? null });

/** The ids a mod lists under `needs` as `mod: <id>`. */
export const neededIds = (entry: ModEntry): string[] => [...new Set(parseNeeds(entry.checked.manifest?.needs ?? []).flatMap((n) => (n.type === "mod" ? [n.id] : [])))];

const linkOf = (entry: ModEntry, installs: InstallRow[], place: ModPlace): ModLink => ({ id: entry.id, name: entry.checked.manifest?.name ?? entry.id, on: isOn(entry, installs, place) });

/** Mods it needs, as links: one nobody installed here is `missing`. */
export function needsLinks(entry: ModEntry, visible: ModEntry[], installs: InstallRow[], place: ModPlace): ModLink[] {
	return neededIds(entry).map((id) => {
		const other = visible.find((e) => e.id === id);
		return other ? linkOf(other, installs, place) : { id, name: id, on: false, missing: true };
	});
}

/** Mods here that list it under `needs`. */
export function neededByLinks(entry: ModEntry, visible: ModEntry[], installs: InstallRow[], place: ModPlace): ModLink[] {
	return visible.filter((other) => other.id !== entry.id && neededIds(other).includes(entry.id)).map((other) => linkOf(other, installs, place));
}

export async function summarize(db: Db, place: ModPlace, entries: ModEntry[], installs?: InstallRow[], visible?: ModEntry[]): Promise<ModSummary[]> {
	const all = installs ?? (await installsOf(db, place.orgId));
	const seen = visible ?? (await visibleMods(db, place));
	const drafts = await db
		.select({ modId: modDraft.modId, status: modDraft.status })
		.from(modDraft)
		.where(and(eq(modDraft.orgId, place.orgId), or(eq(modDraft.status, "open"), eq(modDraft.status, "refining"))));
	const copies = await db.select({ modId: modSource.modId, copiedFrom: modSource.copiedFrom, home: modSource.home, homeId: modSource.homeId }).from(modSource).where(eq(modSource.orgId, place.orgId));
	return entries.map((entry) => {
		const manifest = entry.checked.manifest;
		return {
			id: entry.id,
			name: manifest?.name ?? entry.id,
			description: manifest?.description ?? "",
			by: manifest?.by ?? "you",
			icon: manifest?.icon ?? null,
			version: manifest?.version ?? "0.0.0",
			source: entry.source,
			home: entry.home,
			projectId: entry.home === "project" ? entry.homeId : null,
			origin: entry.origin,
			on: isOn(entry, all, place),
			feature: featureOfEntry(entry),
			foldedInto: foldedInto(entry, all),
			installs: relevant(all, entry.id, place).map(installDto),
			surfaces: modSurfaces(entry.checked),
			copiedTo: entry.source === "byyard" ? (copies.find((c) => c.copiedFrom === entry.id && homeVisible(c, place))?.modId ?? null) : null,
			copiedFrom: entry.copiedFrom,
			openDrafts: drafts.filter((d) => d.modId === entry.id).length,
			problems: entry.checked.problems,
			needsMods: needsLinks(entry, seen, all, place),
			neededBy: neededByLinks(entry, seen, all, place),
		};
	});
}

/** The mods that are on at a place, as a page or an agent loads them. */
export async function activeMods(db: Db, place: ModPlace): Promise<ModEntry[]> {
	const [entries, installs] = await Promise.all([visibleMods(db, place), installsOf(db, place.orgId)]);
	const on = entries.filter((entry) => isOn(entry, installs, place));
	return Promise.all(on.map((entry) => withGrant(db, place.orgId, entry)));
}

/**
 * Consent: the org's grants are kept in `mod_kv` under this id (scope org, one key per mod), where no mod can write
 * (a mod's steps write under their own id only).
 */
export const GRANTS_MOD_ID = "_grants";
const grantPlace = (orgId: string): KvPlace => ({ orgId, modId: GRANTS_MOD_ID, scope: "org", userId: "" });

/** The guarded needs an org admin allowed a mod (`isGuardedNeed`); none until one did. */
export async function allowedNeeds(db: Db, orgId: string, modId: string): Promise<string[]> {
	const value = (await getKv(db, grantPlace(orgId), modId))?.value as { needs?: unknown } | undefined;
	return Array.isArray(value?.needs) ? value.needs.filter((n): n is string => typeof n === "string") : [];
}

/** An org admin allows (or, with an empty list, takes back) a mod's guarded needs. */
export async function setAllowedNeeds(db: Db, orgId: string, modId: string, needs: string[], by: string): Promise<void> {
	await setKv(db, grantPlace(orgId), modId, needs.length ? { needs: [...new Set(needs)], by, at: new Date().toISOString() } : null);
}

/**
 * A mod as it runs: Yard's own get all their needs; any other gets its guarded ones (reading Yard's kinds, adding an
 * agent, core actions on tasks and projects) only once an org admin allowed them. What it asked for is unchanged on
 * `findMod`/`visibleMods`, where setup shows it.
 */
export async function withGrant(db: Db, orgId: string, entry: ModEntry): Promise<ModEntry> {
	const manifest = entry.checked.manifest;
	if (entry.source === "byyard" || !manifest || !guardedNeeds(manifest.needs).length) return entry;
	const needs = grantedNeeds(manifest.needs, await allowedNeeds(db, orgId, entry.id));
	if (needs.length === manifest.needs.length) return entry;
	return { ...entry, checked: { ...entry.checked, manifest: { ...manifest, needs } } };
}

/** Deprecated (spec D5): the manifest's `feature`, when it checks clean. No mod turns a feature on or off any more. */
const featureOfEntry = (entry: ModEntry): string | null => (entry.checked.problems.length ? null : (entry.checked.manifest?.feature ?? null));

/**
 * Yard's features switched off at a place (spec D5): Settings › Features, the project's switch over the org's
 * (`lib/feature-switch.ts`). No mod decides it any more. `place.workspaceId` is the project.
 */
export const featuresOff = (db: Db, place: Pick<ModPlace, "orgId" | "workspaceId"> & Partial<ModPlace>): Promise<FeatureKey[]> => featuresOffAt(db, { orgId: place.orgId, workspaceId: place.workspaceId || null, userId: place.userId || null });

const humanize = (kind: string): string => {
	const name = kind.split(".").pop() ?? kind;
	return name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, " ");
};

export function activeDto(entry: ModEntry): ActiveMod {
	const manifest = entry.checked.manifest!;
	return {
		id: entry.id,
		name: manifest.name,
		version: manifest.version,
		feature: featureOfEntry(entry),
		needs: manifest.needs,
		kinds: Object.entries(manifest.entities).map(([kind, components]) => ({ kind, label: humanize(kind), components })),
		actions: Object.entries(manifest.actions).map(([name, action]) => ({ name, label: action.label ?? name, description: action.description ?? "", for: action.for ?? null, write: action.write, tool: action.tool, params: action.params })),
		views: entry.checked.views.map(({ path, view }) => ({ path, view })),
		ui: entry.checked.ui.map(({ name, component }) => ({ name, component })),
		elements: Object.keys(entry.files).filter((path) => path.startsWith("elements/") && path.endsWith(".js")),
		frames: modFrames(entry.files, entry.checked.views),
		icon: manifest.icon ?? null,
		foldedInto: manifest.foldedInto ?? null,
		nav: manifest.nav,
		agents: modAgents(entry).map(({ provider, name, def }) => ({ provider, name, label: def.label, models: def.models ?? null })),
	};
}

/** The agents a mod adds that it may (`agent: <name>`, granted): `entry` as `withGrant` gives it. */
export function modAgents(entry: ModEntry): { provider: `mod:${string}.${string}`; name: string; def: NonNullable<ModEntry["checked"]["manifest"]>["agents"][string] }[] {
	const manifest = entry.checked.manifest;
	if (!manifest) return [];
	return agentNeeds(manifest.needs).flatMap((name) => {
		const def = manifest.agents[name];
		return def ? [{ provider: modProvider(entry.id, name), name, def }] : [];
	});
}

const registeredKinds = new Map<string, string>();

/**
 * A mod's kinds are registered once it is known, on or off: its data stays, and comes back when it is turned on.
 * What is off only stops showing (views, actions, tools, rules).
 */
export function ensureKinds(entry: ModEntry): void {
	for (const kind of Object.keys(entry.checked.manifest?.entities ?? {})) {
		if (registeredKinds.has(kind) || !kind.startsWith(`${entry.id}.`)) continue;
		try {
			registerStoreKind(kind, entry.id, { label: humanize(kind), icon: entry.checked.manifest?.icon });
			registeredKinds.set(kind, entry.id);
		} catch {
			// A kind that does not fit the pattern was already a problem of the mod.
		}
	}
}

// Every run of a mod's action is an entity of its own, shown on the mod's Runs tab.
registerStoreKind("mod.run", "core", { label: "Mod run", icon: "play", contextual: false });
// A folder of Everything: a name and the things it links (`Members`), which stay where they are.
registerStoreKind("folder", "core", { label: "Folder", icon: "folder", contextual: false });
// A tag of Everything: a name and the things it marks (`Members`), of any kind, docs and files too.
registerStoreKind("tag", "core", { label: "Tag", icon: "tag", contextual: false });
// A chart of its own (`Chart`, its rows inline or from a `Query`): embedded live or as a dated snapshot (`UsedIn`).
registerStoreKind("chart", "core", { label: "Chart", icon: "activity" });

// ---------------------------------------------------------------- key–value cache

const KV_MAX = 64 * 1024;

export interface KvPlace {
	orgId: string;
	modId: string;
	scope: "member" | "project" | "org";
	userId: string;
	projectId?: string | null;
}

/**
 * Tells the views reading a kept value that it changed (`mod.kv.changed`; the value is not sent, they read it again
 * with their own rights): a member's value goes to that member's channel only, a project's to its workspace, the
 * org's to the org.
 */
export function kvChanged(broker: Pick<Broker, "publish">, place: KvPlace & { workspaceId: string }, key: string): void {
	const channel = place.scope === "member" ? `user:${place.userId}` : place.scope === "project" ? `ws:${place.workspaceId}` : `org:${place.orgId}`;
	broker.publish(channel, "mod.kv.changed", { modId: place.modId, key, scope: place.scope, projectId: place.scope === "project" ? (place.projectId ?? null) : null });
}

function kvScopeId(place: KvPlace): string {
	if (place.scope === "member") return place.userId;
	if (place.scope === "org") return place.orgId;
	if (!place.projectId) throw new RequestError(400, "project_required", "A project value needs the project");
	return place.projectId;
}

const kvWhere = (place: KvPlace, key: string) => and(eq(modKv.orgId, place.orgId), eq(modKv.modId, place.modId), eq(modKv.scope, place.scope), eq(modKv.scopeId, kvScopeId(place)), eq(modKv.key, key));

export async function getKv(db: Db, place: KvPlace, key: string): Promise<{ value: unknown; updatedAt: Date } | null> {
	const [row] = await db.select().from(modKv).where(kvWhere(place, key));
	if (!row) return null;
	if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
		await db.delete(modKv).where(kvWhere(place, key));
		return null;
	}
	return { value: row.value, updatedAt: row.updatedAt };
}

export async function setKv(db: Db, place: KvPlace, key: string, value: unknown, ttlSeconds?: number): Promise<void> {
	if (key.length === 0 || key.length > 200) throw new RequestError(400, "invalid_key", "A key is 1 to 200 characters");
	if (value === undefined || value === null) {
		await db.delete(modKv).where(kvWhere(place, key));
		return;
	}
	const size = new TextEncoder().encode(JSON.stringify(value)).length;
	if (size > KV_MAX) throw new RequestError(413, "kv_too_large", `A value is at most 64 KB (this is ${Math.ceil(size / 1024)} KB)`);
	const expiresAt = ttlSeconds ? new Date(Date.now() + ttlSeconds * 1000) : null;
	await db
		.insert(modKv)
		.values({ orgId: place.orgId, modId: place.modId, scope: place.scope, scopeId: kvScopeId(place), itemId: modItemId(place.scope, kvScopeId(place)), key, value, expiresAt })
		.onConflictDoUpdate({ target: [modKv.orgId, modKv.modId, modKv.scope, modKv.scopeId, modKv.key], set: { value, expiresAt, updatedAt: new Date() } });
}

/**
 * What a mod keeps that the caller can see (the mod page's Data and cache tab): their own values, the org's, and the
 * project's when one is given. Expired values are left out. Keys and sizes only; values are read one by one.
 */
export async function listKv(db: Db, place: Omit<KvPlace, "scope">): Promise<{ scope: KvPlace["scope"]; key: string; bytes: number; updatedAt: Date; expiresAt: Date | null }[]> {
	const scopes = [and(eq(modKv.scope, "member"), eq(modKv.scopeId, place.userId)), and(eq(modKv.scope, "org"), eq(modKv.scopeId, place.orgId))];
	if (place.projectId) scopes.push(and(eq(modKv.scope, "project"), eq(modKv.scopeId, place.projectId)));
	const rows = await db
		.select()
		.from(modKv)
		.where(and(eq(modKv.orgId, place.orgId), eq(modKv.modId, place.modId), or(...scopes)))
		.limit(500);
	const now = Date.now();
	return rows
		.filter((r) => !r.expiresAt || r.expiresAt.getTime() > now)
		.map((r) => ({ scope: r.scope, key: r.key, bytes: new TextEncoder().encode(JSON.stringify(r.value)).length, updatedAt: r.updatedAt, expiresAt: r.expiresAt }))
		.sort((a, b) => a.scope.localeCompare(b.scope) || a.key.localeCompare(b.key));
}

/** Clear cache: every value a mod keeps in one scope (the caller's own, the project's or the org's). */
export async function clearKv(db: Db, place: KvPlace): Promise<void> {
	await db.delete(modKv).where(and(eq(modKv.orgId, place.orgId), eq(modKv.modId, place.modId), eq(modKv.scope, place.scope), eq(modKv.scopeId, kvScopeId(place))));
}
