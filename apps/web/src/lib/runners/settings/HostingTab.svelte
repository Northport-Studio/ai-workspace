<script lang="ts">
	/* Apps of workspaces on this machine: the switches, the domains they get addresses under, and the proxy. */
	import { Spinner } from "@yard/shared/ui";
	import type { HostingBusy, HostingDoctorReport, HostingForm, ProxyFlavor, RunnerHosting, RunnerProxyConfig, RunnerRouteCheck } from "#lib/state/runner-hosting.svelte.ts";
	import RunnerHostingSettings from "../RunnerHostingSettings.svelte";

	interface Props {
		/** Null until the runner's hosting settings are read. */
		hosting: RunnerHosting | null;
		form: HostingForm | null;
		busy?: HostingBusy;
		error?: string | null;
		oncopy: (text: string) => void;
		onsave: () => void;
		onverify: () => void;
		onadddomain: (domain: string) => Promise<boolean>;
		onremovedomain: (domain: string) => void;
		proxyConfig?: RunnerProxyConfig | null;
		flavor?: ProxyFlavor;
		upstream?: "loopback" | "bridge";
		route?: RunnerRouteCheck | null;
		onflavor?: (flavor: ProxyFlavor) => void;
		onupstream?: (upstream: "loopback" | "bridge") => void;
		ontestroute?: () => void;
		doctor?: HostingDoctorReport | null;
		applied?: string[];
		ondoctor?: () => void;
		onapplydoctor?: () => void;
	}

	let { hosting, form, busy = null, error = null, oncopy, onsave, onverify, onadddomain, onremovedomain, proxyConfig = null, flavor = "traefik", upstream = "loopback", route = null, onflavor, onupstream, ontestroute, doctor = null, applied = [], ondoctor, onapplydoctor }: Props = $props();
</script>

{#if hosting && form}
	<RunnerHostingSettings {hosting} {form} {busy} {error} {oncopy} {onsave} {onverify} {onadddomain} {onremovedomain} {proxyConfig} {flavor} {upstream} {route} {onflavor} {onupstream} {ontestroute} {doctor} {applied} {ondoctor} {onapplydoctor} sections />
{:else}
	<div class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)" data-runner-hosting-loading><Spinner size={10} />Loading the hosting settings…</div>
{/if}
