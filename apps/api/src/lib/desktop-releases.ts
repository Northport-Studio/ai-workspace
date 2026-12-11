import { RELEASE_FILE, type ReleaseStore, type ServedFile, type StoredRelease } from "./release-store.ts";

/** The installers' published names (`bun run release build desktop`), and the updater's manifest. */
export const DESKTOP_INSTALLERS = ["Yard-macos-arm64.dmg", "Yard-macos-x64.dmg", "Yard-windows-x64.exe", "Yard-linux-x64.AppImage"] as const;
export const DESKTOP_UPDATER_JSON = "latest.json";

/**
 * Yard for desktop's installers and updates, from the release store (lib/release-store.ts): the newest release that
 * holds the updater's `latest.json`. A directory's files are streamed from it; a bucket's or GitHub's are a redirect
 * to a short-lived signed link, so nothing is stored here.
 */
export class DesktopReleases {
	/** `latest.json` by tag: a published release's files are not replaced, so it is read once per release. */
	private updaterText = new Map<string, string>();

	constructor(private readonly store: ReleaseStore | null) {}

	private async updaterJsonText(release: StoredRelease): Promise<string | null> {
		const kept = this.updaterText.get(release.tag);
		if (kept !== undefined) return kept;
		const text = await this.store!.text(release, DESKTOP_UPDATER_JSON);
		if (text) {
			if (this.updaterText.size >= 20) this.updaterText.delete(this.updaterText.keys().next().value!);
			this.updaterText.set(release.tag, text);
		}
		return text;
	}

	/** When a release was published, from its `latest.json` (`pub_date`); null when it does not say. */
	async publishedAt(release: StoredRelease): Promise<string | null> {
		const text = await this.updaterJsonText(release);
		try {
			const date = text ? (JSON.parse(text) as { pub_date?: unknown }).pub_date : null;
			return typeof date === "string" && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : null;
		} catch {
			return null;
		}
	}

	/** The newest release with a desktop build; null when there is none (or no store). */
	async latest(): Promise<StoredRelease | null> {
		return (await this.store?.releases())?.find((r) => r.files.includes(DESKTOP_UPDATER_JSON)) ?? null;
	}

	/** Every installer is in the newest release: what the Register runner dialog may link to. */
	async available(): Promise<boolean> {
		const latest = await this.latest();
		return !!latest && DESKTOP_INSTALLERS.every((n) => latest.files.includes(n));
	}

	/** One file of a release, by its tag (`v1.2.3`); null when there is none. */
	async file(tag: string, name: string): Promise<ServedFile | null> {
		if (!this.store || !RELEASE_FILE.test(name)) return null;
		const release = (await this.store.releases()).find((r) => r.tag === tag);
		return release ? this.store.serve(release, name) : null;
	}

	/**
	 * The updater's `latest.json` of the newest release, with every download pointed at this API (a store's own links
	 * may need access the app does not have, or be bare file names). Null when the release has none.
	 */
	async updaterJson(apiBase: string): Promise<unknown | null> {
		const latest = await this.latest();
		const text = latest && (await this.updaterJsonText(latest));
		if (!latest || !text) return null;
		let manifest: { platforms?: Record<string, { url?: string }> };
		try {
			manifest = JSON.parse(text);
		} catch {
			return null;
		}
		for (const p of Object.values(manifest.platforms ?? {})) {
			const name = p.url ? decodeURIComponent(p.url.split("?")[0]!.split("/").pop() ?? "") : "";
			if (RELEASE_FILE.test(name)) p.url = `${apiBase}/v1/desktop/releases/${latest.tag}/${encodeURIComponent(name)}`;
		}
		return manifest;
	}
}
