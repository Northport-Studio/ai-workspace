<script lang="ts">
	/*
	 * The mod editor's left pane (plan O33): "Make it with AI", the mod's chat with the agent as `.p-msg` rows, and the
	 * shared composer at the foot. Stateless: the page hands in the lines and the composer's props; sending is a callback.
	 */
	import type { ComponentProps } from "svelte";
	import { Icon, Spinner } from "@yard/shared/ui";
	import { renderMarkdown } from "#lib/chat/markdown.ts";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerModel } from "#lib/composer/sources.svelte.ts";
	import type { ModChatLine } from "./mod-chat.svelte.ts";

	interface Props {
		lines: ModChatLine[];
		/** `composerProps(state)` of the chat's composer. */
		composer: Omit<ComponentProps<typeof Composer>, "onSubmit">;
		loading?: boolean;
		error?: string | null;
		/** The agent is writing. */
		working?: boolean;
		/** No project yet: the first message makes the mod's chat. */
		fresh?: boolean;
		onsend: () => void;
	}

	let { lines, composer, loading = false, error = null, working = false, fresh = false, onsend }: Props = $props();
</script>

<section class="mod-chat" aria-label="Make it with AI" data-mod-editor-chat>
	<div class="mod-chat-head"><Icon name="bot" class="p-i" /><b>Make it with AI</b>{#if working}<span class="p-c3 p-sm">writing…</span>{/if}</div>
	<div class="mod-chat-body" role="log" aria-live="polite">
		{#if loading}
			<div class="mod-chat-wait"><Spinner size={14} /></div>
		{:else if error}
			<p class="p-banner danger" role="alert">{error}</p>
		{:else if !lines.length}
			<p class="p-c3 p-sm mod-chat-hint">{fresh ? "Say what the mod should do or change. The agent writes it, checks it and sends a draft; you review it here." : "Nothing said yet. Ask for a change: each one comes back as a draft to review."}</p>
		{/if}
		{#each lines as line (line.id)}
			<div class={["p-msg", line.who === "me" && "mine"]} data-mod-chat-line={line.who}>
				<span class={["p-avatar sm", line.who === "agent" && "agent"]} aria-hidden="true">{line.who === "agent" ? "AI" : line.name.slice(0, 2)}</span>
				<div class="p-msg-body">
					<div class="p-msg-meta"><b>{line.who === "me" ? "You" : line.name}</b></div>
					{#if line.who === "agent"}
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- renderMarkdown escapes the text -->
						<div class="mod-chat-md">{@html renderMarkdown(line.text)}</div>
					{:else}
						<p>{line.text}</p>
					{/if}
				</div>
			</div>
		{/each}
	</div>
	<Composer {...composer} placeholder="Change the mod…" label="Ask the agent" sources={["upload"]} model={composer.model ?? composerModel().props} compact onSubmit={onsend} class="mod-chat-composer" />
</section>

<style>
	.mod-chat {
		display: flex;
		flex-direction: column;
		min-height: 0;
		height: 100%;
		background: var(--bg);
	}
	.mod-chat-head {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 36px;
		padding: 0 12px;
		border-bottom: 1px solid var(--line);
		flex: none;
	}
	.mod-chat-head b {
		font-weight: 600;
	}
	.mod-chat-body {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.mod-chat-wait {
		display: flex;
		justify-content: center;
		padding: var(--s5);
	}
	.mod-chat-hint {
		margin: 0;
	}
	.mod-chat-md :global(p) {
		margin: 0 0 6px;
	}
	.mod-chat-md :global(pre) {
		overflow: auto;
		font-size: var(--text-sm);
	}
	.mod-chat :global(.mod-chat-composer) {
		margin: 0 10px 10px;
		flex: none;
	}
</style>
