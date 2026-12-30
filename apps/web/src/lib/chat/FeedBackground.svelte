<script lang="ts">
	/*
	 * Under the last reply: what the agent left running in the box, a port that started listening (publish it, or open
	 * it privately), what was just published, and the test runs of the agent's own turn.
	 */
	import { BackgroundWorkList, type BackgroundRow, Icon, PortNotice } from "@yard/shared/ui";
	import type { projectTestRuns } from "#lib/container/progress.ts";
	import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";
	import PublishPortDialog from "#lib/container/PublishPortDialog.svelte";
	import type { ChatController } from "./chat.svelte.ts";
	import { currentTime, everySecond } from "#lib/workspace/clock.svelte.ts";

	type TestRun = ReturnType<typeof projectTestRuns>[number];

	interface Props {
		chat: ChatController;
		/** The project's test runs, with the background processes that are a test command started without `yard run`. */
		runs: TestRun[];
		/** "Check on main" on the agent's failed test runs (see `ChatFeed`). */
		checkBase: { branches: Record<string, string>; checking: string[]; oncheck: (runId: string) => void } | null;
		/** The ports the project's box listens on: background work that listens gets an Open button. */
		previews: ProjectPreviews | null;
		/** Where the publish dialog sends someone: the runner's settings, and the project's apps. */
		publishHrefs: { runners: string; apps?: string } | null;
		/** The person may stop background work. */
		canStop: boolean;
	}

	let { chat, runs, checkBase, previews, publishHrefs, canStop }: Props = $props();

	const backgroundRunning = $derived(chat.background.filter((p) => p.state === "running").length);
	/** Of those, the servers (they listen on a port): the agent does not wait for them to end. */
	const backgroundServing = $derived(chat.background.filter((p) => p.state === "running" && p.ports?.length).length);
	/** The branch a run's repository is based on, when it can be checked there ("Check on main"). */
	const baseOf = (run: TestRun | undefined) => (checkBase && run?.repo ? checkBase.branches[run.repo] : undefined);
	/** Each background process, as a test run when it is one. */
	const backgroundRows = $derived(
		chat.background.map((p): BackgroundRow => {
			const ports = p.state === "running" ? previews?.portsOf(p.pid) : undefined;
			const published = (ports ?? []).flatMap((port) => {
				const found = previews?.publishedOf(port);
				return found ? [{ host: found.host, visibility: found.visibility }] : [];
			});
			const test = runs.find((run) => run.processId === p.id);
			return { ...p, test, baseBranch: baseOf(test), ports, published };
		}),
	);
	/** The port the chat asks about (it started listening while this page was open), and the publish dialog's port. */
	const portAsked = $derived(previews?.asking ?? null);
	const dialogPort = $derived(previews?.dialog?.from === "chat" ? (previews.ports.find((p) => p.port === previews.dialog!.port) ?? null) : null);
	/** The background command that holds a port, for "It stops when bun run dev stops". */
	const holderOf = (port: number) => backgroundRows.find((row) => row.ports?.includes(port))?.command ?? null;
	/** What the person just published, said once under the background list while it stays published. */
	const confirmed = $derived(previews?.confirmed && previews.publishedOf(previews.confirmed.port) ? previews.confirmed : null);
	const confirmation = $derived.by(() => {
		if (!confirmed) return null;
		const who = confirmed.visibility === "public" ? "anyone with the address can open it" : "people of this workspace open it, signed in to Yard";
		const what = holderOf(confirmed.port) ?? confirmed.command ?? `port ${confirmed.port}`;
		const end = confirmed.until === "process" ? { before: "It stops when ", code: what, after: " stops." } : confirmed.until === "box" ? { before: "It stops when the box stops.", code: "", after: "" } : { before: "It stays until you unpublish it.", code: "", after: "" };
		return { who, ...end };
	});
	/** Ports in the box no running row holds (a shell of the agent's CLI started the server, or someone's terminal). */
	const listening = $derived.by(() => {
		if (!previews?.enabled) return [];
		const held = new Set(backgroundRows.flatMap((row) => row.ports ?? []));
		return previews.ports.filter((p) => !held.has(p.port)).map((p) => ({ port: p.port, command: p.command }));
	});
	/** When the agent last replied: a test run that ended before it is in that reply, and leaves the feed. */
	const lastReplyAt = $derived(Date.parse(chat.messages.findLast((m) => m.role === "agent")?.createdAt ?? "") || 0);
	/**
	 * Test runs of this chat's turns that are no background process of it: those of the agent's own turn while they go,
	 * and those that ended until the agent replied after them (it reports their result; the list would otherwise stay
	 * under the last reply for good, over the feed).
	 */
	const testRows = $derived(
		runs
			.filter((run) => run.chatId === chat.id && !chat.background.some((p) => p.id === run.processId))
			.filter((run) => run.state === "running" || Date.parse(run.endedAt ?? run.startedAt) > lastReplyAt)
			.map((run): BackgroundRow => ({ id: `test:${run.id}`, command: run.command, state: run.state === "running" ? "running" : run.state === "stopped" ? "stopped" : "exited", startedAt: run.startedAt, ...(run.endedAt ? { endedAt: run.endedAt } : {}), test: run, baseBranch: baseOf(run), stoppable: false })),
	);
	const testsRunning = $derived(testRows.filter((row) => row.state === "running").length);

	/** Running work counts its time in seconds. */
	const now = $derived(currentTime());
	$effect(() => (backgroundRunning > 0 || testsRunning > 0 ? everySecond() : undefined));
</script>

{#if chat.background.length > 0}
	<!-- What the agent left running in the box, under its last reply: it picks the result up once all of it ended. -->
	<div data-chat-background={backgroundRunning > backgroundServing ? "running" : backgroundRunning > 0 ? "serving" : "ended"}>
		<BackgroundWorkList
			processes={backgroundRows}
			{now}
			title={backgroundRunning > backgroundServing ? `In background (${backgroundRunning})` : backgroundRunning > 0 ? `Serving in the box (${backgroundRunning})` : "Background work ended"}
			note={backgroundRunning > backgroundServing
				? `The agent picks up the result once these end.${backgroundServing ? " Servers keep running: it does not wait for them." : ""}`
				: backgroundRunning > 0
					? "These servers keep running until they are stopped. The agent does not wait for them."
					: "The agent picks up the result now."}
			stopping={chat.stoppingBackground}
			onstop={canStop ? (id) => void chat.stopBackground(id) : undefined}
			onopen={previews?.enabled ? (port) => void previews.openInTab(port) : undefined}
			{listening}
			checkingBase={checkBase?.checking}
			oncheckbase={checkBase?.oncheck}
		/>
	</div>
{/if}
{#if previews && portAsked && chat.background.length > 0}
	<!-- A port that started listening: publish it, or open it privately. Under the list, never over the chat. -->
	<PortNotice
		port={portAsked.port}
		onpublish={() => previews.openDialog(portAsked.port, "chat")}
		onopen={previews.enabled ? () => void previews.openInTab(portAsked.port) : undefined}
		ondismiss={() => previews.dismiss(portAsked.port)}
		onquiet={() => previews.stopAsking()}
	/>
{/if}
{#if confirmation}
	<div class="flex items-center gap-2 rounded-(--r-2) bg-ok-bg px-3 py-2 text-(length:--text-sm)/(--lh) text-ok-text" data-port-published-note={confirmed?.port}>
		<Icon name="check" size={14} class="flex-none" /><span class="min-w-0 flex-1">Published by you: {confirmation.who}. {confirmation.before}{#if confirmation.code}<span class="font-mono">{confirmation.code}</span>{/if}{confirmation.after}</span>
	</div>
{/if}
{#if previews && previews.dialog && previews.dialog.from === "chat" && previews.publishing}
	<PublishPortDialog
		port={previews.dialog.port}
		command={dialogPort?.command ?? null}
		startedBy={holderOf(previews.dialog.port)}
		options={previews.publishing}
		proposals={dialogPort?.proposals ?? []}
		current={previews.publishedOf(previews.dialog.port)}
		busy={previews.publishingPort === previews.dialog.port}
		error={previews.publishError}
		runnersHref={publishHrefs?.runners ?? "/"}
		appsHref={publishHrefs?.apps}
		onpublish={(body) => void previews.publish(previews.dialog!.port, body)}
		onclose={() => previews.closeDialog()}
	/>
{/if}

{#if testRows.length > 0}
	<!-- Test runs of the agent's own turn while they go, and those that ended since its last reply: each keeps its result. -->
	<div data-chat-tests={testsRunning > 0 ? "running" : "ended"}>
		<BackgroundWorkList processes={testRows} {now} title={testsRunning > 0 ? `Test runs (${testsRunning} running)` : "Test runs"} checkingBase={checkBase?.checking} oncheckbase={checkBase?.oncheck} />
	</div>
{/if}
