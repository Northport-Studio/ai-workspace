<script lang="ts">
	/* The `?` sheet: every key the doc editor answers, by group (`DOC_SHORTCUTS`). A dialog, or on a phone the whole screen. */
	import { Button, DialogBody, DialogFooter, DialogHeader, Kbd, Modal } from "@yard/shared/ui";
	import { DOC_SHORTCUTS } from "#lib/editor/doc-commands.ts";

	interface Props {
		onclose: () => void;
		/** Opens the app's own sheet: the keys that work on every page. */
		onall?: () => void;
	}

	let { onclose, onall }: Props = $props();

	/** `⇧⌘↑ ⇧⌘↓` → two chords, each drawn as its key caps. */
	const chords = (keys: string): string[][] => keys.split(" ").map((chord) => (chord.length > 1 && !/^[A-Z]$/.test(chord) ? [...chord] : [chord]));
</script>

<Modal label="Keyboard shortcuts" width={560} sheet {onclose} data-doc-shortcuts-sheet="">
	<DialogHeader title="Keyboard shortcuts" description="On Windows and Linux, Ctrl stands for ⌘ and Alt for ⌥." />
	<DialogBody>
		<div class="groups">
			{#each DOC_SHORTCUTS as group (group.group)}
				<section>
					<h3 class="p-label">{group.group}</h3>
					<dl>
						{#each group.rows as row (row.label)}
							<div class="row">
								<dt>{row.label}</dt>
								<dd>{#each chords(row.keys) as keys, i (i)}{#if i > 0}<span class="or">or</span>{/if}<Kbd {keys} />{/each}</dd>
							</div>
						{/each}
					</dl>
				</section>
			{/each}
		</div>
	</DialogBody>
	{#if onall}
		<DialogFooter>
			<Button variant="ghost" icon="keyboard" onclick={onall} data-doc-shortcuts-all="">Every shortcut in Yard</Button>
		</DialogFooter>
	{/if}
</Modal>

<style>
	.groups {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--s4) var(--s5);
	}
	section:last-child {
		grid-column: 1 / -1;
	}
	h3 {
		margin: 0 0 var(--s2);
	}
	dl {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--s3);
		min-height: 26px;
		font-size: var(--text-sm);
	}
	dt {
		color: var(--text-2);
	}
	dd {
		margin: 0;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		flex: none;
	}
	.or {
		color: var(--text-3);
		font-size: var(--text-sm);
	}
	@media (max-width: 640px) {
		.groups {
			grid-template-columns: 1fr;
		}
	}
</style>
