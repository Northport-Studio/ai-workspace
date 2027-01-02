<script lang="ts">
	/*
	 * An item with everything its views need (W9–W19): `ItemView` over the systems of `item-detail.svelte.ts`, the same
	 * for the item's page and the list's split detail. Start work, the conversation (with the agent's name and model,
	 * Link object and a phone's photos), the Plan tab, the next step bar, Outputs, follow-ups, Raw (⌥R), Screens
	 * and the mods' tabs; the ⋯ menu's Copy link, Open worktree in editor, Hand to another agent, Move to
	 * project and Stop the agent. The route makes the system and keeps the tab in its address, or not.
	 */
	import type { ComponentProps } from "svelte";
	import { goto } from "$app/navigation";
	import type { DropState } from "@yard/shared/ui";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import { composerLinks } from "#lib/composer/sources.svelte.ts";
	import ViewSlot from "#lib/views/ViewSlot.svelte";
	import DetailsTab from "./DetailsTab.svelte";
	import ItemConversationView from "./ItemConversation.svelte";
	import ItemDescription from "./ItemDescription.svelte";
	import ItemNextDialogs from "./ItemNextDialogs.svelte";
	import ItemNextStep from "./ItemNextStep.svelte";
	import ItemRawView from "./ItemRaw.svelte";
	import ItemScreens from "./ItemScreens.svelte";
	import ItemView from "./ItemView.svelte";
	import StartWorkDialog from "#lib/project/StartWorkDialog.svelte";
	import { page } from "$app/state";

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
	}

	let { detail, org, scope, registry, ontab, split = false, fullHref, onclose, onbacktolist, renameRequest = 0, link = null, phone = false }: Props = $props();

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
	next={detail.next}
	ondescription={item.deleted ? undefined : () => detail.editDescription()}
	described={!!detail.description.text}
	rawOpen={detail.raw.open}
	onanswer={() => ontab(null)}
	{phone}
	outputs={detail.outputs}
	tests={detail.tests}
	onfollowup={(title, body) => void detail.followUps.fromReport(title, body)}
	onmakeitem={item.deleted ? undefined : (git) => detail.makeItemFrom(git)}
>
	{#snippet conversation()}
		<!-- One view per item: another item starts at its own end, with its own draft. -->
		{#key detail.itemId}
		<ItemConversationView
			entries={conv.stream}
			status={detail.convStatus}
			error={conv.error}
			live={detail.live}
			itemId={detail.itemId}
			things={detail.things}
			audience={conv.audience}
			hasAgent={conv.hasAgent || (detail.convStatus === "loading" && !!detail.containerId)}
			agentName={detail.agentLabel}
			provider={detail.replyTo?.agent ?? null}
			folder={detail.folder}
			me={detail.me}
			fileHref={detail.fileHref}
			textHref={detail.textHref}
			fileSrc={detail.fileSrc}
			workspaceId={detail.workspace}
			place={{ org, scope }}
			examples={detail.examples}
			onaudience={(to) => conv.setAudience(to)}
			onretry={() => detail.itemId && void conv.load({ itemId: detail.itemId, containerId: detail.containerId })}
			composer={{ ...composerProps(detail.composer), ...(detail.convStatus === "loading" ? { ready: false } : {}) }}
			objects={composerLinks(detail.composer).props}
			model={detail.model}
			onsend={() => void detail.composer.submit((m) => conv.send(m))}
			{phone}
			onapprovediff={() => ontab("changes")}
			onfollowup={(card) => detail.followUps.fromRun(card)}
			starts={conv.starts}
			landing={page.url.hash.startsWith("#m-") ? decodeURIComponent(page.url.hash.slice(3)) : null}
			oncopytext={(text) => detail.copyText(text)}
			oncopylink={(id) => detail.copyLink(id)}
		>
			{#snippet head()}
				<ItemDescription description={detail.description} fileHref={detail.fileHref} textHref={detail.textHref} fileSrc={detail.fileSrc} place={{ org, scope }} />
			{/snippet}
			{#snippet bar()}
				<!-- Work not started yet: Start is in the head, with its choices, and the composer starts it too. -->
				{#if !item.deleted && detail.next.bar?.kind !== "not-started" && (detail.next.bar || detail.next.closed)}
					<ItemNextStep next={detail.next} prs={detail.prs} closedAt={item.container?.closedAt ?? null} onreopen={() => void item.reopenBox()} reopening={item.busy === "move"} />
				{/if}
			{/snippet}
		</ItemConversationView>
		{/key}
	{/snippet}
	{#snippet details()}
		<DetailsTab {detail} {org} {scope} />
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
	{#snippet mods()}
		{#if detail.workspace}
			<ViewSlot {registry} workspaceId={detail.workspace} slot="project.tab" context={{ project: item.container }} fill open={(ref) => typeof ref === "object" && ref && "href" in ref && typeof ref.href === "string" && void goto(ref.href)} />
		{/if}
	{/snippet}
</ItemView>

<ItemNextDialogs next={detail.next} title={item.title} />
<!-- Make item from the Changes tab's branch or pull request: the one create path (`StartWorkDialog`, `ItemCreate.from`). -->
<StartWorkDialog dialog={detail.makeItem} />
