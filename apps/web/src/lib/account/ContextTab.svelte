<script lang="ts">
	import { onMount } from "svelte";
	import { contextDefaults } from "#lib/format/default-context.ts";
	import { preferences } from "#lib/state/preferences.svelte.ts";
	import DefaultContextFields from "./DefaultContextFields.svelte";

	const chosen = $derived(contextDefaults(preferences.value));

	onMount(() => void preferences.load());
</script>

<div class="contents" data-account-section="context">
	<p class="m-0 text-body text-fg-muted">What the agent reads when you send a request without selecting blocks first. A selection always wins over it. Kept on your account.</p>

	<DefaultContextFields settings workspace={chosen.workspace} project={chosen.project} onworkspace={(workspace) => preferences.update({ context: { workspace } })} onproject={(project) => preferences.update({ context: { project } })} />
</div>
