/**
 * What a frame's `yard` object reaches, for one view: `call` an action the mod lists under needs (asked about first
 * unless the person just clicked inside the frame), `query` and `watch` entities of a kind it may read, `open` an
 * address in the app, read where a project stands and its pictures (`project`, `image`, with `read: project`), who
 * `me` is and the theme's `tokens`. The API checks the same needs again (`caller`).
 */
import type { FrameApi } from "@yard/shared/ui";
import { FRAME_IMAGE_MAX, FRAME_TOKENS, type FrameMe, type FrameQuery } from "@yard/shared/view";
import { mayRead } from "@yard/shared/mod";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { projectScreenshots } from "#lib/container/project-screenshots.ts";
import { previewKind } from "#lib/files/preview-kind.ts";
import { workspaceFileHref } from "#lib/uploads.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { ViewActions } from "./actions.svelte.ts";
import { AGENT_CATALOG } from "@yard/shared/contract";
import { frameChanges, frameChat, frameProgress } from "./frame-progress.ts";
import { droppedRefs } from "./frame-drop.ts";
import type { FrameTicket } from "./frame-ticket.svelte.ts";

export interface FrameRow {
	id: string;
	kind: string;
	/** Each component's data, by type. */
	components: Record<string, unknown>;
}

export interface FrameApiInput {
	workspaceId: string;
	mod: string;
	needs: () => readonly string[];
	actions: ViewActions;
	me: () => FrameMe | null;
	open: (href: string) => void;
	/** Opens the app's compose sidebar; without it, a frame's `yard.compose` is refused. */
	compose?: NonNullable<FrameApi["compose"]>;
	/** The picker, uploads, the start box and task docs (`yard.pick`, `attachFile`, `start`, `doc`); refused without it. */
	ticket?: FrameTicket;
}

/** `{ "Review.state": ["plan", "work"] }` → `Review.state:plan|work` (the list route's `where`). */
export function whereParam(where: FrameQuery["where"]): string | undefined {
	if (!where) return undefined;
	const parts = Object.entries(where).flatMap(([path, value]) => {
		const values = (Array.isArray(value) ? value : [value]).filter((v) => v !== undefined && v !== null).map(String);
		if (!/^[A-Z][A-Za-z0-9]*\.[A-Za-z0-9_.]+$/.test(path) || values.length === 0) return [];
		return [`${path}:${values.map((v) => v.replace(/[|,]/g, " ")).join("|")}`];
	});
	return parts.length ? parts.join(",") : undefined;
}

const at = (row: FrameRow, path: string): unknown => {
	const [type, ...rest] = path.split(".");
	let value: unknown = row.components[type ?? ""];
	for (const key of rest) value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
	return value;
};

/** `Type.field` ascending, `-Type.field` descending; rows without the field go last. */
export function sortRows(rows: FrameRow[], sort: string | undefined): FrameRow[] {
	if (!sort) return rows;
	const desc = sort.startsWith("-");
	const path = desc ? sort.slice(1) : sort;
	return [...rows].sort((a, b) => {
		const x = at(a, path);
		const y = at(b, path);
		if (x === y) return 0;
		if (x === undefined || x === null) return 1;
		if (y === undefined || y === null) return -1;
		const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
		return desc ? -order : order;
	});
}

/** The theme's token values as the page draws them now, for the frame's `:root`. */
export function themeTokens(): Record<string, string> {
	if (typeof document === "undefined") return {};
	const style = getComputedStyle(document.documentElement);
	const out: Record<string, string> = {};
	for (const name of FRAME_TOKENS) {
		const value = style.getPropertyValue(`--${name}`).trim();
		if (value) out[name] = value;
	}
	return out;
}


const dataUrl = (blob: Blob): Promise<string> =>
	new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(String(reader.result));
		reader.onerror = () => reject(new Error("The picture could not be read."));
		reader.readAsDataURL(blob);
	});

/** The person pressed something inside the frame just now (activation reaches the page from a click in the frame). */
const clicked = (): boolean => typeof navigator !== "undefined" && !!(navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;

export function frameApi(input: FrameApiInput): FrameApi {
	const may = (kind: string) => {
		if (!mayRead(input.mod, input.needs(), kind)) throw new Error(`This mod may not read ${kind}: it does not list read: ${kind} under needs.`);
	};
	/** The ticket host, for a mod that lists `action` under needs (none needed: `null`), and after a click when `click`. */
	const ticket = (action: string | null, click: boolean): Promise<FrameTicket> => {
		if (!input.ticket) return Promise.reject(new Error("This page cannot do that here."));
		if (action && !input.needs().includes(action)) return Promise.reject(new Error(`This mod may not do that: it does not list ${action} under needs.`));
		if (click && !clicked()) return Promise.reject(new Error("That opens only from a click in the frame."));
		return Promise.resolve(input.ticket);
	};
	return {
		call: (action, args) => input.actions.frameCall(action, args, clicked()),
		async query(kind, opts) {
			may(kind);
			const limit = Math.min(Math.max(opts.limit ?? 200, 1), 200);
			const found = await unwrap(api.GET("/v1/workspaces/{ws}/entities", { params: { path: { ws: input.workspaceId }, query: { kind, where: whereParam(opts.where), limit, caller: input.mod } } }));
			const rows: FrameRow[] = found.entities.map((e) => ({ id: e.id, kind: e.kind, components: Object.fromEntries(Object.entries(e.components).map(([type, c]) => [type, c.data])) }));
			return sortRows(rows, opts.sort);
		},
		watch(kind, onchange) {
			may(kind);
			return hub.subscribe(`ws:${input.workspaceId}`, (event) => {
				if (event.name !== "entity.changed") return;
				const changed = (event.payload as { kind?: string } | null)?.kind;
				if (!changed || changed === kind) onchange({ kind });
			});
		},
		open: (href) => {
			if (href.startsWith("/") && !href.startsWith("//")) input.open(href);
		},
		compose: (spec, submit, signal) => {
			if (!input.compose) return Promise.reject(new Error("This page cannot open a sidebar here."));
			// Like a call that changes data unasked: only right after the person pressed something in the frame.
			if (!clicked()) return Promise.reject(new Error("A sidebar opens only from a click in the frame."));
			return input.compose(spec, submit, signal);
		},
		start: (draft) => ticket("core.task.start", true).then((t) => t.start(draft)),
		pick: (opts) => ticket(null, true).then((t) => t.pick(opts)),
		// Only reads what the drop carried: attaching it is a call of its own.
		dropped: async (drop) => droppedRefs(drop),
		// A drop is no click: the upload changes nothing until the frame attaches it (`core.task.attach`, asked about).
		attachFile: (file, name) => ticket("core.task.attach", false).then((t) => t.attachFile(file, name)),
		// Showing a doc the task has needs no click; making one (and linking it) does.
		doc: (task, at, onheight) => ticket("core.task.set", false).then((t) => t.doc(task, at, onheight, clicked())),
		// The box is the app's: what it sends, the person sends there themselves, so showing it needs no click.
		reply: (project, opts, at, onheight) => ticket("core.project.reply", false).then((t) => t.reply(project, opts, at, onheight)),
		async project(id) {
			may("project");
			const project = await unwrap(api.GET("/v1/containers/{id}", { params: { path: { id } } }));
			if (project.workspaceId !== input.workspaceId) throw new Error("That project is not in this workspace.");
			// What it said last and what it changed: either missing (no chat yet, a box away) leaves its part empty.
			const agentName = (provider: string) => AGENT_CATALOG.find((a) => a.provider === provider)?.name ?? provider;
			const chat = unwrap(api.GET("/v1/chats/{id}", { params: { path: { id: project.chatId } } }))
				.then((c) => frameChat(c.messages, agentName))
				.catch(() => []);
			const changes = Promise.all(
				project.repos.slice(0, 4).map((repo) =>
					unwrap(api.GET("/v1/workspaces/{ws}/git/diff-files", { params: { path: { ws: input.workspaceId }, query: { scope: "worktree", container: project.slug, repo: repo.slug, target: `base:${repo.base}` } } }))
						.then((r) => ({ repo: repo.slug, files: r.files }))
						.catch(() => ({ repo: repo.slug, files: [] })),
				),
			).then(frameChanges);
			const [report, files] = await Promise.all([
				project.reportAt
					? unwrap(api.GET("/v1/containers/{id}/report", { params: { path: { id } } })).catch((err: unknown) => {
							if (err instanceof ApiRequestError && err.status === 404) return null;
							throw err;
						})
					: null,
				// The pictures live in the project's directory; while its computer is away there are none to list.
				unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws: input.workspaceId }, query: { scope: "container", container: project.slug } } })).catch(() => null),
			]);
			const state = project.closedAt ? "closed" : project.status === "ready" ? project.agentState : project.status;
			return {
				id: project.id,
				slug: project.slug,
				title: project.title,
				state,
				href: `/c/${project.slug}`,
				progress: frameProgress(project.progress),
				criteria: { done: project.criteria.done, total: project.criteria.total },
				report: report ? { markdown: report.text, updatedAt: report.updatedAt } : null,
				attachments: project.attachments.map((a) => ({ name: a.name, size: a.size, path: a.path, attachedAt: a.attachedAt })),
				screenshots: projectScreenshots(files?.files ?? []).slice(0, 40),
				chat: await chat,
				changes: await changes,
			};
		},
		async image(id, path) {
			may("project");
			if (previewKind(path) !== "image") throw new Error("Only pictures can be shown.");
			const project = await unwrap(api.GET("/v1/containers/{id}", { params: { path: { id } } }));
			if (project.workspaceId !== input.workspaceId) throw new Error("That project is not in this workspace.");
			const res = await fetch(workspaceFileHref(input.workspaceId, path, project.slug), { credentials: "include" });
			if (!res.ok) throw new Error(res.status === 404 ? "That picture is not there anymore." : "The picture could not be loaded.");
			const blob = await res.blob();
			if (blob.size > FRAME_IMAGE_MAX) throw new Error("That picture is too big to show here.");
			if (!blob.type.startsWith("image/") || blob.type === "image/svg+xml") throw new Error("Only pictures can be shown.");
			return dataUrl(blob);
		},
		get me() {
			return input.me();
		},
		tokens: themeTokens,
	};
}
