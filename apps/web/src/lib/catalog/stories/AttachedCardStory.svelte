<script lang="ts">
	// The card of what a chat made, over stand-in things: each state an automation or a task can be in.
	import type { AutomationDetail, ChatAttachment, Item } from "@yard/shared/contract";
	import AttachedCard from "#lib/chat/AttachedCard.svelte";
	import { AttachedThings } from "#lib/chat/attached.svelte.ts";

	let { view = "needs" }: { view?: "empty" | "needs" | "ready" | "on" | "item" | "gone" } = $props();

	const made: ChatAttachment = { kind: "automation", objectId: "o1", id: "a1", key: null, title: "Tomorrow's weather on Discord", state: "draft" };
	const task: ChatAttachment = { kind: "item", objectId: "o2", id: "i1", key: "SHED-61", title: "Repaint the shed door", state: "agents_working" };
	const things = $derived.by(() => {
		const shown = view;
		const automation = {
			id: "a1",
			title: made.title,
			description: "Posts tomorrow's forecast for Berlin to the team's channel.",
			draft: shown !== "on",
			enabled: shown === "on",
			triggers: [{ type: "cron", cron: "0 18 * * *", timezone: "Europe/Berlin" }],
			problems: [],
			needs: shown === "needs" ? ["DISCORD_WEBHOOK_URL"] : [],
			inputs: [],
			flow: { steps: shown === "empty" ? [] : [{}, {}] },
		} as unknown as AutomationDetail;
		const gone = Promise.reject(Object.assign(new Error("Gone"), { status: 404 }));
		gone.catch(() => {});
		return new AttachedThings({
			place: () => ({ project: "p1", org: "holm", scope: "SHED" }),
			notify: () => {},
			client: {
				automation: () => (shown === "gone" ? gone : Promise.resolve(automation)),
				item: async () => ({ key: "SHED-61", title: task.title, status: "agents_working", statusReason: "running", agentState: "running" }) as unknown as Item,
				setEnabled: async () => {},
				run: async () => {},
				setSecret: async () => {},
				follow: () => () => {},
			},
		});
	});
</script>

{#key things}<AttachedCard attachment={view === "item" ? task : made} verb="made" {things} />{/key}
