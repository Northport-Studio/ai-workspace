<script lang="ts">
	interface Props {
		title?: string;
	}

	let { title = "Writing spec.md…" }: Props = $props();
</script>

<div class="mt-[10px] flex flex-col gap-[10px] text-ink" role="status">
	<span class="text-[20px] font-semibold">{title}</span>
	<span class="h-[11px] w-[90%] rounded-[4px] bg-paper-fill"></span>
	<span class="h-[11px] w-[70%] rounded-[4px] bg-paper-fill"></span>
</div>
