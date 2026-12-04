/**
 * Editing one app's config as JSON: the AppSpec is checked in the browser
 * (`AppSpec.safeParse`) before it is sent, and the API checks it again.
 */
import { AppName, AppSpec, type AppSpecInput } from "@yard/shared/protocol";
import { errorText } from "#lib/format/nav.ts";
import type { AppEnvState } from "./app-env.svelte.ts";

export type ConfigLayer = "org" | "workspace" | "project";

export interface ConfigEditorOptions {
	/** Where the config is saved. */
	layer: ConfigLayer;
	repo: string;
	/** Empty for a new app: the name is typed in. */
	name: string;
	spec: AppSpecInput | null;
	/** Repositories a new app can be added to (only when `name` is empty). */
	repos?: string[];
	/** Shown under the title, e.g. "Saved for the whole workspace." */
	note?: string;
	save: (repo: string, name: string, spec: AppSpecInput) => Promise<unknown>;
	/** An existing app's env, shown under the form (not for a new app or an org default). */
	env?: AppEnvState | null;
	/** Open on the Environment section. */
	focus?: "env";
}

/** What a new app starts from. */
export const STARTER_SPEC: AppSpecInput = {
	kind: "service",
	workdir: null,
	build: "bun install",
	start: "bun run start",
	ports: [{ name: "web", port: 3000 }],
	env: {},
};

/** Only the fields that are set: shorter to read, and the defaults fill the rest. */
function compact(spec: AppSpecInput): Record<string, unknown> {
	const parsed = AppSpec.safeParse(spec);
	const full = (parsed.success ? parsed.data : spec) as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(full)) {
		if (value === null || (key === "disabled" && value === false)) continue;
		if (Array.isArray(value) && value.length === 0) continue;
		if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === 0) continue;
		if (key === "visibility" && value === "team") continue;
		out[key] = value;
	}
	return out;
}

export type AppKind = "service" | "static" | "dockerfile" | "database";

/** The fields most apps set, as the form over the JSON shows them. Empty text is "not set". */
export interface CommonFields {
	kind: AppKind;
	/** The folder in the repository the app lives in. */
	workdir: string;
	build: string;
	start: string;
	/** `service` / `dockerfile`: the command run before each start (migrations). */
	release: string;
	/** `static`: the directory to publish. */
	publishDir: string;
	/** `dockerfile`: the file, when it is not `Dockerfile`. */
	file: string;
	/** `database`: postgres, mysql or redis. */
	engine: string;
	/** The first port, as typed. */
	port: string;
}

const KINDS: AppKind[] = ["service", "static", "dockerfile", "database"];
const text = (value: unknown) => (typeof value === "string" ? value : "");

export class ConfigEditor {
	readonly layer: ConfigLayer;
	readonly isNew: boolean;
	readonly repos: string[];
	readonly note: string | undefined;
	readonly env: AppEnvState | null;
	readonly focus: "env" | null;
	repo = $state("");
	name = $state("");
	text = $state("");
	error = $state<string | null>(null);
	saving = $state(false);

	constructor(private readonly options: ConfigEditorOptions) {
		this.layer = options.layer;
		this.isNew = !options.name;
		this.repos = options.repos ?? [options.repo];
		this.note = options.note;
		this.env = options.env ?? null;
		this.focus = options.focus ?? null;
		void this.env?.load();
		this.repo = options.repo || this.repos[0] || "";
		this.name = options.name;
		this.text = JSON.stringify(compact(options.spec ?? STARTER_SPEC), null, 2);
	}

	/** The JSON as an object, or null while it does not parse as one. */
	#object(): Record<string, unknown> | null {
		try {
			const json = JSON.parse(this.text) as unknown;
			return json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
		} catch {
			return null;
		}
	}

	/** The common fields as the JSON has them; null while the JSON does not parse, and the form waits. */
	get fields(): CommonFields | null {
		const json = this.#object();
		if (!json) return null;
		const ports = Array.isArray(json.ports) ? (json.ports as { port?: unknown }[]) : [];
		return {
			kind: KINDS.includes(json.kind as AppKind) ? (json.kind as AppKind) : "service",
			workdir: text(json.workdir),
			build: text(json.build),
			start: text(json.start),
			release: text(json.release),
			publishDir: text(json.publishDir),
			file: text(json.file),
			engine: text(json.engine),
			port: typeof ports[0]?.port === "number" ? String(ports[0].port) : "",
		};
	}

	/**
	 * Writes one field of the form into the JSON; everything else in it stays as typed. A kind brings what it needs
	 * (a database its engine and no commands) so the form never leaves a spec the API refuses for a missing part.
	 */
	setField<K extends keyof CommonFields>(key: K, value: CommonFields[K]): void {
		const json = this.#object();
		if (!json) return;
		const put = (name: string, v: string) => {
			if (v.trim()) json[name] = v;
			else delete json[name];
		};
		if (key === "kind") {
			json.kind = value;
			if (value === "database") {
				json.engine = text(json.engine) || "postgres";
				for (const gone of ["workdir", "build", "start", "release", "publishDir", "file", "ports", "setup"]) delete json[gone];
			} else {
				delete json.engine;
				delete json.version;
				if (!Array.isArray(json.ports) || json.ports.length === 0) json.ports = [{ name: "web", port: 3000 }];
				if (value === "service") json.start = text(json.start) || "bun run start";
				else delete json.start;
				if (value === "static") json.publishDir = text(json.publishDir) || "dist";
				else delete json.publishDir;
				if (value !== "dockerfile") delete json.file;
				if (value === "static") delete json.release;
			}
		} else if (key === "port") {
			const ports = Array.isArray(json.ports) ? [...(json.ports as Record<string, unknown>[])] : [];
			const port = Number(value);
			if (!String(value).trim()) ports.shift();
			else if (Number.isInteger(port) && port > 0) ports[0] = { name: "web", ...(ports[0] ?? {}), port };
			if (ports.length) json.ports = ports;
			else delete json.ports;
		} else put(key, String(value));
		this.text = JSON.stringify(json, null, 2);
		this.error = null;
	}

	/** The spec as typed, or why it is not one. */
	parse(): { ok: true; spec: AppSpecInput } | { ok: false; error: string } {
		if (!AppName.safeParse(this.name).success) return { ok: false, error: "The name uses lower-case letters, digits and dashes, up to 32." };
		if (!this.repo) return { ok: false, error: "Pick a repository." };
		let json: unknown;
		try {
			json = JSON.parse(this.text);
		} catch (err) {
			return { ok: false, error: `Not valid JSON: ${err instanceof Error ? err.message : "parse error"}` };
		}
		const parsed = AppSpec.safeParse(json);
		if (!parsed.success) {
			const issue = parsed.error.issues[0];
			return { ok: false, error: issue ? `${issue.path.join(".") || "spec"}: ${issue.message}` : "Not a valid app spec." };
		}
		return { ok: true, spec: json as AppSpecInput };
	}

	async save(): Promise<boolean> {
		const result = this.parse();
		if (!result.ok) {
			this.error = result.error;
			return false;
		}
		this.saving = true;
		this.error = null;
		try {
			await this.options.save(this.repo, this.name, result.spec);
			return true;
		} catch (err) {
			this.error = errorText(err);
			return false;
		} finally {
			this.saving = false;
		}
	}
}
