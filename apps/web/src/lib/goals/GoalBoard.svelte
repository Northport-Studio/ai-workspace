<script lang="ts">
	/*
	 * A goal's Board: the steer box, its columns, and the card opened beside them. A card's buttons and dragging it between
	 * columns do the same (`GoalBoardSystem`).
	 */
	import { BoardCard, BoardColumn, Button, DialogBody, DialogFooter, DialogHeader, Icon, IconButton, Modal, ReportPanel, Skeleton, TextArea, Banner, ViewState } from "@yard/shared/ui";
	import type { GoalBoardSystem } from "./board.svelte.ts";
	import type { BoardColumnId } from "./board-cards.ts";
	import GoalCardChanges from "./GoalCardChanges.svelte";
	import GoalCardChat from "./GoalCardChat.svelte";

	interface Props {
		board: GoalBoardSystem;
		canEdit: boolean;
		online: boolean;
	}

	let { board, canEdit, online }: Props = $props();
</script>

<div class="flex min-h-0 min-w-0 flex-1 max-lg:relative" data-goal-board>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-4 max-md:overflow-y-auto max-sm:p-3" data-scroll>
		{#if canEdit}
			<form
				class="flex min-w-0 flex-none items-center gap-2 rounded-control border border-line-strong bg-surface pl-3 pr-1 focus-within:border-focus"
				data-goal-steer
				onsubmit={(event) => {
					event.preventDefault();
					void board.steer();
				}}
			>
				<Icon name="chevron-right" size={16} class="flex-none text-fg-muted" />
				<input class="h-10 min-w-0 flex-1 border-none bg-transparent p-0 text-body text-fg outline-none placeholder:text-fg-muted" aria-label="Steer the goal" placeholder="Steer the goal: more on search, leave pricing alone" bind:value={board.steerText} />
				<IconButton label="Send" size={32} disabled={!board.steerText.trim() || board.steering} onclick={() => void board.steer()}><Icon name="send" size={16} /></IconButton>
			</form>
		{/if}
		<ViewState viewState={board.error && !board.board ? "error" : board.loading ? "loading" : "ready"} errorText={board.error ?? undefined} size="sm">
			{#snippet loading()}<div class="flex flex-col gap-2 p-2" data-board-loading><Skeleton width="40%" /><Skeleton /><Skeleton width="70%" /></div>{/snippet}
			{#snippet children()}
			<div class={["grid min-h-0 min-w-0 flex-1 gap-3 max-md:grid-cols-1 max-md:flex-none", board.selected ? "grid-cols-2" : "grid-cols-[1.4fr_1fr_1fr_1fr]"]} data-goal-columns>
				{#each board.shownColumns as column (column.id)}
					<BoardColumn id={column.id} title={column.title} note={column.note} count={column.count} accent={column.id === "forYou"} empty={column.empty} droppable={canEdit} ondropcard={(id, index) => void board.drop(id, column.id as BoardColumnId, index)}>
						{#each column.cards as card (card.id)}
							<BoardCard {card} selected={board.selected === card.id} busy={board.busyOf(card.id)} readOnly={!canEdit} onaction={(action) => void board.action(card.id, action)} onopen={card.openable ? () => board.open(card.id) : undefined} />
						{/each}
					</BoardColumn>
				{/each}
			</div>
			{/snippet}
		</ViewState>
	</div>
	{#if board.selectedCard}
		<ReportPanel
			class="w-[500px] flex-none max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-full"
			title={board.selectedCard.title}
			status={board.panelStatus}
			tab={board.panelTab}
			html={board.reportHtml}
			reportState={board.reportState}
			pictures={board.pictures}
			checks={board.changes.checks}
			criteria={board.criteriaLine}
			href={board.projectHref}
			ontab={(tab) => (board.panelTab = tab)}
			onclose={() => board.close()}
		>
			{#snippet changes()}<GoalCardChanges {board} />{/snippet}
			{#snippet chat()}<GoalCardChat {board} {canEdit} {online} />{/snippet}
		</ReportPanel>
	{/if}
</div>

{#if board.sendingBack}
	<Modal width={520} label="Send it back" onclose={() => (board.sendingBack = null)}>
		<DialogHeader title="Send it back" />
		<DialogBody>
			<TextArea label="What should change?" rows={4} value={board.sendBackText} oninput={(value) => (board.sendBackText = value)} />
		</DialogBody>
		<DialogFooter>
			<Button variant="ghost" onclick={() => (board.sendingBack = null)}>Cancel</Button>
			<span data-board-send-back><Button variant="primary" disabled={!board.sendBackText.trim()} loading={!!board.busy} onclick={() => void board.sendBack()}>Send back</Button></span>
		</DialogFooter>
	</Modal>
{/if}
