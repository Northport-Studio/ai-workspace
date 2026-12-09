<script lang="ts">
	import { PersonalDataPopover, ResourceChip, type PersonalChoice } from "@yard/shared/ui";

	let { open = true, choice: initial = "ask", draft = false }: { open?: boolean; choice?: PersonalChoice; draft?: boolean } = $props();

	let shown = $state(false);
	let choice = $state<PersonalChoice>("ask");
	let anchor = $state<HTMLElement | null>(null);
	$effect(() => {
		shown = open;
	});
	$effect(() => {
		choice = initial;
	});
</script>

<span bind:this={anchor} class="inline-flex">
	<ResourceChip label="Ann Lee" icon="puzzle" note={choice === "chat" ? "Personal allowed ·" : "2 personal hidden ·"} onopen={() => (shown = !shown)} />
</span>
{#if shown}
	<PersonalDataPopover
		{anchor}
		placement="bottom-start"
		label="Ann Lee (Stripe customer)"
		fields={["Contact.email", "Contact.address"]}
		{choice}
		unavailable={draft ? { chat: "Send a message first: this chat does not exist yet" } : {}}
		onchoose={(next) => (choice = next)}
		onreport={() => (shown = false)}
		onclose={() => (shown = false)}
	/>
{/if}
