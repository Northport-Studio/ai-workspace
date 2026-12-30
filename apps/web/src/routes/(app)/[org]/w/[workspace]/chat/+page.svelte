<script lang="ts">
	/*
	 * The workspace chat of before (round 3 "workspace-chat") is an agent DM of Chat now (plan W37): the same chat rows,
	 * read where they are, so nothing is lost. This address stays for old links: `?id=<chat>` opens that chat at
	 * `/[org]/chat/agent/<chat>`, without one the Chat list opens (the redirect table's `ws-chat` row says the same).
	 */
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { Spinner } from "@yard/shared/ui";

	$effect(() => {
		const id = page.url.searchParams.get("id");
		const org = page.params.org;
		void goto(id ? `/${org}/chat/agent/${encodeURIComponent(id)}` : `/${org}/chat`, { replaceState: true });
	});
</script>

<div class="moving"><Spinner /> <span class="p-c3">Opening Chat…</span></div>

<style>
	.moving {
		display: flex;
		gap: 8px;
		align-items: center;
		justify-content: center;
		height: 100%;
	}
</style>
