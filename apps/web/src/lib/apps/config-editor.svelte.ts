/**
 * Editing one app's config as JSON: the AppSpec is checked in the browser
 * (`AppSpec.safeParse`) before it is sent, and the API checks it again.
 */
import { AppName, AppSpec, type AppSpecInput } from "@yard/shared/protocol";
import { errorText } from "#lib/state/nav.ts";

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

export class ConfigEditor {
	readonly layer: ConfigLayer;
	readonly isNew: boolean;
	readonly repos: string[];
	readonly note: string | undefined;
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
		this.repo = options.repo || this.repos[0] || "";
		this.name = options.name;
		this.text = JSON.stringify(compact(options.spec ?? STARTER_SPEC), null, 2);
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
