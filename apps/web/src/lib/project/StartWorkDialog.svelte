<!--
	Start work from the canvas (`StartWorkDialog`): the shared composer, filled with what the canvas asked for (the
	words, the blocks and the repository as chips), and Plan first. Sending makes the item and starts it. Stateless: the
	project's context makes the dialog's system and the canvas route draws this with it.
-->
<script lang="ts">
	import { DialogBody, DialogHeader, Modal, Toggle } from "@yard/shared/ui";
	import Composer from "#lib/composer/Composer.svelte";
	import { composerProps } from "#lib/composer/composer.svelte.ts";
	import type { StartWorkDialog } from "./start-work-dialog.svelte.ts";

	interface Props {
		dialog: StartWorkDialog;
	}

	let { dialog }: Props = $props();

	const description = $derived(
		dialog.idle
			? "Makes an item in this project with the repository on it. No agent starts."
			: dialog.planFirst
				? "Makes an item in this project. The agent plans it first, and the plan waits for you to approve."
				: "Makes an item in this project, and the agent starts on it at once.",
	);
</script>

{#if dialog.open}
	<Modal width={600} label={dialog.heading} sheet onclose={() => dialog.close()} data-start-work-dialog="">
		<DialogHeader title={dialog.heading} {description} />
		<DialogBody>
			<div class="start-work">
				<Composer
					{...composerProps(dialog.composer)}
					placeholder="What is the work? The first line becomes the item's title."
					submitLabel={dialog.idle ? "Make item" : dialog.planFirst ? "Plan it" : "Start work"}
					submitIcon={dialog.idle ? "plus" : dialog.planFirst ? "list-checks" : "play"}
					sendOn="mod-enter"
					sources={["upload"]}
					rows={5}
					autofocus
					busy={dialog.busy}
					error={dialog.error}
					label="Start work"
					onescape={() => dialog.close()}
					onSubmit={() => void dialog.send()}
				/>
				{#if !dialog.idle}
					<label class="plan-first">
						<Toggle checked={dialog.planFirst} label="Plan first" onchange={(on) => dialog.setPlanFirst(on)} />
						<span>Plan first</span>
					</label>
				{/if}
			</div>
		</DialogBody>
	</Modal>
{/if}

<style>
	.start-work {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding-bottom: var(--s3);
	}
	.plan-first {
		display: flex;
		align-items: center;
		gap: var(--s2);
		font-size: var(--text-sm);
	}
</style>
