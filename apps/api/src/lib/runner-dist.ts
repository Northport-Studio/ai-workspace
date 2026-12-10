import { z } from "zod";
import type { ReleaseStore, ServedFile, StoredRelease } from "./release-store.ts";

/** `manifest.json` as written by `bun run release build runner` (scripts/release/runner.ts). */
const Manifest = z.object({
	version: z.string().regex(/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/),
	builtAt: z.string(),
	files: z.array(
		z.object({
			// `yard-…` since the CLI was renamed; `yard-runner-…` for builds made before.
			name: z.string().regex(/^yard(-runner)?-(linux|darwin|windows)-(x64|arm64)\.(tar\.gz|zip)$/),
			os: z.enum(["linux", "darwin", "windows"]),
			arch: z.enum(["x64", "arm64"]),
			size: z.number().int().nonnegative(),
			sha256: z.string().regex(/^[0-9a-f]{64}$/),
			/** Ed25519 over `releaseSigningMessage(name, sha256)` (packages/shared/src/release-signing.ts), when the build was signed. */
			signature: z.string().max(200).optional(),
		}),
	),
});
export type RunnerManifest = z.infer<typeof Manifest>;

/**
 * A runner download: an archive (from disk, or a link to it) or its `.sha256` sidecar, answered from the manifest.
 * `sha256` is the archive's checksum in the manifest, which the download URLs carry (see `runnerDownloadUrl`).
 */
export type RunnerFile = ((ServedFile & { contentType: string }) | { inline: string; contentType: string }) & { sha256: string };

/**
 * Where a runner downloads an archive: its versioned path, plus the archive's checksum as `?sha256=`. A version
 * published again with `--replace` keeps its path but gets new bytes; the checksum in the URL gives the new bytes a
 * URL of their own, so a CDN that kept the old ones (cached as immutable) can never hand them out against the new
 * manifest. The route ignores the query for what it serves, and caches for long only a URL whose checksum matches.
 */
export const runnerDownloadUrl = (base: string, version: string, file: { name: string; sha256: string }) =>
	`${base}/v1/runner/releases/${version}/${file.name}?sha256=${file.sha256}`;

/**
 * The compiled runner archives the API hands out, from the release store (lib/release-store.ts): every release with
 * a valid `manifest.json`. File names are checked against the manifest, never joined from the request alone.
 */
export class RunnerDist {
	private parsed = new Map<string, RunnerManifest | null>();

	constructor(private readonly store: ReleaseStore) {}

	/** Every release's manifest, newest first; one whose manifest is half written or foreign is not offered. */
	private async versions(): Promise<{ release: StoredRelease; manifest: RunnerManifest }[]> {
		const out: { release: StoredRelease; manifest: RunnerManifest }[] = [];
		for (const release of await this.store.releases()) {
			if (!release.files.includes("manifest.json")) continue;
			// Keyed by the file list too: a release whose files changed (a rebuild in place) is read again.
			const key = `${release.version}:${release.files.join(",")}`;
			let manifest = this.parsed.get(key);
			if (manifest === undefined) {
				const text = await this.store.text(release, "manifest.json");
				manifest = text === null ? null : parseManifest(text, release.version);
				// A failed read is tried again next time; a bad manifest is remembered as bad.
				if (text !== null) this.parsed.set(key, manifest);
			}
			if (manifest) out.push({ release, manifest });
		}
		return out;
	}

	async latest(): Promise<RunnerManifest | null> {
		return (await this.versions())[0]?.manifest ?? null;
	}

	/** An archive named in the manifest of `latest` or an exact version, or its `.sha256` (from the manifest, so it always matches). */
	async file(version: string, name: string): Promise<RunnerFile | null> {
		const all = await this.versions();
		const found = version === "latest" ? all[0] : all.find((v) => v.manifest.version === version);
		if (!found) return null;
		const sidecar = name.endsWith(".sha256");
		const archiveName = sidecar ? name.slice(0, -".sha256".length) : name;
		const entry = found.manifest.files.find((f) => f.name === archiveName);
		if (!entry) return null;
		if (sidecar) return { inline: `${entry.sha256}  ${entry.name}\n`, contentType: "text/plain; charset=utf-8", sha256: entry.sha256 };
		const served = await this.store.serve(found.release, entry.name);
		return served && { ...served, contentType: entry.name.endsWith(".zip") ? "application/zip" : "application/gzip", sha256: entry.sha256 };
	}
}

function parseManifest(text: string, version: string): RunnerManifest | null {
	try {
		const manifest = Manifest.parse(JSON.parse(text));
		return manifest.version === version ? manifest : null;
	} catch {
		return null;
	}
}
