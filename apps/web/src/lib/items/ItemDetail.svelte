<script lang="ts">
	/*
	 * An item with everything its views need (W9–W19): `ItemView` over the systems of `item-detail.svelte.ts`, the same
	 * for the item's page and the list's split detail. Start work, the conversation (with the agent's name and model,
	 * Link object and a phone's photos), the Plan tab, the next step bar, Outputs, follow-ups, Raw (⌥R), Screens, the
	 * Canvas tab and the mods' tabs; the ⋯ menu's Copy link, Open worktree in editor, Hand to another agent, Move to
	 * project and Stop the agent. The route makes the system and keeps the tab in its address, or not.
	 */
	import type { ComponentProps } from "svelte";
	import { goto } from "$app/navigation";
	import { EmptyState, type DropState } from "@yard/shared/ui";
	import ItemCanvas from "#lib/canvas/ItemCanvas.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import { composerLinks, composerModel } from "#lib/composer/sources.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import ItemConversationView from "./ItemConversation.svelte";
	import ItemDescription from "./ItemDescription.svelte";
	import ItemNextStep from "./ItemNextStep.svelte";
	import ItemRawView from "./ItemRaw.svelte";
	import ItemScreens from "./ItemScreens.svelte";
	import ItemView from "./ItemView.svelte";
	import StartWorkDialog from "#lib/project/StartWorkDialog.svelte";
	import type { ItemDetailState } from "./item-detail.svelte.ts";

	interface Props {
		detail: ItemDetailState;
		/** The org's slug and the page's scope, for the prototypes' links. */
		org: string;
		scope: string;
		/** The mods' views (the Mods tab). */
		registry: ComponentProps<typeof ViewSlot>["registry"];
		/** The tab chosen: the page puts it in its address, the split detail keeps it. */
		ontab: (value: string | null) => void;
		/** The list's split detail: a compact head with Open full page and Close. */
		split?: boolean;
		fullHref?: string;
		onclose?: () => void;
		onbacktolist: () => void;
		/** Bumped by F2 / ⌘K Rename. */
		renameRequest?: number;
		/** The head as a link zone (the page's drag-link subject). */
		link?: { target: string; state: DropState } | null;
		phone?: boolean;
		narrow?: boolean;
	}

	let { detail, org, scope, registry, ontab, split = false, fullHref, onclose, onbacktolist, renameRequest = 0, link = null, phone = false, narrow = false }: Props = $props();

	const item = $derived(detail.item);
	const conv = $derived(detail.conv);
</script>

<svelte:window onkeydown={detail.rawKey} />

<ItemView
	page={item}
	repos={detail.repos}
	labels={detail.labels}
	start={detail.start}
	{split}
	{fullHref}
	{renameRequest}
	{link}
	childHref={detail.childHref}
	fileHref={detail.fileHref}
	filesHref={detail.filesHref}
	editorHref={detail.editorHref}
	projects={detail.projects}
	{ontab}
	onstart={() => void detail.startWork()}
	oncopy={() => detail.copyKey()}
	onlink={() => detail.copyLink()}
	onmoveproject={(id) => void detail.moveTo(id)}
	onstopagent={detail.boxId ? () => void detail.stopAgent() : undefined}
	onerror={(text) => detail.error(text)}
	{onclose}
	{onbacktolist}
	plan={detail.plan}
	rawOpen={detail.raw.open}
	onanswer={() => ontab(null)}
	{phone}
	outputs={detail.outputs}
	tests={detail.tests}
	onfollowup={(title, body) => void detail.followUps.fromReport(title, body)}
	onmakeitem={item.deleted ? undefined : (git) => detail.makeItemFrom(git)}
>
	{#snippet conversation()}
		<ItemConversationView
			entries={conv.stream}
			status={conv.status}
			error={conv.error}
			live={conv.live}
			audience={conv.audience}
			hasAgent={conv.hasAgent}
			agentName={detail.agentLabel}
			me={detail.me}
			fileHref={detail.fileHref}
			fileSrc={detail.fileSrc}
			workspaceId={detail.workspace}
			place={{ org, scope }}
			examples={detail.examples}
			onaudience={(to) => conv.setAudience(to)}
			onretry={() => detail.itemId && void conv.load({ itemId: detail.itemId, containerId: detail.containerId })}
			composer={composerProps(detail.composer)}
			objects={composerLinks(detail.composer).props}
			model={composerModel().props}
			onsend={() => void detail.composer.submit((m) => conv.send(m))}
			{phone}
			onapprovediff={() => ontab("changes")}
			onfollowup={(card) => detail.followUps.fromRun(card)}
		/>
	{/snippet}
	{#snippet nextStep()}
		{#if item.container}
			<ItemNextStep next={detail.pr} title={item.title} prs={detail.prs} closedAt={item.container.closedAt} onreopen={() => void item.reopenBox()} reopening={item.busy === "move"} />
		{/if}
	{/snippet}
	{#snippet description()}
		<ItemDescription description={detail.description} fileHref={detail.fileHref} fileSrc={detail.fileSrc} place={{ org, scope }} />
	{/snippet}
	{#snippet screens()}
		<ItemScreens
			protos={detail.protos}
			canImplement={!item.closed && !detail.start.starting}
			implementing={detail.implementing}
			onrefine={(id) => void goto(`/${org}/${scope}/prototypes/${encodeURIComponent(id)}?refine=1`)}
			onimplement={(id) => void detail.implement(id)}
		/>
	{/snippet}
	{#snippet raw()}
		<ItemRawView status={detail.raw.status} files={detail.raw.files} error={detail.raw.error} fileHref={detail.fileHref} onretry={() => void detail.raw.load(true)} onclose={() => detail.raw.toggle(false)} />
	{/snippet}
	{#snippet canvas()}
		{#if detail.containerId}
			<ItemCanvas page={detail.canvas} {phone} {narrow} />
		{:else}
			<EmptyState title="No canvas yet" icon="layout-dashboard">This item has no box of its own yet, so it has no canvas. Start work to give it one.</EmptyState>
		{/if}
	{/snippet}
	{#snippet mods()}
		{#if detail.workspace}
			<ViewSlot {registry} workspaceId={detail.workspace} slot="project.tab" context={{ project: item.container }} fill open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
		{/if}
	{/snippet}
</ItemView>

<!-- Make item from the Changes tab's branch or pull request: the one create path (`StartWorkDialog`, `ItemCreate.from`). -->
<StartWorkDialog dialog={detail.makeItem} />
