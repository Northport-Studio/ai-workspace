/**
 * The Tools & files tab of the Actions page: the workspace's toolbox (programs with the install scripts that set them up
 * on the runner, and where they are cached) and the named files/ folders actions share. Adding a tool installs it on the
 * runner at once; its install log is kept to show.
 */
import type { ActionToolbox } from "@yard/shared/contract";
import type { ActionTableRow } from "@yard/shared/ui";
import { api, unwrap } from "@yard/web/lib/api.ts";
import { errorText } from "@yard/web/lib/format/nav.ts";
import { bytes } from "./format.ts";

export interface ActionToolboxOptions {
	workspaceId: string;
	canEdit: () => boolean;
	toast: (text: string, tone?: "default" | "error") => void;
}

export interface ToolDraft {
	name: string;
	version: string;
	source: string;
	script: string;
}

export interface FolderDraft {
	path: string;
	holds: string;
	/** How its contents are kept: forever, the last N runs' files, or N days. */
	keep: "all" | "last" | "days";
	count: string;
}

const TOOL_NAME = /^[a-z][a-z0-9_.-]*$/;
const FOLDER = /^files\/[A-Za-z0-9._\-/]+\/?$/;

export class ActionToolboxState {
	toolbox = $state.raw<ActionToolbox | null>(null);
	error = $state<string | null>(null);
	tool = $state<ToolDraft | null>(null);
	/** The install log of the tool just added, with whether it worked. */
	installed = $state<{ ok: boolean; log: string } | null>(null);
	folder = $state<FolderDraft | null>(null);
	saving = $state(false);
	saveError = $state<string | null>(null);

	constructor(private readonly options: ActionToolboxOptions) {}

	get canEdit(): boolean {
		return this.options.canEdit();
	}

	get #ws() {
		return { params: { path: { ws: this.options.workspaceId } } };
	}

	async load(): Promise<void> {
		try {
			this.toolbox = await unwrap(api.GET("/v1/workspaces/{ws}/action-toolbox", this.#ws));
			this.error = null;
		} catch (err) {
			this.error = errorText(err);
		}
	}

	get toolRows(): ActionTableRow[] {
		return (this.toolbox?.tools ?? []).map((tool) => ({
			id: tool.id,
			cells: [
				{ text: tool.name },
				{ text: tool.version ?? "latest", mono: true },
				tool.source ?? "Its install script",
				{ chips: tool.cachedOn.length ? tool.cachedOn.map((c) => ({ label: `Cached on ${c.runnerName}`, tone: "ok" as const })) : [{ label: "Not installed yet", tone: "neutral" as const }] },
			],
		}));
	}

	get folderRows(): ActionTableRow[] {
		return (this.toolbox?.folders ?? []).map((folder) => {
			const keep = folder.keep?.lastN ? `keep last ${folder.keep.lastN}` : folder.keep?.days ? `keep ${folder.keep.days} days` : "kept";
			return {
				id: folder.id,
				cells: [{ text: folder.path, mono: true }, folder.holds ?? "", folder.usedBy.map((use) => use.title).join(", ") || "Nothing yet", folder.bytes === null ? "Not measured" : bytes(folder.bytes), keep],
			};
		});
	}

	addTool(): void {
		this.saveError = null;
		this.installed = null;
		this.tool = { name: "", version: "", source: "", script: "#!/bin/sh\n# Install into $TOOLBOX; $TOOLBOX/bin is on every step's PATH.\n" };
	}

	get toolProblem(): string | null {
		const t = this.tool;
		if (!t) return null;
		if (!TOOL_NAME.test(t.name)) return "A name in lowercase letters, digits, dots and dashes.";
		if (!t.script.trim()) return "The install script is empty.";
		return null;
	}

	async saveTool(): Promise<void> {
		const t = this.tool;
		if (!t || this.toolProblem || this.saving) return;
		this.saving = true;
		this.saveError = null;
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/action-toolbox/tools", { ...this.#ws, body: { name: t.name, script: t.script, ...(t.version.trim() ? { version: t.version.trim() } : {}), ...(t.source.trim() ? { source: t.source.trim() } : {}) } }));
			this.installed = result;
			this.options.toast(result.ok ? `${t.name} installed` : `${t.name} did not install`, result.ok ? "default" : "error");
			await this.load();
		} catch (err) {
			this.saveError = errorText(err);
		} finally {
			this.saving = false;
		}
	}

	closeTool(): void {
		if (this.saving) return;
		this.tool = null;
		this.installed = null;
	}

	async removeTool(id: string): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/workspaces/{ws}/action-toolbox/tools/{id}", { params: { path: { ws: this.options.workspaceId, id } } }));
			await this.load();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}

	addFolder(): void {
		this.saveError = null;
		this.folder = { path: "files/", holds: "", keep: "all", count: "5" };
	}

	get folderProblem(): string | null {
		const f = this.folder;
		if (!f) return null;
		if (!FOLDER.test(f.path) || f.path.replace(/\/$/, "") === "files") return "A folder under files/: files/builds/.";
		if (f.keep !== "all" && !(Number(f.count) >= 1)) return "How many to keep: a number from 1.";
		return null;
	}

	async saveFolder(): Promise<void> {
		const f = this.folder;
		if (!f || this.folderProblem || this.saving) return;
		this.saving = true;
		this.saveError = null;
		const n = Math.round(Number(f.count));
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/action-toolbox/folders", { ...this.#ws, body: { path: f.path, ...(f.holds.trim() ? { holds: f.holds.trim() } : {}), ...(f.keep === "last" ? { keep: { lastN: n } } : f.keep === "days" ? { keep: { days: n } } : {}) } }));
			this.folder = null;
			await this.load();
		} catch (err) {
			this.saveError = errorText(err);
		} finally {
			this.saving = false;
		}
	}

	async removeFolder(id: string): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/workspaces/{ws}/action-toolbox/folders/{id}", { params: { path: { ws: this.options.workspaceId, id } } }));
			await this.load();
		} catch (err) {
			this.options.toast(errorText(err), "error");
		}
	}
}
