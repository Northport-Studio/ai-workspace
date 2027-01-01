/**
 * The project's apps as files (plan A67): each `.yard/apps/<slug>.app/app.yaml` (`yard/app@1`) is one hosted app. This
 * reads them for hosting: every bundle with its parsed `AppBundle`, or why it cannot be used. Reads go through the
 * jail (`fs/safe.ts`): a linked `app.yaml`, a linked bundle or a seed folder that is a link is never followed. Nothing
 * here writes; the API indexes these into the `app` table and edits go through `objects.*`.
 */
import { AppBundle, BUNDLE_KINDS } from "@yard/shared/objects";
import { safeRead } from "../fs/safe.ts";
import { existingBundle, entryType, yamlParse } from "../objects/validate.ts";
import { listBundles } from "../objects/read.ts";

const APP_YAML_MAX_BYTES = 256 * 1024;

export interface AppBundleRead {
	/** `.yard/apps/<slug>.app`. */
	path: string;
	stem: string;
	app: AppBundle | null;
	/** Why `app` is null: no `app.yaml`, YAML that does not parse, or what the schema refused. */
	error: string | null;
	/** `reset_daily`: the seed folder, relative to the home, when it is a real folder of the bundle. */
	seedPath: string | null;
}

/** One app bundle's `app.yaml`. */
export function readAppBundle(home: string, bundlePath: string): AppBundleRead {
	const at = existingBundle(home, bundlePath);
	if (at.kind !== "app") return { path: at.path, stem: at.stem, app: null, error: "not an app bundle", seedPath: null };
	const base = { path: at.path, stem: at.stem };
	const raw = safeRead(home, `${at.path}/${BUNDLE_KINDS.app.identity}`, APP_YAML_MAX_BYTES);
	if (raw === null) return { ...base, app: null, error: "app.yaml is missing", seedPath: null };
	let data: unknown;
	try {
		data = yamlParse(raw.toString("utf8"));
	} catch (err) {
		return { ...base, app: null, error: `app.yaml is not YAML: ${String((err as Error).message ?? err).slice(0, 200)}`, seedPath: null };
	}
	const parsed = AppBundle.safeParse(data);
	if (!parsed.success) {
		const issue = parsed.error.issues[0];
		return { ...base, app: null, error: `app.yaml: ${issue ? `${issue.path.join(".") || "(root)"}: ${issue.message}` : "invalid"}`, seedPath: null };
	}
	const app = parsed.data;
	const seed = app.seed ? `${at.path}/${app.seed}` : null;
	const seedPath = seed && entryType(home, seed) === "dir" ? seed : null;
	if (app.persistence === "reset_daily" && !seedPath) return { ...base, app, error: `seed folder ${app.seed} is missing`, seedPath: null };
	return { ...base, app, error: null, seedPath };
}

/** Every app bundle of the home, by name. */
export function readAppBundles(home: string): { apps: AppBundleRead[]; truncated: boolean } {
	const { bundles, truncated } = listBundles(home, "app");
	return { apps: bundles.map((b) => readAppBundle(home, b.path)), truncated };
}
