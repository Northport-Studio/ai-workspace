import type { InstanceSetting } from "@yard/shared/contract";
import { RequestError } from "@yard/shared";
import { eq, like } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { setting } from "../db/schema/index.ts";
import { type Env, EnvSchema } from "../env.ts";

/**
 * Instance settings that used to be only environment variables: an instance admin sets them on /admin/system
 * (Instance settings). Each is kept in the `setting` table as `instance.env.<VARIABLE>` = `{ text }`, written as the
 * variable would be, and parsed by the variable's own schema (apps/api/src/env.ts), so the panel and the variable accept the same
 * values. The variable stays an override: set in the environment, it wins and the panel shows it read-only. They are
 * read once, when the API starts (`withInstanceSettings`); a change in the panel is applied to the running API too,
 * unless the setting says `restart`. With no row, a setting is what the variable (or its default) says: nothing to
 * migrate.
 */
export const INSTANCE_SETTING_PREFIX = "instance.env.";

type Kind = InstanceSetting["kind"];
interface Definition {
	key: keyof Env & string;
	label: string;
	kind: Kind;
	options?: string[];
	restart?: boolean;
	description: string;
}

export const INSTANCE_SETTINGS: Definition[] = [
	{ key: "NEW_WORKSPACE_MODS", label: "Add-ons a new workspace starts with", kind: "list", description: "Comma-separated ids from the Mods page, or all. Workspaces made before keep their mods." },
	{ key: "CHAT_TERMINAL_AGENTS", label: "Agents whose chat turns run in a terminal", kind: "list", description: "Comma-separated agents (claude, codex, …) whose turns in a person's own chat start the chat's terminal session. None: turns run headless." },
	{ key: "FEEDBACK_WEBHOOK_URL", label: "Also send feedback to a webhook", kind: "text", description: "A JSON POST per in-app feedback entry (Slack and Discord webhooks read it). Empty: feedback stays on this instance." },
	{ key: "INBOUND_MAIL_DOMAIN", label: "Inbox mail domain", kind: "text", description: "The domain inbox addresses live on (support@<domain>); its mail provider posts each message to /v1/hooks/mail/<source token>. Empty: sources take full forwarding addresses only." },
	{ key: "AUTOMATIONS_ENGINE", label: "Merged automations engine", kind: "choice", options: ["off", "on"], description: "on: schedules, webhooks and events of automations made from old actions and monitors also run on the merged engine, until cut-over." },
	{ key: "LAYOUT_V2_MOVE", label: "Move project folders to the new layout", kind: "choice", options: ["on", "rehearse", "off"], restart: true, description: "on: each project is rehearsed, backed up and moved once its computer is connected. rehearse: tried on a copy only. off: only when a project's owner asks." },
	{ key: "YARD_SYNC_V2", label: "Sync between Primary machines", kind: "switch", description: "Off stops the sync rounds between a project's Primary machines; the bucket backup goes on." },
	{ key: "CUSTOMER_SECRETS_SEALED", label: "Organizations' secrets only in their vaults", kind: "switch", restart: true, description: "On once every organization's secrets moved into its vault: the master-key store then refuses customer secrets." },
];

const definitionOf = (key: string) => INSTANCE_SETTINGS.find((d) => d.key === key);

type Field = { safeParse(value: unknown): { success: boolean; data?: unknown; error?: { issues: { message: string }[] } } };
const fieldOf = (key: string) => (EnvSchema.shape as unknown as Record<string, Field>)[key]!;

/** A parsed value as the variable would be written. */
export function textOf(value: unknown): string {
	if (value === undefined || value === null) return "";
	return Array.isArray(value) ? value.join(",") : String(value);
}

/** The variable, when the environment sets it: it wins over the panel. */
const fromEnv = (source: Record<string, string | undefined>, key: string) => (source[key]?.trim() ? source[key] : undefined);

type Source = Record<string, string | undefined>;

/** The environment each booted `env` was read from, so the panel says what set a value in that API, not this process. */
const sources = new WeakMap<Env, Source>();
const sourceOf = (env: Env): Source => sources.get(env) ?? process.env;

/**
 * The variables an already parsed environment sets (an `env` handed to `bootApi`, with no process environment behind
 * it): the instance settings whose value is not the default.
 */
export function envSourceOf(env: Env): Source {
	const defaults = EnvSchema.parse({}) as Record<string, unknown>;
	const out: Source = {};
	for (const def of INSTANCE_SETTINGS) {
		const text = textOf(env[def.key]);
		if (text !== textOf(defaults[def.key])) out[def.key] = text;
	}
	return out;
}

async function stored(db: Db): Promise<Map<string, { value: string; updatedAt: Date }>> {
	const rows = await db.select().from(setting).where(like(setting.key, `${INSTANCE_SETTING_PREFIX}%`));
	const text = (v: unknown) => (v && typeof v === "object" && typeof (v as { text?: unknown }).text === "string" ? (v as { text: string }).text : null);
	return new Map(rows.flatMap((r) => (text(r.value) === null ? [] : [[r.key.slice(INSTANCE_SETTING_PREFIX.length), { value: text(r.value)!, updatedAt: r.updatedAt }] as const])));
}

/**
 * The environment with the panel's values applied where the variable is unset (read once, at boot). A stored value the
 * schema no longer accepts is skipped, with a log line, rather than stopping the API.
 */
export async function withInstanceSettings(env: Env, db: Db, source: Source = process.env): Promise<Env> {
	const rows = await stored(db);
	const next = { ...env } as Record<string, unknown>;
	for (const def of INSTANCE_SETTINGS) {
		const row = rows.get(def.key);
		if (!row || fromEnv(source, def.key) !== undefined) continue;
		const parsed = fieldOf(def.key).safeParse(row.value);
		if (parsed.success) next[def.key] = parsed.data;
		else console.error(JSON.stringify({ tag: "instance_setting_invalid", key: def.key }));
	}
	sources.set(next as Env, source);
	return next as Env;
}

/** Every instance setting with the value in force and where it comes from. */
export async function listInstanceSettings(env: Env, db: Db, source: Source = sourceOf(env)): Promise<InstanceSetting[]> {
	const rows = await stored(db);
	return INSTANCE_SETTINGS.map((def) => {
		const row = rows.get(def.key);
		const envSet = fromEnv(source, def.key) !== undefined;
		return {
			key: def.key,
			label: def.label,
			description: def.description,
			kind: def.kind,
			options: def.options ?? null,
			// A setting that waits for a restart shows what was chosen, not what still runs.
			value: row && !envSet ? row.value : textOf(env[def.key]),
			source: envSet ? "env" : row ? "panel" : "default",
			restart: !!def.restart,
			updatedAt: row && !envSet ? row.updatedAt.toISOString() : null,
		};
	});
}

/**
 * Stores a setting from the panel (empty: back to the default) and, unless it needs a restart, applies it to the
 * running API's `env`. Refused while the environment sets the variable, and for a value its schema does not accept.
 */
export async function updateInstanceSetting(env: Env, db: Db, key: string, value: string, source: Source = sourceOf(env)): Promise<void> {
	const def = definitionOf(key);
	if (!def) throw new RequestError(404, "not_found", "No such instance setting.");
	if (fromEnv(source, key) !== undefined) throw new RequestError(409, "set_by_env", `${key} is set in this API's environment, which wins over the panel: change it there.`);
	const text = value.trim();
	if (def.options && text && !def.options.includes(text)) throw new RequestError(400, "invalid_value", `${def.label}: one of ${def.options.join(", ")}.`);
	const parsed = fieldOf(key).safeParse(text || undefined);
	if (!parsed.success) throw new RequestError(400, "invalid_value", `${def.label}: ${parsed.error?.issues[0]?.message ?? "not a value it takes"}.`);
	if (text) await db.insert(setting).values({ key: INSTANCE_SETTING_PREFIX + key, value: { text } }).onConflictDoUpdate({ target: setting.key, set: { value: { text }, updatedAt: new Date() } });
	else await db.delete(setting).where(eq(setting.key, INSTANCE_SETTING_PREFIX + key));
	if (!def.restart) (env as Record<string, unknown>)[key] = parsed.data;
}
