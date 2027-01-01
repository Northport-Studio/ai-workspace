/**
 * The item's Raw view (step W19, ⌥R): the text of its bundle as it is on disk, `item.md` and `.meta/item.json` of
 * `.yard/items/<name>.item`. Read-only here; editing the files is the Files app's. The reading is injected.
 */
import { BUNDLE_KINDS, META_DIR } from "@yard/shared/objects";

export interface RawFile {
	path: string;
	text: string;
}

export interface ItemRawDeps {
	read(workspaceId: string, path: string): Promise<string | null>;
}

/** The files of an item's bundle the Raw view shows, in order. */
export function rawPaths(bundlePath: string): string[] {
	const dir = bundlePath.replace(/\/+$/, "");
	return [`${dir}/${BUNDLE_KINDS.item.main}`, `${dir}/${META_DIR}/item.json`];
}

export class ItemRaw {
	open = $state(false);
	status = $state<"idle" | "loading" | "ready" | "error">("idle");
	files = $state.raw<RawFile[]>([]);
	error = $state<string | null>(null);
	#loaded: string | null = null;

	constructor(
		private readonly deps: ItemRawDeps,
		private readonly target: () => { workspaceId: string; bundlePath: string } | null,
	) {}

	/** The bundle is known: Raw can be opened. */
	get available(): boolean {
		return !!this.target();
	}

	toggle(on = !this.open): void {
		this.open = on && this.available;
		if (this.open) void this.load();
	}

	async load(force = false): Promise<void> {
		const t = this.target();
		if (!t) return;
		const key = `${t.workspaceId}:${t.bundlePath}`;
		if (!force && this.#loaded === key && this.status === "ready") return;
		this.status = "loading";
		this.error = null;
		try {
			const read = await Promise.all(rawPaths(t.bundlePath).map(async (path) => ({ path, text: await this.deps.read(t.workspaceId, path).catch(() => null) })));
			this.files = read.filter((f): f is RawFile => f.text !== null);
			this.status = "ready";
			this.#loaded = key;
		} catch (err) {
			this.error = err instanceof Error ? err.message : "The files could not be read.";
			this.status = "error";
		}
	}
}
