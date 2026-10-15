<script lang="ts">
	import { Button, ConfirmDialog } from "@yard/shared/ui";
	let { open = false, tone = "danger", busy = false, title = "Delete project", body = "This removes the project and its branches.", confirmLabel = "Delete project" }: { open?: boolean; tone?: "accent" | "danger"; busy?: boolean; title?: string; body?: string; confirmLabel?: string } = $props();
	let shown = $state(false);
	$effect(() => {
		shown = open;
	});
</script>

<Button variant="secondary" onclick={() => (shown = true)}>Open the confirmation</Button>
{#if shown}
	<ConfirmDialog {title} {body} {confirmLabel} {tone} {busy} onconfirm={() => (shown = false)} oncancel={() => (shown = false)} />
{/if}
