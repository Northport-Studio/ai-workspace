/**
 * `yard mod …` and `yard feature …`: a workspace's mods from a terminal, through the API's mod routes
 * (docs/public/mods/). A feature is any mod whose `mod.json` names it under `feature`: turning it off is turning those mods off.
 * Connecting a mod's OAuth service needs a browser session (an API key may not), so `yard mod connect` opens its setup page.
 */
import { FEATURE_DEFS, FEATURES, featureMods, type FeatureKey } from "@yard/shared/mod";
import { explain, type Session, session, unwrap } from "./api.ts";
import { openBrowser } from "./login.ts";
import { arg, fail, has, positionals, say } from "./util.ts";
import { currentWorkspace, orgOf, projectIdOf } from "./workspace.ts";

const VALUE_FLAGS = ["server", "api", "org", "workspace", "project", "for", "param", "ref", "mod", "feedback", "run", "entity", "webhook", "note"];
const USAGE = `usage:
  yard mod list [--project <slug>] [--json]           Every mod you can see here, and whether it is on
  yard mod reload [--project <slug>] [--json]         Read a project's .yard/mods again now (every project's, without one)
  yard mod show <mod> [--json]                        Its version, source, where it is on, its drafts and problems
  yard mod on|off <mod> [--for workspace|project|me|org] [--project <slug>]
  yard mod run <mod>.<action> [--param k=v]… [--project <slug>] [--yes] [--json]
  yard mod draft list <mod>                           Proposed changes waiting for a person
  yard mod draft approve|reject <mod> <draft>
  yard mod draft refine <mod> <draft> --feedback "<what to change>"
  yard mod setup <mod> [--json]                       Its setup steps, which secrets are set, its OAuth services
  yard mod secret set <mod> <NAME> [--for me|org]     The value is read from stdin: printf %s "$KEY" | yard mod secret set …
  yard mod secret unset <mod> <NAME> [--for me|org]
  yard mod connect <mod> [--no-browser]               Opens its setup page to connect its service (OAuth runs in the browser)
  yard mod webhooks <mod> [--json]
  yard mod report <mod> [--run <id>] [--entity <key>] [--webhook <id>] [--note "<what went wrong>"]
  yard mod add <owner/repo> [--ref <ref>] [--mod <folder>]… [--as <name>] [--for me|workspace|project|org] [--project <slug>]
  yard mod remove <mod>                               Remove a mod installed from GitHub
The workspace is --workspace <slug|ws_…>, or $YARD_WORKSPACE inside a workspace's box.`;
const FEATURE_USAGE = `usage:
  yard feature list [--json]                          Yard's features, the mods here that are each, and whether it is on
  yard feature on|off <feature> [--for workspace|org] Turn one on or off: ${FEATURES.join(", ")}
The workspace is --workspace <slug|ws_…>, or $YARD_WORKSPACE inside a workspace's box.`;

/** Every value of a repeated flag (`--param a=1 --param b=2`). */
export function flagValues(name: string): string[] {
	const out: string[] = [];
	process.argv.forEach((a, i) => {
		if (a === `--${name}` && process.argv[i + 1] !== undefined) out.push(process.argv[i + 1]!);
	});
	return out;
}

/** `k=v` pairs as an object; a value that reads as JSON (a number, true, an object) is that. */
export function params(pairs: string[]): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const pair of pairs) {
		const at = pair.indexOf("=");
		if (at < 1) throw new Error(`--param ${pair}: write it as <name>=<value>`);
		const raw = pair.slice(at + 1);
		let value: unknown = raw;
		if (/^(-?\d+(\.\d+)?|true|false|null|[[{].*)$/s.test(raw)) {
			try {
				value = JSON.parse(raw);
			} catch {
				value = raw;
			}
		}
		out[pair.slice(0, at)] = value;
	}
	return out;
}

/** The web app's address for this server: what `/v1/health` says, else the API's without `api.`. */
export async function webUrlOf(s: Session): Promise<string> {
	const health = await s.client.GET("/v1/health").catch(() => null);
	const web = health?.data?.webUrl;
	return (web ?? s.apiUrl.replace("://api.", "://")).replace(/\/+$/, "");
}

async function readStdin(): Promise<string> {
	if (process.stdin.isTTY) return "";
	return (await new Response(Bun.stdin.stream()).text()).replace(/\r?\n$/, "");
}

type Scope = "org" | "workspace" | "project" | "user";
/** `--for`: me (user), project, workspace (default) or org. */
function scopeOf(given: string | undefined, allowed: Scope[]): Scope {
	const scope = (given === "me" ? "user" : (given ?? "workspace")) as Scope;
	if (!allowed.includes(scope)) throw new Error(`--for is ${allowed.map((a) => (a === "user" ? "me" : a)).join(", ")}`);
	return scope;
}
const scopeLabel = (scope: string) => (scope === "user" ? "you" : `the ${scope}`);

const run = (work: () => Promise<number>): Promise<number> =>
	work().catch((err) => {
		fail(explain(err));
		return 1;
	});

export function modCommand(): Promise<number> {
	const [action, ...rest] = positionals(1, VALUE_FLAGS);
	return run(async () => {
		if (!action || action === "help" || has("help")) {
			say(USAGE);
			return action ? 0 : 1;
		}
		const s = await session();
		const workspace = await currentWorkspace(s);
		const ws = workspace.id;
		const projectRef = arg("project");
		const project = projectRef ? await projectIdOf(s, ws, projectRef) : undefined;
		const json = has("json");
		const mod = rest[0];
		const need = (what: string | undefined, usage: string): string => {
			if (!what) throw new Error(`usage: ${usage}`);
			return what;
		};
		switch (action) {
			case "list":
			case "ls":
			case "reload": {
				const data =
					action === "reload"
						? await unwrap(s.client.POST("/v1/workspaces/{ws}/mods/reload", { params: { path: { ws }, query: { project } } }))
						: await unwrap(s.client.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws }, query: { project } } }));
				if (action === "reload" && !json) say(project ? "Read the project's .yard/mods again." : "Read every project's .yard/mods again.");
				if (json) say(JSON.stringify(data, null, 2));
				else if (!data.mods.length) say("no mods");
				else
					for (const m of data.mods)
						say(`${m.on ? "on " : "off"}  ${m.id.padEnd(24)} ${m.version.padEnd(9)} ${(m.source === "byyard" ? "By Yard" : m.source).padEnd(8)} ${m.name}${m.openDrafts ? `  (${m.openDrafts} draft${m.openDrafts === 1 ? "" : "s"})` : ""}${m.problems.length ? `  (${m.problems.length} problem${m.problems.length === 1 ? "" : "s"})` : ""}`);
				return 0;
			}
			case "show": {
				const id = need(mod, "yard mod show <mod>");
				const d = await unwrap(s.client.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws, mod: id }, query: { project } } }));
				if (json) {
					say(JSON.stringify(d, null, 2));
					return 0;
				}
				say(`${d.name} (${d.id} ${d.version}) · ${d.source === "byyard" ? "By Yard" : `${d.source}, ${d.home}`} · ${d.on ? "on" : "off"} here · rev ${d.rev}`);
				if (d.description) say(`  ${d.description}`);
				if (d.origin) say(`  from ${d.origin.repo}${d.origin.path ? `/${d.origin.path}` : ""} @ ${d.origin.ref}`);
				if (d.copiedFrom) say(`  a copy of By Yard's ${d.copiedFrom.id} ${d.copiedFrom.version}`);
				for (const i of d.installs) say(`  ${i.enabled ? "on " : "off"} for ${i.scope === "user" ? "a person" : i.scope} ${i.scopeId}`);
				for (const dr of d.drafts.filter((x) => x.status === "open" || x.status === "refining")) say(`  draft ${dr.id} (${dr.status}) by ${dr.byName ?? dr.by ?? "?"}: ${dr.summary}`);
				for (const p of d.problems) say(`  ✗ ${p.path}: ${p.message}`);
				return 0;
			}
			case "on":
			case "off": {
				const id = need(mod, `yard mod ${action} <mod> [--for workspace|project|me|org]`);
				const scope = scopeOf(arg("for") ?? (project ? "project" : undefined), ["workspace", "project", "user", "org"]);
				if (scope === "project" && !project) throw new Error("name the project: --project <slug>");
				const m = await unwrap(s.client.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws, mod: id } }, body: { scope, ...(scope === "project" ? { scopeId: project } : {}), enabled: action === "on" } }));
				say(json ? JSON.stringify(m, null, 2) : `${m.name} is ${action} for ${scopeLabel(scope)}.`);
				return 0;
			}
			case "run": {
				const name = need(mod, "yard mod run <mod>.<action> [--param k=v]…");
				const args = params(flagValues("param"));
				// --yes is the person's yes: the API issues an approval for this run (these inputs, here, them), used once.
				const approval = has("yes") ? (await unwrap(s.client.POST("/v1/workspaces/{ws}/mod-actions/{action}/approvals", { params: { path: { ws, action: name } }, body: { with: args, ...(project ? { project } : {}) } }))).id : undefined;
				const body = { with: args, ...(project ? { project } : {}), ...(approval ? { approval } : {}) };
				const r = await unwrap(s.client.POST("/v1/workspaces/{ws}/mod-actions/{action}/run", { params: { path: { ws, action: name } }, body }));
				if (json) say(JSON.stringify(r, null, 2));
				else {
					for (const st of r.steps) say(`  ${st.ok ? "✓" : "✗"} ${st.type}${st.id ? ` ${st.id}` : ""} · ${st.ms} ms${st.note ? ` · ${st.note}` : ""}`);
					if (r.status === "waiting" && r.ask) say(`It asks first: ${r.ask}\nRun it again with --yes to go ahead.`);
					else if (r.status === "failed") say(`failed: ${r.error ?? "no reason given"}`);
					else say(typeof r.result === "string" ? r.result : JSON.stringify(r.result, null, 2));
					if (r.tokens) say(`(${r.tokens} tokens)`);
				}
				return r.status === "failed" ? 1 : 0;
			}
			case "draft":
			case "drafts": {
				const [sub, id, draft] = rest;
				if (sub === "list" || (sub && !id && !["approve", "reject", "refine"].includes(sub))) {
					const modId = sub === "list" ? need(id, "yard mod draft list <mod>") : sub;
					const d = await unwrap(s.client.GET("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws, mod: modId }, query: { project } } }));
					const open = d.drafts.filter((x) => x.status === "open" || x.status === "refining");
					if (json) say(JSON.stringify(open, null, 2));
					else if (!open.length) say(`no drafts waiting for ${d.id}`);
					else
						for (const dr of open) {
							say(`${dr.id}  ${dr.status.padEnd(8)} by ${dr.byName ?? dr.by ?? "?"}: ${dr.summary}`);
							for (const c of dr.changes) say(`    ${c.before === null ? "+" : c.after === null ? "-" : "~"} ${c.path}`);
							if (dr.newNeeds.length) say(`    asks for: ${dr.newNeeds.join(", ")}`);
						}
					return 0;
				}
				if (sub !== "approve" && sub !== "reject" && sub !== "refine") throw new Error("usage: yard mod draft list <mod> | approve|reject <mod> <draft> | refine <mod> <draft> --feedback \"…\"");
				const modId = need(id, `yard mod draft ${sub} <mod> <draft>`);
				const draftId = need(draft, `yard mod draft ${sub} <mod> <draft>`);
				const feedback = arg("feedback");
				if (sub === "refine" && !feedback) throw new Error('say what to change: --feedback "<what>"');
				const d = await unwrap(s.client.POST("/v1/workspaces/{ws}/mods/{mod}/drafts/{draft}/decision", { params: { path: { ws, mod: modId, draft: draftId } }, body: { decision: sub, ...(feedback ? { feedback } : {}) } }));
				say(json ? JSON.stringify(d, null, 2) : `${draftId}: ${sub === "approve" ? "approved, it is live" : sub === "reject" ? "rejected" : "sent back to refine"}.`);
				return 0;
			}
			case "setup": {
				const id = need(mod, "yard mod setup <mod>");
				const d = await unwrap(s.client.GET("/v1/workspaces/{ws}/mods/{mod}/setup", { params: { path: { ws, mod: id }, query: { project } } }));
				if (json) {
					say(JSON.stringify(d, null, 2));
					return 0;
				}
				d.steps.forEach((st, i) => say(`${i + 1}. ${st.type === "text" ? st.text.split("\n")[0] : st.type === "link" ? `${st.label}: ${st.url}` : st.type === "secret" ? `secret ${st.name}${st.label ? ` (${st.label})` : ""}` : st.type === "test" ? `test: ${st.label ?? st.action}` : st.type}`));
				for (const sec of d.secrets) say(`secret ${sec.name.padEnd(24)} ${sec.ready ? "ready" : "missing"} (${sec.scope}${sec.forOrg ? ", set for the org" : ""}${sec.forMe ? ", set for you" : ""})`);
				for (const o of d.oauth) say(`service ${o.label.padEnd(23)} ${o.connected ? "connected" : "not connected"}${o.connected || !o.canConnect ? "" : ` · yard mod connect ${id}`}`);
				if (d.networks.length) say(`reaches: ${d.networks.join(", ")}`);
				if (d.rateLimitedUntil) say(`waiting, rate limited until ${d.rateLimitedUntil}`);
				for (const p of d.problems) say(`✗ ${p.path}: ${p.message}`);
				return 0;
			}
			case "secret":
			case "secrets": {
				const [sub, id, name] = rest;
				if ((sub !== "set" && sub !== "unset") || !id || !name) throw new Error("usage: yard mod secret set|unset <mod> <NAME> [--for me|org]");
				const forWho = arg("for") ?? "me";
				if (forWho !== "me" && forWho !== "org") throw new Error("--for is me or org");
				const scope = forWho === "org" ? "org" : "person";
				if (sub === "unset") {
					await unwrap(s.client.DELETE("/v1/workspaces/{ws}/mods/{mod}/secrets/{name}", { params: { path: { ws, mod: id, name }, query: { scope, project } } }));
					say(`${name} is removed for ${forWho === "org" ? "the org" : "you"}.`);
					return 0;
				}
				const value = await readStdin();
				if (!value) throw new Error(`give the value on stdin, not as an argument: printf %s "$VALUE" | yard mod secret set ${id} ${name}`);
				await unwrap(s.client.PUT("/v1/workspaces/{ws}/mods/{mod}/secrets/{name}", { params: { path: { ws, mod: id, name }, query: { project } }, body: { scope, value } }));
				say(`${name} is set for ${forWho === "org" ? "the org" : "you"}.`);
				return 0;
			}
			case "connect": {
				const id = need(mod, "yard mod connect <mod>");
				const org = await orgOf(s);
				const url = `${await webUrlOf(s)}/${org}/w/${workspace.slug}/mods/${encodeURIComponent(id)}${project ? `?project=${project}` : ""}`;
				// OAuth needs a person in a browser: an API key may not start it (lib/api-keys.ts).
				const opened = !has("no-browser") && (await openBrowser(url));
				say(`${opened ? "Opened" : "Open"} ${url}\nConnect its service there (Connect on its setup); yard mod setup ${id} shows when it is.`);
				return 0;
			}
			case "webhooks": {
				const id = need(mod, "yard mod webhooks <mod>");
				const d = await unwrap(s.client.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path: { ws, mod: id } } }));
				if (json) say(JSON.stringify(d, null, 2));
				else if (!d.webhooks.length) say(`${id} has no webhooks`);
				else for (const h of d.webhooks) say(`${h.id}  ${h.system.padEnd(16)} ${h.url}${h.failCount ? `  (${h.failCount} refused: ${h.lastError ?? ""})` : ""}`);
				return 0;
			}
			case "report": {
				const id = need(mod, "yard mod report <mod>");
				const body = { run: arg("run"), entity: arg("entity"), webhook: arg("webhook"), note: arg("note") };
				const r = await unwrap(s.client.POST("/v1/workspaces/{ws}/mods/{mod}/report", { params: { path: { ws, mod: id } }, body }));
				if (json) say(JSON.stringify(r, null, 2));
				else {
					say(`${r.diagnosis.title}\n${r.diagnosis.detail}`);
					for (const f of r.diagnosis.fixes) say(`  - ${JSON.stringify(f)}`);
				}
				return 0;
			}
			case "add":
			case "install": {
				const repo = need(mod, "yard mod add <owner/repo>");
				const forWho = (arg("for") ?? "workspace") as "org" | "project" | "me" | "workspace";
				if (!["org", "project", "me", "workspace"].includes(forWho)) throw new Error("--for is me, workspace, project or org");
				if (forWho === "project" && !project) throw new Error("name the project: --project <slug>");
				const mods = flagValues("mod");
				const as = arg("as");
				const d = await unwrap(s.client.POST("/v1/workspaces/{ws}/mod-repos/install", { params: { path: { ws } }, body: { repo, ref: arg("ref"), ...(mods.length ? { mods } : {}), ...(as ? { as } : {}), for: forWho, project, without: [] } }));
				if (json) say(JSON.stringify(d, null, 2));
				else {
					say(d.installed.length ? `Added ${d.installed.join(", ")} (for ${forWho}).` : "Nothing new to add.");
					say(d.lock.written ? ".yard/mods.lock is updated." : "Not written to .yard/mods.lock (this workspace has no repo).");
				}
				return 0;
			}
			case "remove":
			case "rm": {
				const id = need(mod, "yard mod remove <mod>");
				await unwrap(s.client.DELETE("/v1/workspaces/{ws}/mods/{mod}", { params: { path: { ws, mod: id } } }));
				say(`removed ${id}`);
				return 0;
			}
			default:
				say(USAGE);
				return 1;
		}
	});
}

export function featureCommand(): Promise<number> {
	const [action, name] = positionals(1, VALUE_FLAGS);
	return run(async () => {
		if (!action || action === "help" || has("help")) {
			say(FEATURE_USAGE);
			return action ? 0 : 1;
		}
		const s = await session();
		const ws = (await currentWorkspace(s)).id;
		if (action === "list" || action === "ls") {
			const [data, list] = await Promise.all([unwrap(s.client.GET("/v1/workspaces/{ws}/active-mods", { params: { path: { ws } } })), unwrap(s.client.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws }, query: {} } }))]);
			const off = new Set<string>(data.featuresOff);
			const rows = FEATURES.map((key) => {
				const claims = featureMods(list.mods, key);
				return { feature: key, name: FEATURE_DEFS[key].name, mods: claims.map((m) => m.id), on: !off.has(key), builtIn: builtInto(claims) };
			});
			if (has("json")) say(JSON.stringify(rows, null, 2));
			else for (const r of rows) say(`${r.on ? "on " : "off"}  ${r.feature.padEnd(12)} ${r.name.padEnd(16)} ${r.builtIn ? `(part of ${r.builtIn})` : r.mods.length ? `(mod ${r.mods.join(", ")})` : "(no mod here)"}`);
			return 0;
		}
		if (action !== "on" && action !== "off") {
			say(FEATURE_USAGE);
			return 1;
		}
		const { mods } = await unwrap(s.client.GET("/v1/workspaces/{ws}/mods", { params: { path: { ws }, query: {} } }));
		// A feature by its key or name, or by the id of a mod here that is it.
		const key = FEATURES.find((f) => f === name || FEATURE_DEFS[f].name.toLowerCase() === name?.toLowerCase() || mods.some((m) => m.id === name && m.feature === f)) as FeatureKey | undefined;
		if (!key) throw new Error(`which feature? One of ${FEATURES.join(", ")}`);
		const all = featureMods(mods, key);
		if (!all.length) throw new Error(`no mod here is ${FEATURE_DEFS[key].name}; add one (yard mod add) first`);
		// A feature folded into a core app (plan O59) stays on: only its own copies here still turn.
		const app = builtInto(all);
		if (app) throw new Error(`${FEATURE_DEFS[key].name} is part of ${app} now: it can't be turned on or off`);
		const claims = all.filter((m) => !m.foldedInto);
		const scope = scopeOf(arg("for"), ["workspace", "org"]);
		// Off: every mod that is it. On: the one named, or the first (one of this workspace's own before Yard's).
		const turn = action === "off" ? claims : [claims.find((m) => m.id === name) ?? claims[0]!];
		for (const mod of turn) await unwrap(s.client.PUT("/v1/workspaces/{ws}/mods/{mod}/enabled", { params: { path: { ws, mod: mod.id } }, body: { scope, enabled: action === "on" } }));
		say(`${FEATURE_DEFS[key].name} is ${action} for ${scopeLabel(scope)} (${turn.map((m) => m.id).join(", ")}).`);
		return 0;
	});
}

/** The core app a feature is part of, when every mod here that is it was folded into one; else null. */
function builtInto(claims: { foldedInto?: string | null }[]): string | null {
	return claims.length && claims.every((m) => m.foldedInto) ? (claims[0]!.foldedInto ?? null) : null;
}
