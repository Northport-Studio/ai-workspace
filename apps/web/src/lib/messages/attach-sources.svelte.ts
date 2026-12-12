/**
 * Where the `+` of a message's composer attaches from, besides this computer: a workspace file (uploads/, canvas
 * notes, docs), a file of a project's checkout, a canvas block (sent as a card: its reference on a line of its own),
 * and a screenshot of an app running in a project. Each opens one list to pick from; a picked file is copied into the
 * message as an upload is, a block goes into the text, an app's page is captured in its box and attached.
 */
import { writeReference } from "@yard/shared/doc";
import type { AttachItem } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";
import type { CodeRoot } from "#lib/code/roots.ts";
import { errorText } from "#lib/format/nav.ts";

export type AttachMode = "workspace" | "project" | "block" | "app";

export interface AttachProject {
	id: string;
	slug: string;
	title: string;
}

export interface AttachSourcesHost {
	workspaceId: string;
	/** The open projects. */
	projects: () => readonly AttachProject[];
	/** Copies a file into the message being written. */
	attach: (root: CodeRoot, path: string, name: string) => Promise<boolean>;
	/** Adds text to the message being written, on its own line. */
	insert: (text: string) => void;
}

const TITLES: Record<AttachMode, string> = { workspace: "your message · workspace files", project: "your message · a project's file", block: "your message · a canvas block", app: "your message · an app's page" };
const hidden = (path: string) => path.startsWith(".") || path.includes("/.") || path.includes("node_modules/");

export class MessageAttachSources {
	mode = $state<AttachMode | null>(null);
	/** In `project`: the project whose files are listed (none yet: the projects are). */
	project = $state<AttachProject | null>(null);
	items = $state.raw<AttachItem[]>([]);
	loading = $state(false);
	error = $state<string | null>(null);
	busyKey = $state<string | null>(null);
	#apps = new Map<string, { slug: string; url: string; name: string }>();
	#blocks = new Map<string, string>();

	constructor(readonly host: AttachSourcesHost) {}

	get title(): string {
		return this.mode ? (this.project && this.mode === "project" ? `your message · ${this.project.title}` : TITLES[this.mode]) : "";
	}

	open(mode: AttachMode): void {
		this.mode = mode;
		this.project = null;
		this.items = [];
		this.error = null;
		this.busyKey = null;
		void this.#load();
	}

	close(): void {
		this.mode = null;
		this.project = null;
	}

	async #load(): Promise<void> {
		const mode = this.mode;
		const project = this.project;
		this.loading = true;
		try {
			const items = await this.#read(mode, project);
			if (this.mode === mode && this.project === project) this.items = items;
		} catch (err) {
			if (this.mode === mode) this.error = errorText(err);
		} finally {
			if (this.mode === mode) this.loading = false;
		}
	}

	async #read(mode: AttachMode | null, project: AttachProject | null): Promise<AttachItem[]> {
		const ws = this.host.workspaceId;
		if (mode === "workspace") {
			const { files } = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "workspace" } } }));
			return files.filter((path) => !hidden(path)).slice(0, 2000).map((path) => fileItem(`file:${path}`, path));
		}
		if (mode === "project" && !project) return this.host.projects().map((p) => ({ key: `project:${p.id}`, title: p.title || p.slug, label: "Project", icon: "layers" }));
		if (mode === "project" && project) {
			const { files } = await unwrap(api.GET("/v1/workspaces/{ws}/fs/files", { params: { path: { ws }, query: { scope: "container", container: project.slug } } }));
			return files.filter((path) => !hidden(path)).slice(0, 2000).map((path) => fileItem(`pfile:${path}`, path));
		}
		if (mode === "block") {
			const { results } = await unwrap(api.GET("/v1/workspaces/{ws}/entities/search", { params: { path: { ws }, query: { q: "", kinds: "block", limit: 100 } } }));
			this.#blocks = new Map(results.map((hit) => [hit.ref, hit.title]));
			return results.map((hit) => ({ key: hit.ref, title: hit.title || "Block", label: "Block", icon: "square-dashed" }));
		}
		if (mode === "app") {
			this.#apps.clear();
			const all = await Promise.all(
				this.host.projects().map(async (p) => {
					const { apps } = await unwrap(api.GET("/v1/containers/{id}/apps", { params: { path: { id: p.id } } })).catch(() => ({ apps: [] }));
					return apps.flatMap((app) => {
						const url = app.instance?.state === "running" ? app.instance.urls[0]?.url : undefined;
						if (!url) return [];
						const key = `app:${p.id}:${app.repo}:${app.name}`;
						this.#apps.set(key, { slug: p.slug, url, name: app.name });
						return [{ key, title: `${app.name} · ${p.title || p.slug}`, label: url.replace(/^https?:\/\//, ""), icon: "monitor" as const, group: p.title || p.slug }];
					});
				}),
			);
			return all.flat();
		}
		return [];
	}

	/** What a pick does: opens a project's files, attaches a file, inserts a block, or captures an app's page. */
	async pick(item: AttachItem): Promise<void> {
		if (this.busyKey) return;
		if (item.key.startsWith("project:")) {
			this.project = this.host.projects().find((p) => `project:${p.id}` === item.key) ?? null;
			this.items = [];
			void this.#load();
			return;
		}
		this.busyKey = item.key;
		this.error = null;
		try {
			if (item.key.startsWith("file:")) {
				if (await this.host.attach({ scope: "workspace" }, item.key.slice(5), item.title)) this.close();
			} else if (item.key.startsWith("pfile:") && this.project) {
				if (await this.host.attach({ scope: "container", container: this.project.slug }, item.key.slice(6), item.title)) this.close();
			} else if (item.key.startsWith("block:")) {
				const insert = writeReference({ kind: "block", target: item.key.slice(6), title: (this.#blocks.get(item.key) || item.title).replace(/[[\]()]/g, "") });
				if (insert) this.host.insert(insert);
				this.close();
			} else if (item.key.startsWith("app:")) {
				const app = this.#apps.get(item.key);
				if (!app) return;
				const shot = await unwrap(api.POST("/v1/workspaces/{ws}/screenshots", { params: { path: { ws: this.host.workspaceId } }, body: { container: app.slug, mode: "url", url: app.url, width: 1440, height: 900, fullPage: false, addToCanvas: false } }));
				if (await this.host.attach({ scope: "container", container: app.slug }, shot.path, `${app.name}-${shot.path.split("/").pop()}`)) this.close();
			}
		} catch (err) {
			this.error = errorText(err);
		} finally {
			this.busyKey = null;
		}
	}
}

const fileItem = (key: string, path: string): AttachItem => {
	const at = path.lastIndexOf("/");
	return { key, title: path.slice(at + 1), label: at > 0 ? path.slice(0, at) : "File", icon: /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(path) ? "image" : "file" };
};
