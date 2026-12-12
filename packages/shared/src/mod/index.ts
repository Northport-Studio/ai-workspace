/**
 * Checking a mod's folder (`yard mod check`, every draft, every load): the manifest, each view, each steps file, and
 * that what the manifest names exists. Pure: the caller parses YAML (Bun on the server and the CLI).
 */
import { ModManifest, ModSetupFile, ModStepsFile, oauthSecretName, type ModFileChange, type ModFiles, type ModManifest as Manifest, type ModProblem, type ModSetupStep, type ModStep } from "../contract/mod.ts";
import { checkView, componentRefs, MODULE_PREFIX, moduleRefs, normalizeComponent, ViewError, type ComponentDef, type ViewDef, type ViewNode } from "../view/index.ts";

import { agentNeeds, guardedNeeds, hostAllowed, hostOf, mayRead, networkHosts, parseNeeds, secretNeeds, setupNetworkNeeds, needsAction } from "./needs.ts";

export * from "./diagnose.ts";
export * from "./features.ts";
export * from "./lock.ts";
export * from "./needs.ts";
export * from "./rebase.ts";
export * from "./setup.ts";
export * from "./studio-builds.ts";

export type ParseFile = (path: string, text: string) => unknown;

export interface CheckedMod {
	manifest: Manifest | null;
	problems: ModProblem[];
	views: { path: string; view: ViewDef }[];
	/** View components by name (`ui` in mod.json), checked. */
	ui: { name: string; component: ComponentDef }[];
	steps: Record<string, ModStep[]>;
	rules: string | null;
	setup: ModSetupStep[];
}

/**
 * Every secret a mod's steps may read, with whose it is: those under `needs`, and the token of each OAuth provider
 * (`OAUTH_<PROVIDER>`, the person's own or the org's), which the setup page's Connect stores.
 */
export function modSecrets(manifest: Pick<Manifest, "needs" | "oauth">): { name: string; scope: "org" | "person" | "member-optional"; oauth: string | null }[] {
	const out: { name: string; scope: "org" | "person" | "member-optional"; oauth: string | null }[] = secretNeeds(manifest.needs).map((n) => ({ name: n.name, scope: n.scope, oauth: null }));
	for (const [provider, def] of Object.entries(manifest.oauth ?? {})) if (!out.some((s) => s.name === oauthSecretName(provider))) out.push({ name: oauthSecretName(provider), scope: def.scope, oauth: provider });
	return out;
}

/** The secret names a step reads (`{{ secrets.NAME }}`). */
export const stepSecrets = (step: ModStep): string[] => [...new Set([...JSON.stringify(step).matchAll(/secrets\.([A-Z][A-Z0-9_]{0,63})/g)].map((m) => m[1]!))];

/** The steps an action with `asks: false` may run: they keep to the store and the mod's own kv. */
const STORE_STEPS = new Set<ModStep["type"]>(["query", "create", "set", "kv", "fail", "return"]);

/** Zod's issues as problems at their place: `mod.json#entities.jira.epic.icon`, an unknown key named in the path. */
interface ZodIssueLike {
	path: PropertyKey[];
	message: string;
	code?: string;
	keys?: string[];
	errors?: ZodIssueLike[][];
}

/**
 * A union's issues as those of the one branch the value has the shape of (an `entities` kind written as an object is
 * checked as the object form), so each problem keeps its own path. Left as one problem when no branch fits.
 */
const unionBranch = (issue: ZodIssueLike): ZodIssueLike[] | null => {
	const fitting = (issue.errors ?? []).filter((branch) => !branch.some((i) => i.code === "invalid_type" && i.path.length === 0));
	return fitting.length === 1 ? (fitting[0] ?? []).map((i) => ({ ...i, path: [...issue.path, ...i.path] })) : null;
};

const flatIssues = (issues: ZodIssueLike[]): ZodIssueLike[] =>
	issues.flatMap((i) => {
		const branch = i.code === "invalid_union" ? unionBranch(i) : null;
		return branch ? flatIssues(branch) : [i];
	});

const zodProblems = (path: string, issues: ZodIssueLike[]): ModProblem[] =>
	flatIssues(issues)
		.slice(0, 10)
		.flatMap((i) => {
			const at = (keys: PropertyKey[]) => (keys.length ? `${path}${path.endsWith(".json") ? "#" : "."}${keys.map(String).join(".")}` : path);
			if (i.code === "unrecognized_keys" && i.keys?.length) return i.keys.map((key) => ({ path: at([...i.path, key]), message: `unknown key ${key}` }));
			return [{ path: at(i.path), message: i.message }];
		});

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

export interface CheckOptions {
	/**
	 * The modules this Yard ships (`yard:<mod>` for each `mods/<mod>/pages/`), when the caller knows them: a view's
	 * `module` must be one. Left out, modules are not checked here (the page says "no such module" when it draws one).
	 */
	modules?: readonly string[];
	/**
	 * Whether the files ship with this Yard (its `mods/` folder), when the caller knows: only those are allowed what
	 * they list without an org admin's consent. Left out, a manifest's `by: "yard"` says so (a checker with no source).
	 * An imported copy is never shipped, whatever its manifest says.
	 */
	shipped?: boolean;
}

export function checkModFiles(files: ModFiles, parse: ParseFile, expectId?: string, options: CheckOptions = {}): CheckedMod {
	const problems: ModProblem[] = [];
	const out: CheckedMod = { manifest: null, problems, views: [], ui: [], steps: {}, rules: null, setup: [] };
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
	parseNeeds(manifest.needs).forEach((need, i) => {
		if (need.type === "unknown") problems.push({ path: `mod.json#needs.${i}`, message: need.message });
	});
	const secrets = new Set(modSecrets(manifest).map((s) => s.name));
	const hosts = networkHosts(manifest.needs);
	const providers = new Set(parseNeeds(manifest.needs).flatMap((n) => (n.type === "oauth" ? [n.provider] : [])));
	for (const [provider, def] of Object.entries(manifest.oauth ?? {})) {
		const where = `mod.json#oauth.${provider}`;
		if (!providers.has(provider)) problems.push({ path: where, message: `the mod does not list oauth: ${provider} under needs` });
		if (!hostAllowed(def.token, hosts)) problems.push({ path: `${where}.token`, message: `gets tokens from ${hostOf(def.token)}, which the mod does not list under needs (network: …)` });
		for (const field of ["clientId", "clientSecret"] as const) {
			const text = def[field];
			if (!text) continue;
			for (const m of text.matchAll(/secrets\.([A-Z][A-Z0-9_]{0,63})/g)) if (!secretNeeds(manifest.needs).some((s) => s.name === m[1])) problems.push({ path: `${where}.${field}`, message: `reads secrets.${m[1]}, which the mod does not list under needs (secret: ${m[1]})` });
		}
		if (def.clientSecret && !/\{\{\s*secrets\./.test(def.clientSecret)) problems.push({ path: `${where}.clientSecret`, message: "a client secret is a mod secret: {{ secrets.NAME }}, never written in the mod" });
	}
	for (const provider of providers) if (!manifest.oauth?.[provider]) problems.push({ path: "mod.json#needs", message: `oauth: ${provider} needs a provider under oauth.${provider} (authorize, token, scopes, clientId)` });
	// Its agents: each asked for (`agent: <name>`), run from a file of its own, its key a secret it lists, its models a read action.
	const asked = new Set(agentNeeds(manifest.needs));
	for (const [name, agent] of Object.entries(manifest.agents)) {
		const where = `mod.json#agents.${name}`;
		if (!asked.has(name)) problems.push({ path: where, message: `list "agent: ${name}" under needs` });
		if (!agent.command.some((arg) => files[arg] !== undefined)) problems.push({ path: `${where}.command`, message: "runs one of the mod's files: name it in the command (bun agent/main.ts)" });
		if (agent.keyEnv && !secrets.has(agent.keyEnv)) problems.push({ path: `${where}.keyEnv`, message: `its key is the secret ${agent.keyEnv}: list "secret: ${agent.keyEnv}" under needs` });
		if (agent.models) {
			const action = manifest.actions[agent.models];
			if (!action) problems.push({ path: `${where}.models`, message: `${agent.models} is not one of the mod's actions` });
			else if (action.write) problems.push({ path: `${where}.models`, message: `${agent.models} lists models, so it reads (write: false)` });
		}
	}
	for (const name of asked) if (!manifest.agents[name]) problems.push({ path: "mod.json#needs", message: `agent: ${name} needs an agent under agents.${name} (label, command)` });
	for (const [name, system] of Object.entries(manifest.systems)) {
		if (system.on.includes("webhook") && !system.webhook) system.webhook = { verify: "hmac-sha256" };
		if (system.webhook && !system.on.includes("webhook")) problems.push({ path: `mod.json#systems.${name}.webhook`, message: "a system with a webhook needs `on: [webhook]`" });
	}
	manifest.nav.forEach((row, i) => {
		// A row's count reads the mod's own data, or a kind it lists under `read:`.
		if (row.badge?.kind && !manifest.entities[`${manifest.id}.${row.badge.kind}`]) problems.push({ path: `mod.json#nav.${i}.badge.kind`, message: `${manifest.id}.${row.badge.kind} is not one of the mod's kinds (entities)` });
		const kind = row.badge?.query?.kind;
		if (row.badge?.query && !kind) problems.push({ path: `mod.json#nav.${i}.badge.query`, message: "a badge's query names its kind" });
		if (kind && !mayRead(manifest.id, manifest.needs, kind)) problems.push({ path: `mod.json#nav.${i}.badge.query.kind`, message: `the mod does not read ${kind}: list "read: ${kind}" under needs` });
	});
	for (const [name, path] of Object.entries(manifest.ui)) {
		const raw = read(files, path, parse, problems);
		if (raw === undefined) continue;
		try {
			out.ui.push({ name, component: normalizeComponent(raw) });
		} catch (err) {
			if (!(err instanceof ViewError)) throw err;
			problems.push({ path: `${path}#${err.path}`, message: err.message });
		}
	}
	/** A component of its own that is not under `ui` is a mistake now; another mod's is looked up when drawn. */
	const ownComponents = (nodes: ViewNode[], path: string) => {
		for (const ref of componentRefs(nodes)) if (!ref.includes("/") && !manifest.ui[ref]) problems.push({ path, message: `uses component ${ref}, which mod.json does not list under ui` });
	};
	/** A `module` names one this Yard ships (`options.modules`); anything else would draw "no such module". */
	const knownModules = (nodes: ViewNode[], path: string) => {
		const { modules } = options;
		for (const src of moduleRefs(nodes)) {
			if (!src.startsWith(MODULE_PREFIX)) problems.push({ path, message: `uses ${src}: a module is one of Yard's (${MODULE_PREFIX}<mod>); a mod's own code runs in a frame` });
			else if (modules && !modules.includes(src)) problems.push({ path, message: `uses ${src}, which is not one of Yard's modules (${modules.join(", ") || "none here"}); a mod's own code runs in a frame` });
		}
	};
	for (const { name, component } of out.ui) {
		ownComponents(component.body, manifest.ui[name]!);
		knownModules(component.body, manifest.ui[name]!);
	}
	for (const path of manifest.views) {
		const view = read(files, path, parse, problems);
		if (view === undefined) continue;
		const checked = checkView(view);
		if (checked.ok) {
			out.views.push({ path, view: { ...checked.view, id: checked.view.id ?? path.replace(/^views\//, "").replace(/\.(ya?ml|json)$/, "") } });
			ownComponents(checked.view.body, path);
			knownModules(checked.view.body, path);
		} else problems.push({ path: `${path}${checked.path ? `#${checked.path}` : ""}`, message: checked.message });
	}
	// A row's hover box is one of the mod's views, in the `nav.hover` slot.
	manifest.nav.forEach((row, i) => {
		if (!row.hover) return;
		const view = out.views.find((v) => v.path === row.hover);
		if (!view) problems.push({ path: `mod.json#nav.${i}.hover`, message: `${row.hover} is not one of the mod's views: list it under views` });
		else if (!view.view.slots.includes("nav.hover")) problems.push({ path: row.hover, message: `a nav row's hover box goes in the nav.hover slot (slot: nav.hover)` });
	});
	// A mod's page (its `page` view in `pane.tab`) is what its addresses draw: an empty body would draw an empty page.
	for (const { path, view } of out.views) {
		if (view.id === "page" && view.slots.includes("pane.tab") && view.body.length === 0)
			problems.push({ path, message: `the page draws nothing: put a module in its body (module: { src: "${MODULE_PREFIX}<mod>" }) or elements of your own` });
	}

	const stepFiles = new Set([...Object.values(manifest.actions).map((a) => a.steps), ...Object.values(manifest.systems).map((s) => s.steps)]);
	/** The step files of actions that write without asking: they may only keep to the store. */
	const unasked = new Set(Object.values(manifest.actions).filter((a) => !a.asks).map((a) => a.steps));
	for (const [name, action] of Object.entries(manifest.actions)) {
		if (!action.asks && !action.write) problems.push({ path: `mod.json#actions.${name}.asks`, message: "asks: false is for an action that writes; one that reads never asks" });
	}
	for (const path of stepFiles) {
		const steps = read(files, path, parse, problems);
		if (steps === undefined) continue;
		const result = ModStepsFile.safeParse(Array.isArray(steps) ? { steps } : steps);
		if (!result.success) problems.push(...zodProblems(path, result.error.issues));
		else {
			out.steps[path] = result.data.steps;
			for (const step of result.data.steps) {
				if (step.type === "script" && files[step.run] === undefined) problems.push({ path, message: `script ${step.run} is not in the mod` });
				if (unasked.has(path) && !STORE_STEPS.has(step.type)) problems.push({ path, message: `a ${step.type} step cannot run in an action with asks: false; it may only query, create, set, kv, fail and return` });
				if (step.type === "call" && !step.action.startsWith(`${manifest.id}.`) && !step.action.startsWith("core.") && !needsAction(manifest.needs, step.action)) problems.push({ path, message: `calls ${step.action}, which the mod does not list under needs` });
				if (step.type === "ai" && stepSecrets(step).length) problems.push({ path, message: "an ai step cannot read secrets: what it is given goes to the agent" });
				for (const name of stepSecrets(step)) if (!secrets.has(name)) problems.push({ path, message: `reads secrets.${name}, which the mod does not list under needs (secret: ${name})` });
				// A literal URL is checked now; one built from values is checked again when it runs.
				if (step.type === "http" && !step.url.includes("{{") && !hostAllowed(step.url, hosts)) problems.push({ path, message: `calls ${hostOf(step.url)}, which the mod does not list under needs (network: …)` });
			}
		}
	}

	if (manifest.setup) {
		const raw = read(files, manifest.setup, parse, problems);
		if (raw !== undefined) {
			const result = ModSetupFile.safeParse(Array.isArray(raw) ? { steps: raw } : raw);
			if (!result.success) problems.push(...zodProblems(manifest.setup, result.error.issues));
			else {
				out.setup = result.data.steps;
				result.data.steps.forEach((step, i) => {
					const where = `${manifest.setup}#steps.${i}`;
					if (step.type === "secret" && !secrets.has(step.name)) problems.push({ path: where, message: `asks for ${step.name}, which the mod does not list under needs (secret: ${step.name})` });
					if (step.type === "test" && !manifest.actions[step.action]) problems.push({ path: where, message: `tests ${step.action}, which is not one of the mod's actions` });
					if (step.type === "test" && manifest.actions[step.action]?.write) problems.push({ path: where, message: `${step.action} changes data; a test runs an action that only reads` });
					if (step.type === "webhook" && !manifest.systems[step.system]?.on.includes("webhook")) problems.push({ path: where, message: `${step.system} is not a system with on: [webhook]` });
					if (step.type === "text" && step.image && files[step.image] === undefined) problems.push({ path: where, message: `the picture ${step.image} is not in the mod` });
					if ((step.type === "field" || step.type === "mapping") && manifest.kv[step.key]?.scope !== "org") problems.push({ path: where, message: `keeps its answer under ${step.key}, which the mod does not list under kv with scope: org` });
					if ((step.type === "field" || step.type === "mapping") && result.data.steps.some((other, j) => j < i && (other.type === "field" || other.type === "mapping") && other.key === step.key)) problems.push({ path: where, message: `${step.key} is kept by an earlier step too` });
				});
			}
		}
	}

	// Consent comes first when the mod asks for what an org admin allows (reading Yard's kinds, an agent, core actions).
	// Yard's own mods ship with Yard and are allowed what they list; an imported copy of one asks like any other.
	if (!(options.shipped ?? manifest.by === "yard") && guardedNeeds(manifest.needs).length && !out.setup.some((step) => step.type === "consent")) out.setup = [{ type: "consent" }, ...out.setup];
	if (!guardedNeeds(manifest.needs).length && out.setup.some((step) => step.type === "consent")) problems.push({ path: manifest.setup ?? "setup", message: "has a consent step, but the mod asks for nothing that needs consent (read:, agent:, core.task.*, core.project.*)" });

	// `network: setup server.url`: a field of the setup, with that box, holds the address.
	for (const { key, input } of setupNetworkNeeds(manifest.needs)) {
		const field = out.setup.find((step): step is Extract<ModSetupStep, { type: "field" }> => step.type === "field" && step.key === key);
		if (!field || !field.inputs.some((i) => i.name === input)) problems.push({ path: "mod.json#needs", message: `network: setup ${key}.${input} names no setup field ${key} with a box ${input}` });
	}

	// A mod agent's `env`: each names a setup field's box.
	for (const [name, def] of Object.entries(manifest.agents)) {
		for (const [variable, ref] of Object.entries(def.env ?? {})) {
			const [key, input] = ref.split(".");
			const field = out.setup.find((step): step is Extract<ModSetupStep, { type: "field" }> => step.type === "field" && step.key === key);
			if (!field || !field.inputs.some((i) => i.name === input)) problems.push({ path: `mod.json#agents.${name}.env.${variable}`, message: `${ref} names no setup field ${key} with a box ${input}` });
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
