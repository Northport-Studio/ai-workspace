/*
 * The projects a prototype is in: made from a spec or a project block linked to it on the canvas, or linking it
 * themselves (`Container.links`). One rule for its page (the project strip, the breadcrumb, where it stands, where it
 * is used) and for the sidebar's marks. Plain logic, so it can be tested on its own.
 */
import { specLinks } from "@yard/shared/canvas";
import type { CanvasProject } from "#lib/canvas/host.ts";

/** What the lookup reads of a canvas: its connectors, its blocks by id, and the workspace's projects. */
export interface ProjectsCanvas {
	connectors: readonly { from: string; to: string }[];
	byId: ReadonlyMap<string, { type: string; containerId?: string | null }>;
	projects: readonly CanvasProject[];
}

/** The projects the prototype `blockId` is in, each once: the open ones first, then the done ones, each in canvas order. */
export function prototypeProjects(canvas: ProjectsCanvas, blockId: string): CanvasProject[] {
	const linked = specLinks(canvas.connectors, blockId).flatMap((id) => canvas.byId.get(id) ?? []);
	const ids = new Set(linked.flatMap((b) => ((b.type === "spec" || b.type === "container") && b.containerId ? [b.containerId] : [])));
	const projects = canvas.projects.filter((p) => ids.has(p.id) || p.links.includes(blockId));
	return [...projects.filter((p) => p.state === "active"), ...projects.filter((p) => p.state !== "active")];
}

/** The project a prototype's page names first: the first open one, else the first done one. */
export const primaryProject = (projects: readonly CanvasProject[]): CanvasProject | null => projects[0] ?? null;
