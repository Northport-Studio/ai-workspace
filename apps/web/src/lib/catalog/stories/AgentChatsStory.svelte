<script lang="ts">
	// Runs › Chats over stand-in chats.
	import type { AgentChatRow } from "@yard/shared/contract";
	import { AgentChats } from "#lib/runs/agent-chats.svelte.ts";
	import AgentChatsList from "#lib/runs/AgentChatsList.svelte";

	let { state = "ready" }: { state?: "ready" | "loading" | "empty" | "error" } = $props();

	const row = (over: Partial<AgentChatRow>): AgentChatRow => ({ id: "c", projectId: "p1", title: "Chat", owner: { id: "u1", name: "Alex Holm" }, mine: true, status: "idle", working: false, step: null, provider: "claude", model: "Opus", item: null, attached: [], messages: 4, lastActivityAt: new Date(Date.now() - 7_200_000).toISOString(), ...over });
	const ROWS: AgentChatRow[] = [
		row({ id: "c1", title: "Tomorrow's weather on Discord", working: true, status: "running", step: "Writing flow.yaml", attached: [{ kind: "automation", objectId: "o1", id: "a1", key: null, title: "Tomorrow's weather", state: "draft" }] }),
		row({ id: "c2", title: "Repaint the shed door", status: "awaiting_input", provider: "codex", mine: false, owner: { id: "u2", name: "Mia Chen" }, item: { id: "i1", key: "SHED-61", title: "Repaint the shed door" } }),
		row({ id: "c3", title: "Which roof pitch suits felt?" }),
		row({ id: "c4", title: "Gutter quotes", status: "error", lastActivityAt: new Date(Date.now() - 90_000_000).toISOString() }),
	];
	const chats = $derived.by(() => {
		const shown = state;
		const made = new AgentChats(() => ({ org: "o", project: null, projects: [] }), { list: async () => (shown === "error" ? Promise.reject(new Error("The server could not be reached.")) : shown === "empty" ? [] : ROWS), follow: () => () => {} });
		if (shown !== "loading") void made.load();
		return made;
	});
</script>

<AgentChatsList {chats} href={() => "#chat"} aboutHref={() => "#about"} projectName={() => "Garden shed"} />
