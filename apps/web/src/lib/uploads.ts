import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { desktopInfo } from "#lib/desktop.ts";
import { API_URL } from "#lib/env.ts";
import { localRunnerProven } from "#lib/realtime/local-direct.ts";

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
}

export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

function put(url: string, file: File, withCredentials: boolean, onProgress?: (fraction: number) => void, headers: Record<string, string> = {}): Promise<void> {
	// XMLHttpRequest, because fetch cannot report upload progress.
	return new Promise((resolve, reject) => {
		const xhr = new XMLHttpRequest();
		xhr.open("PUT", url);
		xhr.withCredentials = withCredentials;
		for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
		xhr.upload.onprogress = (event) => {
			if (event.lengthComputable) onProgress?.(event.loaded / event.total);
		};
		xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiRequestError(xhr.status, "upload_failed", `The upload failed (${xhr.status}).`)));
		xhr.onerror = () => reject(new ApiRequestError(0, "network", "The upload was interrupted."));
		xhr.send(file);
	});
}

/** A local upload that failed keeps this workspace on the usual path for five minutes. */
const RETRY_LOCAL_AFTER_MS = 5 * 60_000;
const localOffUntil = new Map<string, number>();

/** Yard for desktop: the bytes to this computer's runner on its loopback listener, once it proved it holds the device key. */
async function putLocal(base: string, ticket: { path: string; ticket?: string; deviceKey?: string }, file: File, onProgress?: (fraction: number) => void): Promise<boolean> {
	if (!ticket.ticket || !ticket.deviceKey || !(await localRunnerProven(base, ticket.deviceKey))) return false;
	return put(`${base}/files?path=${encodeURIComponent(ticket.path)}`, file, false, onProgress, { authorization: `Yard-Ticket ${ticket.ticket}` }).then(
		() => true,
		() => false,
	);
}

/**
 * Puts a file into a workspace. With a storage bucket the browser uploads
 * straight to it through a signed URL and the runner then pulls the file in;
 * without one the bytes are relayed through the API. In Yard for desktop, a
 * workspace on this computer's own runner takes them on its loopback listener
 * (local direct), with the relay as the fallback. Returns the file's path
 * inside the workspace.
 */
export async function uploadFile(workspaceId: string, file: File, options: UploadOptions = {}): Promise<{ path: string; size: number }> {
	if (file.size > MAX_UPLOAD_BYTES) throw new ApiRequestError(413, "too_large", "Files can be at most 200 MB.");
	const base = (localOffUntil.get(workspaceId) ?? 0) > Date.now() ? null : ((await desktopInfo())?.localDirect ?? null);
	const ticket = await unwrap(
		api.POST("/v1/workspaces/{ws}/uploads", {
			params: { path: { ws: workspaceId } },
			body: { name: file.name || "file", size: file.size, contentType: file.type || "application/octet-stream", container: options.container, purpose: options.purpose ?? "uploads", conversation: options.conversation, ...(base ? { local: true } : {}) },
		}),
	);
	if (ticket.mode === "local") {
		if (base && (await putLocal(base, ticket, file, options.onProgress))) {
			options.onProgress?.(1);
			return unwrap(api.POST("/v1/workspaces/{ws}/uploads/{id}/complete", { params: { path: { ws: workspaceId, id: ticket.id } } }));
		}
		// Not reached, not proved or cut off: the same upload goes through the relay (`url`) instead.
		localOffUntil.set(workspaceId, Date.now() + RETRY_LOCAL_AFTER_MS);
		options.onProgress?.(0);
	}
	await put(ticket.url, file, ticket.mode !== "bucket", options.onProgress);
	options.onProgress?.(1);
	if (ticket.mode !== "bucket") return { path: ticket.path, size: file.size };
	return unwrap(api.POST("/v1/workspaces/{ws}/uploads/{id}/complete", { params: { path: { ws: workspaceId, id: ticket.id } } }));
}
