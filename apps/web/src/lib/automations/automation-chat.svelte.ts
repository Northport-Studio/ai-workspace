/**
 * The chat beside an automation: the newest one attached to it, in the same view as any agent chat (`AgentDm`). Shown
 * first while the draft is still empty, since the chat is where its agent says what it is doing. Made by the page.
 */
import type { AgentChatRow } from "@yard/shared/contract";
import { agentChatsApi } from "#lib/runs/agent-chats.svelte.ts";
import { AgentDmSystem, type AgentDmDeps } from "#lib/chat-web/agent-dm.svelte.ts";
import { uploadFile } from "#lib/uploads.ts";

export interface AutomationChatDeps extends Pick<AgentDmDeps, "me" | "projects" | "notify" | "choice"> {
	org: () => { id: string; slug: string } | null;
	goto: (href: string) => void;
}

export class AutomationChat {
	readonly dm: AgentDmSystem;
	/** The chat is in view, not the overview. */
	open = $state(false);
	/** The automation whose chat this is, and that automation's object id in its chat. */
	of = $state<string | null>(null);
	within = $state<string | null>(null);

	constructor(private readonly deps: AutomationChatDeps) {
		const base = () => `/${deps.org()?.slug ?? ""}/chat`;
		this.dm = new AgentDmSystem({
			me: deps.me,
			projects: deps.projects,
			notify: deps.notify,
			choice: deps.choice,
			org: () => deps.org()?.id ?? null,
			slug: () => deps.org()?.slug ?? null,
			href: (id) => `${base()}/agent/${id}`,
			home: base,
			goto: deps.goto,
			upload: (file, onProgress): Promise<{ path: string; size: number }> => {
				const project = this.dm.projectId;
				return project ? uploadFile(project, file, { purpose: "attachments", onProgress }) : Promise.reject(new Error("The chat is not open yet."));
			},
		});
	}

	/** The automation selected, or none. `empty`: nothing is written in it yet. */
	async show(ref: { id: string; empty: boolean } | null): Promise<void> {
		if (ref?.id === this.of && (this.within || !ref)) return;
		if (ref?.id !== this.of) {
			this.of = ref?.id ?? null;
			this.within = null;
			this.open = !!ref?.empty;
		}
		const org = this.deps.org();
		if (!ref || !org) return;
		const rows: AgentChatRow[] = await agentChatsApi.list(org.id, { automation: ref.id, limit: 5 }).catch(() => []);
		const chat = rows.find((c) => c.mine) ?? rows[0];
		if (this.of !== ref.id || !chat) return;
		await this.dm.open(chat.id);
		if (this.of === ref.id) this.within = chat.attached.find((a) => a.kind === "automation" && a.id === ref.id)?.objectId ?? null;
	}

	dispose(): void {
		this.dm.dispose();
	}
}
