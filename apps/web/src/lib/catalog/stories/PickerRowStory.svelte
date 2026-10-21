<script lang="ts">
	import { PickerRow } from "@yard/shared/ui";
	let { title = "Open questions", kind = "Note", where = "", mode = "button", picked = false, taken = false }: { title?: string; kind?: string; where?: string; mode?: "button" | "checkbox"; picked?: boolean; taken?: boolean } = $props();
	let on = $state(false);
	$effect(() => {
		on = picked;
	});
</script>

<PickerRow {title} {kind} {mode} where={where || undefined} icon="file-text" picked={on} taken={taken ? "In project" : undefined} ontoggle={() => (on = !on)} />
