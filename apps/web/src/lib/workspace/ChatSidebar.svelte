<script lang="ts">
	import { ChatMessage, Composer, ContextChips } from "@horus/shared/ui";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		/** Width in px, or a CSS length when the sidebar lies over the canvas. */
		width: string;
	}

	let { session, width }: Props = $props();

	const workspace = $derived(session.workspace!);
	const chips = $derived(session.contextBlocks.map((block) => ({ id: block.id, label: session.titleOf(block).slice(0, 22) || "Untitled" })));
	// Sending is an extension point: until an agent is connected the composer only shows what it will be.
	const connected = $derived(session.onsend !== null);
	const model = $derived([workspace.defaultModel, workspace.defaultEffort].filter(Boolean).join(" · ") || "No agent yet");
</script>

<aside aria-label="Chat" class="flex min-h-0 flex-none flex-col bg-surface" style="width:{width}" data-sidebar="right">
	<div class="flex flex-none items-center gap-[8px] border-b border-line-faint px-[12px] py-[10px]">
		<span class="text-[12.5px] font-semibold">Chat</span>
		<span class="min-w-0 truncate rounded-[5px] bg-hover px-[7px] py-[2px] font-mono text-[10.5px] text-fg-3" data-chat-scope>workspace agent · {workspace.name}</span>
	</div>
	<div class="flex min-h-0 flex-1 flex-col gap-[11px] overflow-auto p-[14px]">
		<ChatMessage role="assistant" text={'Workspace agent. Select blocks and use "Create spec" to start a container, or ask me about anything on the canvas.'} />
	</div>
	<div class="flex flex-none flex-col gap-[8px] border-t border-line-faint p-[12px]">
		<ContextChips {chips} emptyText="whole workspace · select blocks to focus" onremove={(id) => session.deselect(id)} />
		<Composer
			value={session.composer}
			placeholder={connected ? "Ask about the workspace or the open container…" : "Agents are connected in a later step"}
			working={false}
			disabled={!connected}
			modelLabel={model}
			attachments={[]}
			oninput={(value) => (session.composer = value)}
			onsend={() => session.send()}
			onstop={() => {}}
			onattach={() => {}}
			onremoveattachment={() => {}}
			onpickmodel={() => {}}
		/>
	</div>
</aside>
