<script lang="ts">
	import { Button, ImplementDialog } from "@yard/shared/ui";

	let open = $state(false);
	let repos = $state([{ id: "a", name: "atlas", ticked: true, note: "The library page" }, { id: "b", name: "atlas-api", ticked: true, note: "Bulk move and delete" }, { id: "c", name: "atlas-sdk", ticked: false }]);
</script>

<Button onclick={() => (open = true)}>Implement</Button>
{#if open}
	<ImplementDialog {repos} branch="ctr/bulk-select from main" onrepo={(id, ticked) => (repos = repos.map((repo) => (repo.id === id ? { ...repo, ticked } : repo)))} onstart={() => (open = false)} onclose={() => (open = false)} />
{/if}
