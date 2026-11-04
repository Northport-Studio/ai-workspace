import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

/** One thing directly in a project's directory that can be taken out: a file, or a folder with everything in it. */
export interface TakeEntry {
	/** Path under the project's directory: a name, no slashes. */
	path: string;
	dir: boolean;
	/** Files it stands for (1 for a file). */
	files: number;
}

/** At most this many taken files are put on the workspace canvas in one go; the rest are left in the Files view. */
export const MAX_ON_CANVAS = 24;

/** What belongs to the project itself and stays with it: its spec, its canvas and Yard's own bookkeeping. */
const OWN = new Set(["spec.md", "canvas", ".yard"]);

/** Groups a project's file list by what is directly in its directory, leaving out what is the project's own. */
export function takeEntries(files: string[]): TakeEntry[] {
	const entries = new Map<string, TakeEntry>();
	for (const file of files) {
		const slash = file.indexOf("/");
		const top = slash < 0 ? file : file.slice(0, slash);
		if (!top || OWN.has(top)) continue;
		const entry = entries.get(top);
		if (entry) entry.files++;
		else entries.set(top, { path: top, dir: slash >= 0, files: 1 });
	}
	return [...entries.values()].sort((a, b) => Number(b.dir) - Number(a.dir) || a.path.localeCompare(b.path));
}

/**
 * "Take files into the workspace…": what a project made besides its spec and
 * canvas, and copying or moving the chosen ones into the workspace's
 * `uploads/<project>` directory. One per open dialog.
 */
export class TakeFilesState {
	entries = $state.raw<TakeEntry[]>([]);
	loading = $state(true);
	/** Why the list could not be read, or why the last transfer stopped. */
	error = $state<string | null>(null);
	/** Paths of the ticked entries. */
	picked = $state.raw<ReadonlySet<string>>(new Set());
	/** Move instead of copy: the files leave the project. */
	move = $state(false);
	/** Put the taken files on the workspace canvas too. On unless it is turned off. */
	toCanvas = $state(true);
	busy = $state(false);
	/** Set once the transfer has finished: where each entry went in the workspace, and whether it is a single file. */
	taken = $state.raw<{ path: string; dir: boolean; files: number }[] | null>(null);

	readonly dir: string;

	constructor(
		readonly workspaceId: string,
		readonly slug: string,
	) {
		this.dir = `uploads/${slug}`;
	}

	get count(): number {
		return this.entries.filter((entry) => this.picked.has(entry.path)).length;
	}

	get fileCount(): number {
		return this.entries.filter((entry) => this.picked.has(entry.path)).reduce((sum, entry) => sum + entry.files, 0);
	}

	get allPicked(): boolean {
		return this.entries.length > 0 && this.count === this.entries.length;
	}

	async load(): Promise<void> {
		this.loading = true;
		this.error = null;
		try {
			const { files } = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.workspaceId }, query: { scope: "container", container: this.slug } } }));
			this.entries = takeEntries(files);
			this.picked = new Set(this.entries.map((entry) => entry.path));
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loading = false;
		}
	}

	toggle(path: string): void {
		const next = new Set(this.picked);
		if (!next.delete(path)) next.add(path);
		this.picked = next;
	}

	toggleAll(): void {
		this.picked = this.allPicked ? new Set() : new Set(this.entries.map((entry) => entry.path));
	}

	/** Copies (or moves) the ticked entries, one after the other. Resolves to whether all of them made it. */
	async run(): Promise<boolean> {
		const wanted = this.entries.filter((entry) => this.picked.has(entry.path));
		if (wanted.length === 0 || this.busy) return false;
		this.busy = true;
		this.error = null;
		const taken: { path: string; dir: boolean; files: number }[] = [];
		try {
			for (const entry of wanted) {
				const result = await unwrap(
					api.POST("/v1/workspaces/{ws}/fs/transfer", {
						params: { path: { ws: this.workspaceId } },
						body: { from: { scope: "container", container: this.slug, path: entry.path }, to: { scope: "workspace" }, dir: this.dir, move: this.move },
					}),
				);
				taken.push({ path: result.path, dir: entry.dir, files: result.files });
			}
			this.taken = taken;
			return true;
		} catch (err) {
			// What made it before the failure is in the workspace; the list says what is still in the project.
			this.error = `${taken.length > 0 ? `${taken.length} of ${wanted.length} were taken, then: ` : ""}${errorText(err)}`;
			if (this.move && taken.length > 0) await this.load();
			return false;
		} finally {
			this.busy = false;
		}
	}

	/**
	 * The files that were taken, as paths in the workspace: single files as they are, and the files inside a
	 * taken folder (read from the workspace's listing). At most `MAX_ON_CANVAS`; `left` says how many more there were.
	 */
	async takenFiles(): Promise<{ paths: string[]; left: number }> {
		const taken = this.taken ?? [];
		const paths = taken.filter((item) => !item.dir).map((item) => item.path);
		const folders = taken.filter((item) => item.dir);
		if (folders.length) {
			try {
				const { files } = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.workspaceId }, query: { scope: "workspace" } } }));
				for (const folder of folders) paths.push(...files.filter((file) => file.startsWith(`${folder.path}/`)).sort());
			} catch {
				// The folders are where the toast says; their files just do not go on the canvas.
			}
		}
		return { paths: paths.slice(0, MAX_ON_CANVAS), left: Math.max(0, paths.length - MAX_ON_CANVAS) };
	}
}
