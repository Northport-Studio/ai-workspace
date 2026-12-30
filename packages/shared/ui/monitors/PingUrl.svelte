<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Segmented from "../controls/Segmented.svelte";

	interface Props {
		/** `<api>/v1/ping/<token>`; null when the person may only read the monitor. */
		url: string | null;
		/** The command the job runs, for the snippets. */
		command?: string;
		/** The cron schedule, for the crontab line. */
		schedule?: string;
		/** Copy was pressed: the page puts `text` on the clipboard and says so. */
		oncopy?: (text: string, what: string) => void;
	}

	let { url, command = "./backup.sh", schedule = "0 3 * * *", oncopy }: Props = $props();

	type Kind = "curl" | "crontab" | "node" | "python";
	let kind = $state<Kind>("curl");

	const snippets = $derived<Record<Kind, string>>({
		curl: `curl -fsS -m 10 --retry 3 ${url}/start\n${command} \\\n  && curl -fsS -m 10 --retry 3 ${url} \\\n  || curl -fsS -m 10 --retry 3 ${url}/fail`,
		crontab: `${/^\S+\s+\S+\s+\S+\s+\S+\s+\S+$/.test(schedule) ? schedule : "0 3 * * *"} curl -fsS -m 10 ${url}/start && ${command} && curl -fsS -m 10 ${url} || curl -fsS -m 10 ${url}/fail`,
		node: `const ping = (path = "") => fetch("${url}" + path, { method: "POST" });\nawait ping("/start");\ntry {\n  await job();\n  await ping();\n} catch (err) {\n  await ping("/fail");\n  throw err;\n}`,
		python: `import urllib.request\nping = lambda path="": urllib.request.urlopen("${url}" + path, data=b"", timeout=10)\nping("/start")\ntry:\n    job()\n    ping()\nexcept Exception:\n    ping("/fail")\n    raise`,
	});

	const copy = (text: string, what: string) => oncopy?.(text, what);
</script>

<div class="flex min-w-0 flex-col gap-3" data-ping-url>
	{#if url}
		<div class="flex min-w-0 items-center gap-2">
			<code class="flex h-10 min-w-0 flex-1 items-center truncate rounded-(--r-2) border border-line bg-(--panel) px-3 font-mono text-(length:--text-sm)/(--lh) text-fg" title={url} data-ping-address>{url}</code>
			<Button variant="secondary" onclick={() => copy(url, "Ping URL")}><Icon name="copy" size={16} />Copy</Button>
		</div>
		<div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
			<Segmented
				items={[
					{ value: "curl", label: "curl" },
					{ value: "crontab", label: "crontab" },
					{ value: "node", label: "Node" },
					{ value: "python", label: "Python" },
				]}
				value={kind}
				onchange={(v) => (kind = v as Kind)}
				label="Snippet"
			/>
			<Button variant="ghost" size="sm" onclick={() => copy(snippets[kind], "Snippet")}>Copy snippet</Button>
		</div>
		<!-- A long snippet scrolls sideways: the keyboard reaches it too. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<pre class="m-0 overflow-x-auto rounded-(--r-2) border border-line bg-(--panel) p-3 font-mono text-(length:--text-sm)/(--lh) leading-relaxed text-fg" tabindex="0" data-ping-snippet={kind}>{snippets[kind]}</pre>
	{:else}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Only people who can edit this workspace see the ping URL.</p>
	{/if}
</div>
