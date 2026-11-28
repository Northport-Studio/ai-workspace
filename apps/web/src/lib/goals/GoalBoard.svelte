<script lang="ts">
	/*
	 * A goal's Board: the Steer box (the same composer as every chat: + for context, the agent picker, Send), its four
	 * columns (one at a time on a phone, picked by a switch over them), and the card opened beside them. A card's buttons
	 * and dragging it between columns do the same (`GoalBoardSystem`).
	 */
	import { BoardCard, BoardColumn, Button, Composer, DialogBody, DialogFooter, DialogHeader, Modal, ReportPanel, Segmented, Skeleton, TextArea, ViewState } from "@yard/shared/ui";
	import AgentPickerPopover from "#lib/chat/AgentPickerPopover.svelte";
	import type { GoalBoardSystem } from "./board.svelte.ts";
	import type { BoardColumnId } from "./board-cards.ts";
	import GoalCardChanges from "./GoalCardChanges.svelte";
	import GoalCardChat from "./GoalCardChat.svelte";
	import { STEER_PLACEHOLDER } from "./steer.svelte.ts";

	interface Props {
		board: GoalBoardSystem;
		canEdit: boolean;
		online: boolean;
		phone: boolean;
	}

	let { board, canEdit, online, phone }: Props = $props();
	const steer = $derived(board.steer);
	const columns = $derived(phone && !board.selected ? board.shownColumns.filter((column) => column.id === board.phoneColumn) : board.shownColumns);
</script>

<div class="flex min-h-0 min-w-0 flex-1 max-lg:relative" data-goal-board>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-6 pt-4 max-sm:px-3" data-scroll>
		{#if canEdit}
			<div class="flex-none" data-goal-steer>
				<Composer
					variant="chat"
					{...steer.composer.props}
					queued={[]}
					editing={false}
					attach={steer.attach}
					droppable={!!steer.chat}
					value={steer.text}
					placeholder={STEER_PLACEHOLDER}
					rows={2}
					disabled={!steer.chat}
					modelLabel={steer.agent.modelName ?? steer.agent.label}
					modelProvider={steer.agent.provider}
					onpickmodel={(anchor) => (steer.pickerAnchor = steer.pickerAnchor ? null : anchor)}
					oninput={(value) => (steer.text = value)}
					onsend={() => void steer.send()}
				/>
			</div>
		{/if}
		<ViewState viewState={board.error && !board.board ? "error" : board.loading ? "loading" : "ready"} errorText={board.error ?? undefined} size="sm">
			{#snippet loading()}<div class="flex flex-col gap-2 p-2" data-board-loading><Skeleton width="40%" /><Skeleton /><Skeleton width="70%" /></div>{/snippet}
			{#snippet children()}
			{#if phone && !board.selected}
				<Segmented
					class="w-full [&>button]:min-h-11 [&>button]:flex-1"
					label="Column"
					value={board.phoneColumn}
					items={board.columns.map((column) => ({ value: column.id, label: `${column.short} ${column.count}`, data: { "data-goal-column-switch": column.id } }))}
					onchange={(value) => (board.phoneColumn = value as BoardColumnId)}
				/>
			{/if}
			<div class={["grid min-w-0 flex-none items-start gap-3 max-md:grid-cols-1", board.selected ? "grid-cols-2" : "grid-cols-4"]} data-goal-columns>
				{#each columns as column (column.id)}
					<BoardColumn id={column.id} title={column.title} icon={column.icon} tone={column.tone} note={column.note} count={column.count} empty={column.empty} droppable={canEdit} ondropcard={(id, index) => void board.drop(id, column.id as BoardColumnId, index)}>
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

{#if steer.pickerAnchor}<AgentPickerPopover agent={steer.agent} anchor={steer.pickerAnchor} onclose={() => (steer.pickerAnchor = null)} />{/if}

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
