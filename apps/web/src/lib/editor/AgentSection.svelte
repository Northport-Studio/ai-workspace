<script lang="ts">
	import { AvatarStack, Button, Icon, Spinner } from "@yard/shared/ui";
	import type { AgentSectionView } from "./agent-section.ts";

	interface Props {
		view: AgentSectionView;
		/** The person tried to type in the section while the agent works there: ask before taking it. */
		asking?: boolean;
		/** "Edit anyway": this person goes ahead in the section for this run of the agent's work. */
		ongoahead?: () => void;
		/** "Wait": the typed text is dropped and the section is left to the agent. */
		onwait?: () => void;
	}

	let { view, asking = false, ongoahead, onwait }: Props = $props();

	const where = $derived(view.agent?.mark.section === null ? "this doc" : view.section.title ? `“${view.section.title}”` : "this part");
</script>

<!-- A live doc's section marker (plan A30): an agent editing it, and who else is in it. -->
{#if view.agent || view.people.length}
	<div class={view.agent ? "p-alert info" : "p-alert"} role="status" data-agent-section={view.section.id}>
		{#if view.agent}
			<Spinner size={14} tone="accent" />
		{:else}
			<Icon name="users" size={14} class="p-i" />
		{/if}
		<div class="p-alert-body">
			<div class="flex items-center gap-2">
				{#if view.agent}
					<span class="p-alert-title min-w-0 flex-1 truncate">{view.agent.mark.agent} is editing {where}</span>
				{:else}
					<span class="p-alert-text min-w-0 flex-1 truncate">{view.people.join(", ")} {view.people.length === 1 ? "is" : "are"} here</span>
				{/if}
				{#if view.agent && view.people.length}
					<AvatarStack people={view.people.map((name) => ({ id: name, name }))} size={18} />
				{/if}
			</div>
			{#if asking && view.agent}
				<div class="p-alert-text">Your changes and the agent's could cross. Edit anyway?</div>
				<div class="p-alert-actions">
					<Button size="xs" variant="ghost" onclick={() => onwait?.()}>Wait</Button>
					<Button size="xs" onclick={() => ongoahead?.()}>Edit anyway</Button>
				</div>
			{/if}
		</div>
	</div>
{/if}
