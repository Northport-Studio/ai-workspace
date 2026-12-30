<script lang="ts">
	import { AppConfigDiff, type AppConfigDiffItem } from "@yard/shared/ui";

	let { sample = "Proposed", readOnly = false }: { sample?: string; readOnly?: boolean } = $props();

	const gateway: AppConfigDiffItem = {
		id: "gateway",
		name: "gateway",
		kind: "add",
		summary: "new service · WebSocket gateway for live messages",
		lines: [
			{ op: "+", key: "start", text: "bun run --cwd apps/gateway start" },
			{ op: "+", key: "port", text: "gateway 8090, team" },
			{ op: "+", key: "uses", text: "redis as REDIS_URL" },
		],
		secrets: ["LIVEKIT_SECRET"],
	};
	const web: AppConfigDiffItem = {
		id: "web",
		name: "web",
		kind: "change",
		summary: "forwards /gateway to the new app, so the browser stays on one origin",
		lines: [
			{ op: "+", key: "forward", text: "/gateway → gateway" },
			{ op: "+", key: "env", text: "PUBLIC_GATEWAY_URL = /gateway" },
		],
	};
	const changed: AppConfigDiffItem = {
		...web,
		lines: [
			{ op: "-", key: "start", text: "bun run --cwd apps/web dev" },
			{ op: "+", key: "start", text: "bun run --cwd apps/web start" },
			...web.lines,
		],
	};
	const items = $derived(sample === "Changed" ? [changed] : [gateway, web]);
	let busy = $state<string | null>(null);
	$effect.pre(() => {
		busy = sample === "Applying" ? "apply:gateway" : null;
	});
</script>

<div class="w-full max-w-[800px] rounded-(--r-3) border border-line bg-(--panel) p-4">
	<AppConfigDiff {items} {busy} onapply={readOnly ? undefined : (id) => (busy = `apply:${id}`)} onreject={readOnly ? undefined : (id) => (busy = `reject:${id}`)} />
</div>
