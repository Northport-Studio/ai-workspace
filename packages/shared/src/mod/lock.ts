/**
 * Mods on GitHub (plan 04, "Package manager"): `.yard/mods.lock`, which folders of a repo are mods, the tag a
 * release gets, the version a change calls for, and the checks before publishing. Pure.
 */
import type { ModFiles, ModLockEntry, ModManifest, ModProblem } from "../contract/mod.ts";
import { compareVersions } from "../version.ts";
import { hostAllowed, hostOf, networkHosts } from "./needs.ts";

export const MODS_LOCK_PATH = ".yard/mods.lock";
const LOCK_HEADER = "# Mods installed from GitHub: name repo path version sha. Written by Yard; `yard mod update` changes it.";

/** One line per mod: `name repo path version sha` (path `.` for a repo that is one mod). Comments and blanks are skipped. */
export function parseLock(text: string): ModLockEntry[] {
	const out: ModLockEntry[] = [];
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const [name, repo, path, version, sha] = trimmed.split(/\s+/);
		if (!name || !repo || !path || !version || !sha) continue;
		out.push({ name, repo, path: path === "." ? "" : path, version, sha });
	}
	return out;
}

export function formatLock(entries: readonly ModLockEntry[]): string {
	const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
	return `${[LOCK_HEADER, ...sorted.map((e) => [e.name, e.repo, e.path || ".", e.version, e.sha].join(" "))].join("\n")}\n`;
}

/** The entries with `entry` in place of the one of the same name. */
export const upsertLock = (entries: readonly ModLockEntry[], entry: ModLockEntry): ModLockEntry[] => [...entries.filter((e) => e.name !== entry.name), entry];

/** The folders of a repo that are mods: the root when it has `mod.json`, and each `mods/<id>/` that has one. */
export function repoModFolders(paths: readonly string[]): string[] {
	const out: string[] = [];
	if (paths.includes("mod.json")) out.push("");
	for (const path of paths) {
		const m = path.match(/^mods\/([a-z][a-z0-9-]{1,39})\/mod\.json$/);
		if (m) out.push(`mods/${m[1]}`);
	}
	return out;
}

/** The files of one folder of a repo, by their path inside the mod. */
export function folderFiles(files: Readonly<Record<string, string>>, folder: string): ModFiles {
	const prefix = folder ? `${folder}/` : "";
	const out: ModFiles = {};
	for (const [path, text] of Object.entries(files)) {
		if (!path.startsWith(prefix)) continue;
		const inner = path.slice(prefix.length);
		// A repo that is one mod keeps others' folders out of it.
		if (!folder && inner.startsWith("mods/")) continue;
		out[inner] = text;
	}
	return out;
}

export const modTag = (id: string, version: string) => `${id}-v${version}`;

export function bumpVersion(version: string, bump: "major" | "minor" | "patch"): string {
	const [major = 0, minor = 0, patch = 0] = version.split(".").map((p) => Number(p) || 0);
	if (bump === "major") return `${major + 1}.0.0`;
	if (bump === "minor") return `${major}.${minor + 1}.0`;
	return `${major}.${minor}.${patch + 1}`;
}

type Surface = Pick<ModManifest, "entities" | "actions" | "systems" | "views" | "needs">;

/**
 * The version a change calls for, by semver: taking away a kind, an action, a system or a view breaks those who use
 * it (major); adding one, or asking for more, is new (minor); anything else is a fix (patch). With the lines of a
 * changelog draft.
 */
export function suggestBump(before: Surface | null, after: Surface): { bump: "major" | "minor" | "patch"; lines: string[] } {
	if (!before) return { bump: "minor", lines: ["First release."] };
	const lines: string[] = [];
	let bump: "major" | "minor" | "patch" = "patch";
	const compare = (label: string, a: string[], b: string[]) => {
		const gone = a.filter((x) => !b.includes(x));
		const added = b.filter((x) => !a.includes(x));
		if (gone.length) {
			bump = "major";
			lines.push(`Removed ${label}: ${gone.join(", ")}.`);
		}
		if (added.length) {
			if (bump === "patch") bump = "minor";
			lines.push(`Added ${label}: ${added.join(", ")}.`);
		}
	};
	compare("kinds", Object.keys(before.entities), Object.keys(after.entities));
	compare("actions", Object.keys(before.actions), Object.keys(after.actions));
	compare("systems", Object.keys(before.systems), Object.keys(after.systems));
	compare("views", before.views, after.views);
	const asks = after.needs.filter((n) => !before.needs.includes(n));
	if (asks.length) {
		if (bump === "patch") bump = "minor";
		lines.push(`Asks for: ${asks.join(", ")}.`);
	}
	if (!lines.length) lines.push("Fixes.");
	return { bump, lines };
}

/** Text that looks like a key, a token or a private key: never published. */
const KEY_PATTERNS: [RegExp, string][] = [
	[/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
	[/\bAKIA[0-9A-Z]{16}\b/, "an AWS access key"],
	[/\bgh[pousr]_[A-Za-z0-9]{30,}\b/, "a GitHub token"],
	[/\bsk_(live|test)_[A-Za-z0-9]{16,}\b/, "a Stripe key"],
	[/\bwhsec_[A-Za-z0-9]{16,}\b/, "a webhook secret"],
	[/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/, "a Slack token"],
	[/\bATATT[A-Za-z0-9_\-=]{20,}\b/, "an Atlassian API token"],
	[/\bsk-ant-[A-Za-z0-9_-]{20,}\b/, "an Anthropic key"],
	[/\b(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*["']?([A-Za-z0-9_\-/+=]{12,})/gi, "a value that looks like a password or key"],
];
/** A key's name, as `secret: ACME_CLIENT_ID` under needs writes it: capitals, digits and `_`, not a key. */
const KEY_NAME = /^[A-Z][A-Z0-9_]*$/;
const hasKey = (pattern: RegExp, text: string): boolean => (pattern.global ? [...text.matchAll(pattern)].some((m) => !KEY_NAME.test(m[2] ?? "")) : pattern.test(text));
const PERSONAL = [/\b[A-Za-z0-9._%+-]+@(?!example\.)[A-Za-z0-9.-]+\.[a-z]{2,}\b/];

/**
 * The checks before a mod goes out (plan 04, "Publish"): no keys or personal data in its files, every literal host it
 * calls is under `needs`, and its tests pass (the caller runs them). A README with a picture is a warning.
 */
export function publishChecks(files: ModFiles, manifest: ModManifest | null, problemsOfCheck: ModProblem[]): { problems: ModProblem[]; warnings: ModProblem[] } {
	const problems: ModProblem[] = [...problemsOfCheck];
	const warnings: ModProblem[] = [];
	if (!manifest) return { problems: problems.length ? problems : [{ path: "mod.json", message: "not a valid mod.json" }], warnings };
	for (const [path, text] of Object.entries(files)) {
		for (const [pattern, what] of KEY_PATTERNS) if (hasKey(pattern, text)) problems.push({ path, message: `has ${what}: keys belong in the vault, set on the mod's setup page` });
		for (const pattern of PERSONAL) {
			const m = text.match(pattern);
			if (m) warnings.push({ path, message: `has an email address (${m[0]}): is it all right to publish?` });
		}
	}
	const hosts = networkHosts(manifest.needs);
	for (const [path, text] of Object.entries(files)) {
		if (!/\.(ya?ml|json|ts|js)$/.test(path)) continue;
		for (const m of text.matchAll(/https?:\/\/[A-Za-z0-9.-]+(?::\d+)?[^\s"'`)]*/g)) {
			const url = m[0];
			if (/\{\{/.test(url) || path === "mod.json" || /^https?:\/\/(www\.)?(github\.com|yard\.dev|example\.com)/.test(url)) continue;
			if (path.startsWith("setup.")) continue;
			if (!hostAllowed(url, hosts)) problems.push({ path, message: `calls ${hostOf(url)}, which mod.json does not list under needs (network: …)` });
		}
	}
	const readme = Object.keys(files).find((p) => /^readme\.md$/i.test(p));
	if (!readme) warnings.push({ path: "README.md", message: "no README: people see it before they install" });
	else if (!/!\[[^\]]*\]\([^)]+\)/.test(files[readme]!)) warnings.push({ path: readme, message: "the README has no picture of what the mod shows" });
	return { problems, warnings };
}

/** Whether a version is newer than another. */
export const newerVersion = (a: string, b: string) => compareVersions(a, b) > 0;
