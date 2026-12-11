<script lang="ts">
	import { MessageEmbed } from "@yard/shared/ui";
	let { loading = false, missing = false }: { loading?: boolean; missing?: boolean } = $props();
</script>

<MessageEmbed where="#design" when="Tue" author={{ id: "u-jonas", name: "Jonas Berg" }} text="The empty state should point at the Files panel instead of the upload button — people drop files there first." href="#message" {loading} {missing} />
