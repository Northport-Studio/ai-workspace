<script lang="ts">
	import { StatusBar, StatusItem } from "@yard/shared/ui";

	interface Props {
		tone: "ok" | "warn" | "err";
		problems: string;
	}

	let { tone, problems }: Props = $props();
</script>

<StatusBar>
	<StatusItem icon="git-branch" label="main" />
	<StatusItem icon={tone === "ok" ? "circle-check" : "triangle-alert"} label={problems} {tone} onpress={() => {}} />
	{#snippet right()}
		<StatusItem icon="refresh-cw" label="Synced" />
		<StatusItem label="Ln 4, Col 12" />
	{/snippet}
</StatusBar>
