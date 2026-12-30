<script lang="ts" module>
	/** One device link of an app, filled in: what it is, where it goes, and its QR code's modules (`uqr`'s `encode`). */
	export interface DeviceLinkCode {
		label: string;
		url: string;
		/** Row by row, `true` dark; null while the app is not running yet. */
		modules: boolean[][] | null;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import DialogBody from "../controls/DialogBody.svelte";
	import DialogFooter from "../controls/DialogFooter.svelte";
	import DialogHeader from "../controls/DialogHeader.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Modal from "../Modal.svelte";
	import QrCode from "../settings/QrCode.svelte";

	interface Props {
		/** The app the links belong to: `metro`. */
		name: string;
		links: DeviceLinkCode[];
		/** The app, or an app a link names, is not running: no code is shown. */
		pending: boolean;
		/** Which link's tab is shown, when there are several. */
		selected?: number;
		onselect?: (index: number) => void;
		/** Copies the shown link; `copied` is the URL last copied, so its button says so. */
		oncopy?: (url: string) => void;
		copied?: string | null;
		onclose: () => void;
	}

	let { name, links, pending, selected = 0, onselect, oncopy, copied = null, onclose }: Props = $props();
	const shown = $derived(links[Math.min(selected, links.length - 1)] ?? null);
</script>

<!-- Scan to open an app on a phone: one code per device link, with the link itself to copy. -->
<Modal width={440} label="Open {name} on a device" sheet {onclose} data-device-links={name}>
	<DialogHeader title="Open {name} on a device" description="Install the development build first; scan with the phone's camera." />
	<DialogBody class="items-center gap-3 py-4">
		{#if pending || !shown}
			<p class="m-0 self-stretch text-(length:--text-sm)/(--lh) text-(--text-2)" data-device-links-pending>Starts with the apps. The code shows once {name} and the apps its link names are running.</p>
		{:else}
			{#if links.length > 1}
				<Segmented role="tabs" size="sm" label="Device links" items={links.map((link, i) => ({ value: String(i), label: link.label }))} value={String(selected)} onchange={(value) => onselect?.(Number(value))} />
			{/if}
			{#if shown.modules}
				<QrCode modules={shown.modules} label="QR code that opens {shown.label} for {name}" size={208} />
			{/if}
			<div class="flex w-full min-w-0 flex-col gap-1">
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{shown.label}</span>
				<code class="block w-full break-all rounded-(--r-2) border border-line bg-bg px-2 py-1.5 font-mono text-(length:--text-sm)/(--lh) text-fg" data-device-link-url>{shown.url}</code>
			</div>
		{/if}
	</DialogBody>
	<DialogFooter justify={shown && !pending ? "between" : "end"}>
		{#if shown && !pending && oncopy}
			<Button variant="secondary" size="md" onclick={() => oncopy(shown.url)}>{copied === shown.url ? "Copied" : "Copy link"}</Button>
		{/if}
		<Button variant="primary" size="md" onclick={onclose}>Done</Button>
	</DialogFooter>
</Modal>
