<script lang="ts">
	import { onMount } from "svelte";
	import DefaultContextFields from "./DefaultContextFields.svelte";
	import { ContextTabView } from "./context-tab.svelte.ts";

	const view = new ContextTabView();
	const chosen = $derived(view.chosen);

	onMount(view.load);
</script>

<div class="contents" data-account-section="context">
	<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">What the agent reads when you send a request without selecting blocks first. A selection always wins over it. Kept on your account.</p>

	<DefaultContextFields settings workspace={chosen.workspace} project={chosen.project} onworkspace={view.setWorkspace} onproject={view.setProject} />
</div>
