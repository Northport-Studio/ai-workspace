<script lang="ts">
	/* Where a draft can be started by dropping, for as long as a drag is on: the draft bar's place (the bar itself comes with the draft). */
	import { DropZone } from "@yard/shared/ui";
</script>

<div class="absolute inset-x-3 top-2 z-30 mx-auto max-w-[560px]" data-drop-target="draft" data-draft-drop>
	<div class="rounded-panel bg-surface shadow-overlay"><DropZone label="Drop to start a draft with this" hint="Drop here to start a draft with this" icon="plus" /></div>
</div>
