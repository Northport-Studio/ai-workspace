<script lang="ts">
	import { StagedFileCard } from "@yard/shared/ui";
	import { PICTURE } from "./MessageFilesData.ts";
	let { error = false }: { error?: boolean } = $props();
	const noop = () => {};
</script>

<div class="flex max-w-[460px] flex-wrap gap-2">
	<StagedFileCard name="checkout-error.png" note="Pasted · 412 KB" thumb={PICTURE} badge="other" onremove={noop} />
	<StagedFileCard name="launch-brief.pdf" note="4 pages · 1.8 MB" badge="pdf" onremove={noop} />
	<StagedFileCard name="signups-week.csv" note="CSV · 84 KB" badge="table" progress={62} onremove={noop} />
	{#if error}<StagedFileCard name="recording.mov" note="MOV · 480 MB" badge="other" error="Too big to upload" onremove={noop} onretry={noop} />{/if}
</div>
