import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { API_URL } from "#lib/env.ts";

/** Where the browser loads a workspace file from: the workspace's, or a project's (`container`, its slug). */
export function workspaceFileHref(workspaceId: string, path: string, container?: string | null): string {
	const query = `path=${encodeURIComponent(path)}${container ? `&container=${encodeURIComponent(container)}` : ""}`;
	return `${API_URL}/v1/workspaces/${workspaceId}/file?${query}`;
}

export interface UploadOptions {
	/** Container slug, when the file belongs to a container rather than the workspace. */
	container?: string;
	/** `uploads` for canvas files, `attachments` for files attached to a chat message or a spec request. */
	purpose?: "uploads" | "attachments";
	/** A conversation's id: the file goes to `uploads/messages/<id>/`, for its members. */
	conversation?: string;
	/** 0–1 while the bytes are in flight. */
	onProgress?: (fraction: number) => void;
	/** Cancels the upload while its bytes are in flight. */
	signal?: AbortSignal;
}

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

function put(url: string, file: File, withCredentials: boolean, onProgress?: (fraction: number) => void, signal?: AbortSignal): Promise<void> {
	// XMLHttpRequest, because fetch cannot report upload progress.
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		if (signal?.aborted) return reject(new ApiRequestError(0, "cancelled", "The upload was cancelled."));
		signal?.addEventListener("abort", () => xhr.abort(), { once: true });
		xhr.onabort = () => reject(new ApiRequestError(0, "cancelled", "The upload was cancelled."));
		xhr.open("PUT", url);
		xhr.withCredentials = withCredentials;
		xhr.upload.onprogress = (event) => {
			if (event.lengthComputable) onProgress?.(event.loaded / event.total);
		};
		xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiRequestError(xhr.status, "upload_failed", `The upload failed (${xhr.status}).`)));
		xhr.onerror = () => reject(new ApiRequestError(0, "network", "The upload was interrupted."));
		xhr.send(file);
	});
}

/**
 * Puts a file into a workspace. With a storage bucket the browser uploads
 * straight to it through a signed URL and the runner then pulls the file in;
 * without one the bytes are relayed through the API. Returns the file's path
 * inside the workspace.
 */
export async function uploadFile(workspaceId: string, file: File, options: UploadOptions = {}): Promise<{ path: string; size: number }> {
	if (file.size > MAX_UPLOAD_BYTES) throw new ApiRequestError(413, "too_large", "Files can be at most 200 MB.");
	const ticket = await unwrap(
		api.POST("/v1/workspaces/{ws}/uploads", {
			params: { path: { ws: workspaceId } },
			body: { name: file.name || "file", size: file.size, contentType: file.type || "application/octet-stream", container: options.container, purpose: options.purpose ?? "uploads", conversation: options.conversation },
		}),
	);
	await put(ticket.url, file, ticket.mode === "relay", options.onProgress, options.signal);
	options.onProgress?.(1);
	if (ticket.mode === "relay") return { path: ticket.path, size: file.size };
	return unwrap(api.POST("/v1/workspaces/{ws}/uploads/{id}/complete", { params: { path: { ws: workspaceId, id: ticket.id } } }));
}
