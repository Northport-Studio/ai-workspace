import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/state/nav.ts";
import { uploadFile } from "#lib/uploads.ts";

interface Options {
	toast: (text: string, tone?: "default" | "error") => void;
	/** The project is read again, so its list of attached files is the server's. */
	refresh: (containerId: string) => Promise<void>;
}

/**
 * Files attached to a running project from its page: the bytes go up as a chat attachment's do, then the project is
 * told (`POST /v1/containers/{id}/attachments`). Its agent reads them at its next step.
 */
export class ProjectAttachments {
	/** How many files are on their way. */
	uploading = $state(0);
	/** The attachment being taken off. */
	removing = $state<string | null>(null);

	constructor(private readonly options: Options) {}

	async attach(project: { id: string; workspaceId: string; slug: string }, files: File[]): Promise<void> {
		if (files.length === 0 || this.uploading) return;
		this.uploading = files.length;
		let added = 0;
		for (const file of files) {
			try {
				const { path } = await uploadFile(project.workspaceId, file, { container: project.slug, purpose: "attachments" });
				await unwrap(api.POST("/v1/containers/{id}/attachments", { params: { path: { id: project.id } }, body: { path, name: file.name || undefined } }));
				added++;
			} catch (err) {
				this.options.toast(`${file.name || "The file"} could not be attached: ${errorText(err)}`, "error");
			}
			this.uploading--;
		}
		this.uploading = 0;
		if (added === 0) return;
		await this.options.refresh(project.id);
		this.options.toast(added === 1 ? "Attached 1 file. The agent reads it at its next step." : `Attached ${added} files. The agent reads them at its next step.`);
	}

	async remove(projectId: string, attachmentId: string): Promise<void> {
		if (this.removing) return;
		this.removing = attachmentId;
		try {
			await unwrap(api.DELETE("/v1/containers/{id}/attachments/{attachmentId}", { params: { path: { id: projectId, attachmentId } } }));
			await this.options.refresh(projectId);
		} catch (err) {
			this.options.toast(`The file could not be removed: ${errorText(err)}`, "error");
		} finally {
			this.removing = null;
		}
	}
}
