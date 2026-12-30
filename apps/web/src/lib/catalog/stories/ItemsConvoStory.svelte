<script lang="ts">
	import Composer from "#lib/composer/Composer.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import ItemConversationView from "#lib/items/ItemConversation.svelte";
	import ItemNextStep from "#lib/items/ItemNextStep.svelte";
	import ItemRawView from "#lib/items/ItemRaw.svelte";
	import ItemScreens from "#lib/items/ItemScreens.svelte";
	import ItemView from "#lib/items/ItemView.svelte";
	import { EmptyState } from "@yard/shared/ui";
	import { DEMO_PROTOS, DEMO_RAW, demoComposer, demoConversation, demoNextStep, demoPlan } from "../items-convo-demo.ts";
	import { demoItemPage } from "../items-demo.ts";

	interface Props {
		view?: "conversation" | "composer" | "plan" | "next-step" | "screens" | "raw" | "canvas";
		phone?: boolean;
	}

	let { view = "conversation", phone = false }: Props = $props();

	// A catalog story stands in for the page: it makes its demo systems from the args.
	const TABS: Record<string, string> = { conversation: "conversation", composer: "conversation", plan: "plan", "next-step": "plan", screens: "screens", raw: "conversation", canvas: "canvas" };
	const item = $derived(demoItemPage("ready", TABS[view] ?? "conversation"));
	const conv = demoConversation();
	const composer = demoComposer("", false);
	const attached = demoComposer();
	const plan = $derived(demoPlan(() => item.container));
	const next = demoNextStep();
</script>

<div class="frame" class:phone data-items-convo-story={view}>
	{#if view === "composer"}
		<div class="solo">
			<Composer {...composerProps(attached)} placeholder="Reply to Claude, @ to bring in another agent" sources={["upload", "files", "link"]} onSubmit={() => {}} />
		</div>
	{:else}
		<ItemView page={item} plan={view === "plan" || view === "next-step" ? plan : null} rawOpen={view === "raw"} fullHref="#" childHref={() => "#"} ontab={(v) => item.setTab(v)} onclose={() => {}} filesHref="#">
			{#snippet conversation()}
				<ItemConversationView
					entries={conv.stream}
					status={conv.status}
					error={conv.error}
					live={conv.live}
					audience={conv.audience}
					hasAgent={conv.hasAgent}
					agentName="Claude"
					me="u-mia"
					onaudience={(to) => conv.setAudience(to)}
					composer={composerProps(composer)}
					onsend={() => {}}
					{phone}
				/>
			{/snippet}
			{#snippet nextStep()}
				{#if view === "next-step"}<ItemNextStep {next} title="Bulk select in the users table" />{/if}
			{/snippet}
			{#snippet screens()}
				<ItemScreens protos={DEMO_PROTOS} onrefine={() => {}} onimplement={() => {}} />
			{/snippet}
			{#snippet raw()}
				<ItemRawView status="ready" files={DEMO_RAW} onclose={() => {}} />
			{/snippet}
			{#snippet canvas()}
				<EmptyState title="The item's canvas" icon="layout-dashboard">The page embeds the box's canvas (`canvas.ycanvas`) here with its live session; the catalog has none.</EmptyState>
			{/snippet}
		</ItemView>
	{/if}
</div>

<style>
	.frame {
		display: flex;
		flex-direction: column;
		height: 760px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--r-3);
		background: var(--bg);
	}
	.frame.phone {
		width: 390px;
	}
	.solo {
		margin: auto;
		width: min(720px, 100%);
		padding: var(--s4);
	}
</style>
