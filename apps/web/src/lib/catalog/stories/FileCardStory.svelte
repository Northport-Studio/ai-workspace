<script lang="ts">
	import { Button, FileCard } from "@yard/shared/ui";
</script>

<div class="flex max-w-[460px] flex-col gap-2">
	<FileCard name="launch-brief.pdf" note="PDF · 12 pages · 6.4 MB" badge="pdf" href="#preview" download="#download">
		{#snippet use()}<Button variant="secondary" size="xs">Use in…</Button>{/snippet}
	</FileCard>
	<FileCard name="signups-week.csv" note="CSV · 1,204 rows · 84 KB" badge="table" href="#preview" download="#download" />
	<FileCard name="notes.key" note="KEY · 2.1 MB" badge="other" href="#preview" download="#download" />
</div>
