<script lang="ts">
	import { api, settle } from "#lib/api.ts";

	let status = $state<"checking" | "up" | "down">("checking");
	let version = $state("");

	$effect(() => {
		settle(api.GET("/v1/health")).then((r) => {
			status = r.ok ? "up" : "down";
			if (r.ok) version = r.data.version;
		});
	});
</script>

<main class="grid min-h-screen place-items-center text-[#ecebf2]">
	<div class="flex flex-col items-center gap-3">
		<span class="text-2xl font-semibold">Horus</span>
		<span class="font-mono text-xs text-[#8e8c99]">
			{#if status === "checking"}checking API…{:else if status === "up"}API {version} online{:else}API unreachable{/if}
		</span>
	</div>
</main>
