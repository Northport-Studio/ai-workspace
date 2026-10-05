/**
 * A workspace's logo: taken from a repository's owner on GitHub, uploaded, or made from a picture in the workspace.
 * Pictures are made small here (a 256 px square, WebP) before they are sent, so the API only stores a few KB.
 */
import type { Workspace as WorkspaceDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

/** The longest side of a logo, in pixels. */
const SIZE = 256;

/** A picture as a small square logo: cropped to its centre, scaled down, as a `data:image/webp` (PNG where WebP is not made). */
export async function shrinkImage(source: Blob, size = SIZE): Promise<string> {
	const bitmap = await createImageBitmap(source).catch(() => {
		throw new Error("That file is not a picture this browser can read.");
	});
	const side = Math.min(bitmap.width, bitmap.height);
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = Math.min(size, side);
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("This browser cannot resize pictures.");
	ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const webp = canvas.toDataURL("image/webp", 0.86);
	return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
}

export class WorkspaceLogo {
	busy = $state<"github" | "upload" | "file" | "clear" | null>(null);
	error = $state<string | null>(null);
	/** The workspace's repositories, for "From GitHub". */
	repos = $state.raw<{ id: string; fullName: string }[]>([]);

	constructor(
		readonly workspaceId: string,
		/** The workspace as the API answered after a change. */
		private readonly onchange?: (workspace: WorkspaceDto) => void,
	) {}

	async loadRepos(): Promise<void> {
		try {
			const { repos } = await unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: this.workspaceId } } }));
			this.repos = repos.map((r) => ({ id: r.repo.id, fullName: r.repo.fullName }));
		} catch {
			this.repos = [];
		}
	}

	async #run(kind: NonNullable<WorkspaceLogo["busy"]>, work: () => Promise<WorkspaceDto>): Promise<boolean> {
		if (this.busy) return false;
		this.busy = kind;
		this.error = null;
		try {
			this.onchange?.(await work());
			return true;
		} catch (err) {
			this.error = (err as Error)?.message || "The logo could not be changed.";
			return false;
		} finally {
			this.busy = null;
		}
	}

	fromGithub(repoId: string): Promise<boolean> {
		return this.#run("github", () => unwrap(api.PUT("/v1/workspaces/{ws}/logo", { params: { path: { ws: this.workspaceId } }, body: { source: "github", repoId } })));
	}

	upload(file: File): Promise<boolean> {
		return this.#run("upload", async () => {
			const dataUrl = await shrinkImage(file);
			return unwrap(api.PUT("/v1/workspaces/{ws}/logo", { params: { path: { ws: this.workspaceId } }, body: { source: "upload", dataUrl, ref: file.name.slice(0, 200) } }));
		});
	}

	/** A picture in the workspace (or a project, or a repository's clone), read through the API. */
	fromFile(url: string, path: string): Promise<boolean> {
		return this.#run("file", async () => {
			const res = await fetch(url, { credentials: "include" });
			if (!res.ok) throw new Error(`Could not read ${path.split("/").pop()} (${res.status}).`);
			const dataUrl = await shrinkImage(await res.blob());
			return unwrap(api.PUT("/v1/workspaces/{ws}/logo", { params: { path: { ws: this.workspaceId } }, body: { source: "file", dataUrl, ref: path } }));
		});
	}

	clear(): Promise<boolean> {
		return this.#run("clear", () => unwrap(api.DELETE("/v1/workspaces/{ws}/logo", { params: { path: { ws: this.workspaceId } } })));
	}
}
