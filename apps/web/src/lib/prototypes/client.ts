/**
 * What the Prototypes app (A44, A45) reads from the API: a project's `.yproto` bundles (the objects index), one file of
 * a bundle, and the prototypes still kept as canvas blocks (the workspace library) with their files. One interface,
 * so the list and the player can be shown in the catalog and tested with a fake.
 */
import type { Library } from "@yard/shared/contract";
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { workspaceFileHref } from "#lib/uploads.ts";

export type PrototypeLibraryEntry = Library["prototypes"][number];
export type ObjectSummaryDto = components["schemas"]["ObjectSummary"];
export type ObjectFileDto = components["schemas"]["ObjectFileContent"];

export interface PrototypesClient {
	/** The project's prototype bundles. */
	bundles(project: string): Promise<ObjectSummaryDto[]>;
	/** One file of a bundle (`prototype.json`, a page, a picture). */
	file(objectId: string, path: string): Promise<ObjectFileDto>;
	/** The prototypes that are still blocks of the project's canvas. The workspace of a project has the project's id. */
	library(project: string): Promise<PrototypeLibraryEntry[]>;
	/** A file of the project's workspace folder, as an address an `<img>` can load (cookies go with it). */
	workspaceFileUrl(project: string, path: string): string;
	/** A text file of the project's workspace folder (a legacy prototype's manifest or page). */
	workspaceText(project: string, path: string): Promise<string>;
}

export const prototypesApi: PrototypesClient = {
	bundles: async (project) => (await unwrap(api.GET("/v1/projects/{project}/objects", { params: { path: { project }, query: { kind: "proto" } } }))).objects,
	file: (id, path) => unwrap(api.GET("/v1/objects/{id}/file", { params: { path: { id }, query: { path } } })),
	library: async (project) => (await unwrap(api.GET("/v1/workspaces/{ws}/library", { params: { path: { ws: project } } }))).prototypes,
	workspaceFileUrl: (project, path) => workspaceFileHref(project, path),
	workspaceText: async (project, path) => {
		const res = await fetch(workspaceFileHref(project, path), { credentials: "include" });
		if (!res.ok) throw new Error(res.status === 404 ? `${path} is not there` : `${path} could not be read (${res.status})`);
		return res.text();
	},
};

/** The folder of a prototype kept as a canvas block, from the picture the library shows of it: `prototypes/<slug>`. */
export function legacyDir(image: string | null | undefined): string | null {
	const match = /^(prototypes\/[a-z0-9][a-z0-9-]{0,62})\//.exec(image ?? "");
	return match ? match[1]! : null;
}

/** A file of a bundle as an address: a picture as a data URL, text as it is. */
export function dataUrl(file: ObjectFileDto, mime: string): string {
	if (file.encoding === "base64") return `data:${mime};base64,${file.content}`;
	return `data:${mime};charset=utf-8,${encodeURIComponent(file.content)}`;
}

const MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg", html: "text/html", htm: "text/html" };

/** The media type of a file by its extension. */
export const mimeOf = (path: string): string => MIME[path.split(".").at(-1)?.toLowerCase() ?? ""] ?? "application/octet-stream";
