/**
 * The files people uploaded to a project (its `uploads/` folder), for the Context tab: the list, uploads in flight
 * with their progress, and removing one. Created per project page.
 */
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";
import { uploadFile } from "#lib/uploads.ts";

export interface UploadingFile {
	id: string;
	name: string;
	progress: number;
}

/** `uploads/1a2b3c4d-plan.pdf` reads as `plan.pdf`: the prefix only keeps names apart. */
export const uploadName = (path: string): string => path.replace(/^uploads\//, "").replace(/^[a-z0-9]{8}-/, "");

export class ProjectUploads {
	files = $state.raw<string[]>([]);
	uploading = $state.raw<UploadingFile[]>([]);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The path being removed. */
	removing = $state<string | null>(null);

	#seq = 0;

	constructor(
		readonly workspaceId: string,
		readonly slug: string,
		private readonly toast: (text: string, tone?: "default" | "error") => void,
	) {}

	async load(): Promise<void> {
		try {
			const { files } = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: this.workspaceId }, query: { scope: "container", container: this.slug } } }));
			this.files = files.filter((path) => path.startsWith("uploads/")).sort();
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Uploads each file into the project's `uploads/`, then reads the list again. */
	async upload(list: File[]): Promise<void> {
		await Promise.all(
			list.map(async (file) => {
				const id = `u${++this.#seq}`;
				this.uploading = [...this.uploading, { id, name: file.name || "file", progress: 0 }];
				try {
					await uploadFile(this.workspaceId, file, {
						container: this.slug,
						purpose: "uploads",
						onProgress: (progress) => (this.uploading = this.uploading.map((item) => (item.id === id ? { ...item, progress } : item))),
					});
				} catch (err) {
					this.toast(`${file.name || "The file"} could not be uploaded. ${errorText(err)}`.trim(), "error");
				} finally {
					this.uploading = this.uploading.filter((item) => item.id !== id);
				}
			}),
		);
		await this.load();
	}

	async remove(path: string): Promise<void> {
		this.removing = path;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/fs/remove", { params: { path: { ws: this.workspaceId }, query: { scope: "container", container: this.slug } }, body: { paths: [path] } }));
			this.files = this.files.filter((file) => file !== path);
			this.toast(`Removed ${uploadName(path)}`);
		} catch (err) {
			this.toast(`${uploadName(path)} could not be removed. ${errorText(err)}`.trim(), "error");
		} finally {
			this.removing = null;
		}
	}
}
