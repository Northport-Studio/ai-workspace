import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";

/** `manifest.json` as written by scripts/build-runner.ts. */
const Manifest = z.object({
	version: z.string().regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/),
	builtAt: z.string(),
	files: z.array(
		z.object({
			name: z.string().regex(/^yard-runner-(linux|darwin|windows)-(x64|arm64)\.(tar\.gz|zip)$/),
			os: z.enum(["linux", "darwin", "windows"]),
			arch: z.enum(["x64", "arm64"]),
			size: z.number().int().nonnegative(),
			sha256: z.string().regex(/^[0-9a-f]{64}$/),
		}),
	),
});
export type RunnerManifest = z.infer<typeof Manifest>;

const VERSION_DIR = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Numeric, then pre-release ordering good enough for `latest`. */
function compareVersions(a: string, b: string): number {
	const [am, ap = ""] = a.split("-", 2) as [string, string?];
	const [bm, bp = ""] = b.split("-", 2) as [string, string?];
	const an = am.split(".").map(Number);
	const bn = bm.split(".").map(Number);
	for (let i = 0; i < 3; i++) if (an[i]! !== bn[i]!) return an[i]! - bn[i]!;
	if (ap === bp) return 0;
	if (!ap) return 1;
	if (!bp) return -1;
	return ap < bp ? -1 : 1;
}

export interface ReleaseFile {
	path: string;
	size: number;
	contentType: string;
}

/**
 * The compiled runner archives the API hands out. They live in one
 * directory per version under `dir`; nothing is read outside it. File names
 * are checked against the manifest, never joined from the request alone.
 */
export class RunnerDist {
	readonly dir: string | null;
	private cache: { at: number; versions: RunnerManifest[] } | null = null;

	constructor(dir: string | undefined) {
		this.dir = dir ? resolve(dir) : resolve(import.meta.dir, "..", "..", "..", "..", "dist", "runner");
	}

	/** Every version with a valid manifest, newest first. Re-read every 30 s so a new build appears without a restart. */
	versions(): RunnerManifest[] {
		if (this.cache && Date.now() - this.cache.at < 30_000) return this.cache.versions;
		const versions: RunnerManifest[] = [];
		if (this.dir && existsSync(this.dir)) {
			for (const name of readdirSync(this.dir)) {
				if (!VERSION_DIR.test(name)) continue;
				const file = join(this.dir, name, "manifest.json");
				if (!existsSync(file)) continue;
				try {
					const manifest = Manifest.parse(JSON.parse(readFileSync(file, "utf8")));
					if (manifest.version === name) versions.push(manifest);
				} catch {
					// A half-written or foreign manifest is simply not offered.
				}
			}
		}
		versions.sort((a, b) => compareVersions(b.version, a.version));
		this.cache = { at: Date.now(), versions };
		return versions;
	}

	latest(): RunnerManifest | null {
		return this.versions()[0] ?? null;
	}

	/** Resolves `latest` or an exact version to its manifest. */
	manifest(version: string): RunnerManifest | null {
		if (version === "latest") return this.latest();
		return this.versions().find((v) => v.version === version) ?? null;
	}

	/**
	 * A downloadable file: an archive named in the manifest, or its `.sha256`
	 * sidecar (returned inline, from the manifest, so it always matches).
	 */
	file(version: string, name: string): (ReleaseFile & { inline?: string }) | null {
		const manifest = this.manifest(version);
		if (!manifest) return null;
		const sidecar = name.endsWith(".sha256");
		const archiveName = sidecar ? name.slice(0, -".sha256".length) : name;
		const entry = manifest.files.find((f) => f.name === archiveName);
		if (!entry) return null;
		if (sidecar) {
			const inline = `${entry.sha256}  ${entry.name}\n`;
			return { path: "", size: inline.length, contentType: "text/plain; charset=utf-8", inline };
		}
		const path = join(this.dir!, manifest.version, entry.name);
		if (!existsSync(path)) return null;
		return { path, size: statSync(path).size, contentType: entry.name.endsWith(".zip") ? "application/zip" : "application/gzip" };
	}
}
