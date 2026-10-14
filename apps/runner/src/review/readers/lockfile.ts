/**
 * Lockfiles read by meaning: the packages a pull request added, removed or moved to another version. The fold's
 * proof is that every package that moved is one a changed manifest names ("Matches the manifests"), or that no
 * version moved at all ("No other version moved"). A lockfile whose proof fails stays in Read first.
 */
import type { ReviewMeaning, ReviewProof } from "@yard/shared/contract";

type Packages = Map<string, Set<string>>;
type LockMeaning = Extract<ReviewMeaning, { type: "lockfile" }>;

export const LOCKFILES: { match: RegExp; format: string; parse: (text: string) => Packages | null }[] = [
	{ match: /(^|\/)bun\.lock$/, format: "bun.lock", parse: parseBunLock },
	{ match: /(^|\/)(package-lock|npm-shrinkwrap)\.json$/, format: "package-lock.json", parse: parsePackageLock },
	{ match: /(^|\/)deno\.lock$/, format: "deno.lock", parse: parseDenoLock },
	{ match: /(^|\/)Cargo\.lock$/, format: "Cargo.lock", parse: parseTomlPackages },
	{ match: /(^|\/)uv\.lock$/, format: "uv.lock", parse: parseTomlPackages },
	{ match: /(^|\/)go\.sum$/, format: "go.sum", parse: parseGoSum },
];

/** The manifests whose changes a lockfile follows. */
export const MANIFEST = /(^|\/)(package\.json|deno\.jsonc?|Cargo\.toml|pyproject\.toml|go\.mod|requirements[^/]*\.txt)$/;

const add = (m: Packages, name: string, version: string) => {
	if (!name || !version) return;
	(m.get(name) ?? m.set(name, new Set()).get(name)!).add(version);
};

/** JSON with trailing commas, as bun writes it. */
function looseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		try {
			return JSON.parse(text.replace(/,(\s*[}\]])/g, "$1"));
		} catch {
			return null;
		}
	}
}

/** `"name@version"` → name and version; a scoped name keeps its first `@`. */
function splitSpec(spec: string): [string, string] {
	const at = spec.lastIndexOf("@");
	return at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, ""];
}

export function parseBunLock(text: string): Packages | null {
	const json = looseJson(text) as { packages?: Record<string, unknown[]> } | null;
	if (!json?.packages) return null;
	const out: Packages = new Map();
	for (const entry of Object.values(json.packages)) {
		const spec = Array.isArray(entry) ? entry[0] : null;
		if (typeof spec !== "string") continue;
		const [name, version] = splitSpec(spec);
		if (version.startsWith("workspace:")) continue;
		add(out, name, version);
	}
	return out;
}

export function parsePackageLock(text: string): Packages | null {
	const json = looseJson(text) as { packages?: Record<string, { version?: string; link?: boolean }>; dependencies?: Record<string, { version?: string }> } | null;
	if (!json) return null;
	const out: Packages = new Map();
	if (json.packages) {
		for (const [path, p] of Object.entries(json.packages)) {
			if (!path || p.link || !p.version) continue;
			add(out, path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length), p.version);
		}
	} else if (json.dependencies) for (const [name, p] of Object.entries(json.dependencies)) if (p.version) add(out, name, p.version);
	return out;
}

export function parseDenoLock(text: string): Packages | null {
	const json = looseJson(text) as Record<string, Record<string, unknown>> | null;
	if (!json) return null;
	const out: Packages = new Map();
	for (const registry of ["jsr", "npm"]) {
		for (const spec of Object.keys(json[registry] ?? {})) {
			const [name, version] = splitSpec(spec);
			add(out, `${registry}:${name}`, version.split("_")[0]!);
		}
	}
	return out;
}

/** `[[package]]` tables with `name` and `version`: Cargo.lock and uv.lock. */
export function parseTomlPackages(text: string): Packages | null {
	const out: Packages = new Map();
	for (const block of text.split(/^\[\[package\]\]\s*$/m).slice(1)) {
		const name = /^name\s*=\s*"([^"]+)"/m.exec(block)?.[1];
		const version = /^version\s*=\s*"([^"]+)"/m.exec(block)?.[1];
		if (name && version) add(out, name, version);
	}
	return out;
}

export function parseGoSum(text: string): Packages | null {
	const out: Packages = new Map();
	for (const line of text.split("\n")) {
		const [mod, version] = line.trim().split(/\s+/);
		if (mod && version) add(out, mod, version.replace(/\/go\.mod$/, ""));
	}
	return out;
}

export interface LockfileRead {
	meaning: LockMeaning;
	proof: ReviewProof;
	summary: string;
}

/**
 * Reads a lockfile's change. `manifests` are the manifests the same pull request changed, with their added and
 * removed lines: a package they name is one the pull request asked for.
 */
export function readLockfile(path: string, before: string | null, after: string | null, manifests: { path: string; lines: string[] }[]): LockfileRead | null {
	const entry = LOCKFILES.find((l) => l.match.test(path));
	if (!entry) return null;
	const a = before ? entry.parse(before) : new Map();
	const b = after ? entry.parse(after) : new Map();
	if (!a || !b) return null;
	const pkg = (name: string, from: Set<string> | undefined, to: Set<string> | undefined) => ({ name, from: from ? [...from].sort().join(", ") : null, to: to ? [...to].sort().join(", ") : null });
	const added = [];
	const removed = [];
	const moved = [];
	for (const [name, versions] of b) {
		const old = a.get(name);
		if (!old) added.push(pkg(name, undefined, versions));
		else if ([...versions].sort().join() !== [...old].sort().join()) moved.push(pkg(name, old, versions));
	}
	for (const [name, versions] of a) if (!b.has(name)) removed.push(pkg(name, versions, undefined));
	const named = (name: string) => {
		const bare = name.replace(/^(jsr|npm):/, "");
		return manifests.some((m) => m.lines.some((l) => l.includes(bare)));
	};
	const strays = moved.filter((p) => !named(p.name));
	const meaning: LockMeaning = { type: "lockfile", format: entry.format, added: added.slice(0, 500), removed: removed.slice(0, 500), moved: moved.slice(0, 500), manifests: manifests.map((m) => m.path) };
	const counts = [added.length && `${added.length} added`, removed.length && `${removed.length} removed`, moved.length && `${moved.length} moved`].filter(Boolean).join(", ") || "no package changed";
	let proof: ReviewProof;
	if (!moved.length) {
		proof = { rule: "No other version moved", holds: true, detail: `No version of a package that was already locked moved; ${counts}. It opens again by itself when a locked version moves.` };
	} else if (!strays.length && manifests.length) {
		proof = { rule: "Matches the manifests", holds: true, detail: `Every package that moved is named in a manifest this pull request changed (${manifests.map((m) => m.path).join(", ")}). It opens again by itself when another version moves.` };
	} else {
		proof = { rule: "Matches the manifests", holds: false, detail: `${strays.slice(0, 5).map((p) => `${p.name} ${p.from} → ${p.to}`).join(", ")}${strays.length > 5 ? ", …" : ""} moved without a manifest asking for it.` };
	}
	return { meaning, proof, summary: `Lockfile: ${counts}.` };
}
