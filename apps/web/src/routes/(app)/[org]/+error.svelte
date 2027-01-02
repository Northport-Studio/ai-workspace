<script lang="ts">
	import { page } from "$app/state";
	import NotFound from "#lib/shell/NotFound.svelte";
</script>

<NotFound status={page.status} message={page.error?.message ?? ""} home="/{page.params.org}/all" />
