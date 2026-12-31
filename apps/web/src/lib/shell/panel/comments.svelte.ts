/**
 * The right panel's Comments tab (plan F39, F50): the comment threads on the page's object, read when the object
 * changes and kept current (`ObjectComments`: answers, Resolve and Reopen, places, attachments), the people `@`
 * offers (the project's members, read once per project), and the "Add from Files" picker its drafts attach from.
 */
import type { CommentThread as Thread } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { ObjectComments, type ObjectCommentsClient, apiObjectCommentsClient } from "#lib/comments/object-comments.svelte.ts";
import type { CommentMember } from "#lib/comments/thread-items.ts";
import { FilePickerState } from "#lib/files/file-picker.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export type CommentThread = Thread;

/** The members of a project, for `@`. */
export type MembersOf = (projectId: string) => Promise<CommentMember[]>;

export const apiMembersOf: MembersOf = async (ws) => {
	const share = await unwrap(api.GET("/v1/workspaces/{ws}/share", { params: { path: { ws } } }));
	return share.members.filter((m) => m.role !== null).map((m) => ({ id: m.userId, name: m.name }));
};

export class PanelComments {
	readonly system: ObjectComments;
	readonly picker = new FilePickerState();
	members = $state.raw<CommentMember[]>([]);
	#membersOf: MembersOf;
	#membersFor: string | null = null;

	constructor(client: ObjectCommentsClient = apiObjectCommentsClient, membersOf: MembersOf = apiMembersOf) {
		this.system = new ObjectComments(client, { toast: (text) => toasts.show(text, "error"), notify: (text) => toasts.show(text) });
		this.#membersOf = membersOf;
	}

	get objectId(): string | null {
		return this.system.ref;
	}
	get threads(): CommentThread[] {
		return this.system.threads;
	}
	get loading(): boolean {
		return this.system.loading;
	}
	get error(): string | null {
		return this.system.error;
	}

	async load(objectId: string | null): Promise<void> {
		await this.system.load(objectId);
		const project = this.system.projectId;
		if (project && project !== this.#membersFor) {
			this.#membersFor = project;
			this.#membersOf(project).then(
				(members) => this.#membersFor === project && (this.members = members),
				() => {},
			);
		}
	}

	/** "From Files" for the draft under `key`: the picker on the object's project; the picked files attach. */
	fromFiles(key: string): void {
		const project = this.system.projectId;
		if (!project) return;
		void this.picker.show(project, { onpick: (files) => this.system.attachPaths(key, files) });
	}
}
