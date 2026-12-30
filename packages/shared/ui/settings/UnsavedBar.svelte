<script lang="ts">
	import Button from "../Button.svelte";

	interface Props {
		/** How many fields differ from what is saved (`SettingsForm.count`). Nothing shows at 0 unless `failure`. */
		count: number;
		/** Save may run (`SettingsForm.canSave`). */
		canSave: boolean;
		/** Why Save is off when something did change ("Fix the org URL first"): its tooltip. Controls are disabled, not hidden. */
		reason?: string;
		saving?: boolean;
		/** Why the last save failed. */
		failure?: string | null;
		ondiscard: () => void;
		onsave: () => void;
	}

	let { count, canSave, reason, saving = false, failure = null, ondiscard, onsave }: Props = $props();
	const words = $derived(count === 1 ? "1 unsaved change" : `${count} unsaved changes`);
</script>

<!-- The page head's actions when a section saves with a button (Pane settings.html): the count, Discard, Save. -->
{#if count > 0 || failure}
	<div class="p-hstack flex-wrap justify-end gap-2" role="status" aria-live="polite" data-unsaved-bar>
		{#if failure}<span class="p-sm text-(--danger-text)" data-unsaved-failure>{failure}</span>{:else}<span class="p-c3 p-sm">{words}</span>{/if}
		<Button onclick={ondiscard} disabled={saving || count === 0}>Discard</Button>
		<Button variant="primary" onclick={onsave} disabled={!canSave} loading={saving} title={!canSave && !saving ? reason : undefined}>Save changes</Button>
	</div>
{/if}
