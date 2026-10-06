import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { directSession } from "#lib/realtime/direct-session.svelte.ts";

/** Without a bucket, a private workspace's file goes to its runner over the direct session, never through the API. */
const PRIVATE_RELAY_MAX_BYTES = 25 * 1024 * 1024;

async function toBase64(file: Blob): Promise<string> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary);
}

export interface UploadOptions {
	/** Container slug, when the file belongs to a container rather than the workspace. */
	container?: string;
	/** `uploads` for canvas files, `attachments` for files attached to a chat message or a spec request. */
	purpose?: "uploads" | "attachments";
	/** 0–1 while the bytes are in flight. */
	onProgress?: (fraction: number) => void;
}

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

function put(url: string, file: File, withCredentials: boolean, onProgress?: (fraction: number) => void): Promise<void> {
	// XMLHttpRequest, because fetch cannot report upload progress.
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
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
			body: { name: file.name || "file", size: file.size, contentType: file.type || "application/octet-stream", container: options.container, purpose: options.purpose ?? "uploads" },
		}),
	);
	const direct = directSession(workspaceId);
	if (direct && ticket.mode === "relay") {
		if (file.size > PRIVATE_RELAY_MAX_BYTES) throw new ApiRequestError(413, "too_large", "Without a storage bucket, files can be at most 25 MB.");
		const root = options.container ? { workspaceId, scope: "container", container: options.container } : { workspaceId, scope: "workspace" };
		const written = await direct.call<{ size: number }>("fs.write", { root, path: ticket.path, content: await toBase64(file), encoding: "base64" }, 120_000);
		options.onProgress?.(1);
		return { path: ticket.path, size: written.size };
	}
	await put(ticket.url, file, ticket.mode === "relay", options.onProgress);
	options.onProgress?.(1);
	if (ticket.mode === "relay") return { path: ticket.path, size: file.size };
	return unwrap(api.POST("/v1/workspaces/{ws}/uploads/{id}/complete", { params: { path: { ws: workspaceId, id: ticket.id } } }));
}
