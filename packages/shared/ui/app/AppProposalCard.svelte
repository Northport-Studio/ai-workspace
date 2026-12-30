<script lang="ts" module>
	export type AppProposalKind = "service" | "static" | "dockerfile" | "database";
	export type AppProposalAccess = "team" | "public" | "link";
	export type AppProposalLayer = "workspace" | "project";

	/**
	 * `proposed`: editable, with Save to, Confirm and Skip. `saving`: on its way. `saved`: in a layer (`savedText` says
	 * which). `skipped`: the person did not want it. `error`: the API refused it; still editable, the message inline.
	 */
	export type AppProposalState = "proposed" | "saving" | "saved" | "skipped" | "error";

	export interface AppProposalPort {
		name?: string;
		port: number;
		protocol?: "http" | "ws" | "tcp";
		public?: boolean;
		visibility?: AppProposalAccess;
	}

	/** The fields of an app spec the card edits; anything else rides along untouched (edit it as JSON). */
	export interface AppProposalSpec {
		kind: AppProposalKind;
		workdir?: string | null;
		setup?: string | null;
		build?: string | null;
		start?: string | null;
		baseImage?: string | null;
		publishDir?: string | null;
		file?: string | null;
		engine?: "postgres" | "mysql" | "redis" | null;
		version?: string | null;
		ports?: AppProposalPort[];
		dependsOn?: string[];
		databases?: { app: string; env: string }[];
		healthcheck?: { path?: string; intervalS?: number; graceS?: number } | null;
		visibility?: AppProposalAccess;
		/** Plain values and links to sibling apps (`{{app.api.url}}/api/v1`). Never a secret's value. */
		env?: Record<string, string>;
	}

	/**
	 * A secret the app needs, by name: never a value. With `generate`, one is made when the card is saved, unless the
	 * person switched it to pasting their own (`own`); without it, they type it after saving.
	 */
	export interface AppProposalSecret {
		name: string;
		generate?: { bytes?: number; encoding?: "base64" | "hex" | "base64url"; prefix?: string };
		own?: boolean;
		why?: string;
	}

	const LINK = /\{\{\s*app\.((?:[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/)?[a-z0-9-]+)\.(url|host)(?:\s*\|\s*urlencode)?\s*\}\}/g;

	/** The apps a value links to (`{{app.api.url}}`, `{{app.backend/api.url}}` in another repository), each with what it stands for. */
	export function envLinks(value: string): { app: string; field: "url" | "host" }[] {
		return [...value.matchAll(LINK)].map((m) => ({ app: m[1]!, field: m[2] as "url" | "host" }));
	}

	/** Another app proposed or set up for the same repository: what this one can depend on. */
	export interface AppProposalSibling {
		name: string;
		kind: AppProposalKind;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Select from "../controls/Select.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Tag from "../Tag.svelte";
	import TextArea from "../TextArea.svelte";
	import TextField from "../TextField.svelte";

	interface Props {
		name: string;
		repo: string;
		spec: AppProposalSpec;
		/** One line on what the agent saw. */
		why?: string;
		state: AppProposalState;
		/** The API's message (state `error`) or why the edit is not valid (any editable state). */
		error?: string | null;
		/** Other apps of the same repository, for "Depends on", "Databases" and the links in env values. */
		siblings?: AppProposalSibling[];
		/** Secrets proposed with the app: generated on save, or typed by the person afterwards. */
		secrets?: AppProposalSecret[];
		/** Where Confirm saves. */
		layer: AppProposalLayer;
		/** The project the setup was started from: "This project" is offered only with it. */
		projectName?: string | null;
		/** Saved state: e.g. `Saved to the workspace`, `Saved to project Checkout`. */
		savedText?: string;
		/** Edit as JSON is open, with this text. */
		json?: string | null;
		/** Viewers see the card without its buttons. */
		readOnly?: boolean;
		onname?: (name: string) => void;
		onchange?: (spec: AppProposalSpec) => void;
		onsecrets?: (secrets: AppProposalSecret[]) => void;
		onlayer?: (layer: AppProposalLayer) => void;
		/** Opens (with the current spec as text) or closes Edit as JSON. */
		onjson?: (open: boolean) => void;
		onjsontext?: (text: string) => void;
		onconfirm?: () => void;
		onskip?: () => void;
		/** Saved state: show the app where it now lives. */
		onopen?: () => void;
		/** Saved or skipped state: edit the card again (saving again replaces the config). */
		onreopen?: () => void;
	}

	let { name, repo, spec, why, state, error = null, siblings = [], secrets = [], layer, projectName = null, savedText = "Saved", json = null, readOnly = false, onname, onchange, onsecrets, onlayer, onjson, onjsontext, onconfirm, onskip, onopen, onreopen }: Props = $props();

	const KINDS: Record<AppProposalKind, string> = { service: "Service", static: "Static", dockerfile: "Dockerfile", database: "Database" };
	const editable = $derived(!readOnly && (state === "proposed" || state === "error"));
	const saving = $derived(state === "saving");
	const done = $derived(state === "saved" || state === "skipped");
	const ports = $derived(spec.ports ?? []);
	const dependsOn = $derived(spec.dependsOn ?? []);
	const databases = $derived(spec.databases ?? []);
	const others = $derived(siblings.filter((s) => s.name !== name));

	const set = (patch: Partial<AppProposalSpec>) => onchange?.({ ...spec, ...patch });
	/** A text field: empty is "not set". */
	const text = (key: "workdir" | "setup" | "build" | "start" | "baseImage" | "publishDir" | "file" | "version") => (value: string) => set({ [key]: value.trim() ? value : null });
	const setPort = (index: number, patch: Partial<AppProposalPort>) => set({ ports: ports.map((p, i) => (i === index ? { ...p, ...patch } : p)) });
	const portNumber = (value: string) => (value.trim() === "" ? Number.NaN : Number(value));
	const toggleDep = (dep: string) => set({ dependsOn: dependsOn.includes(dep) ? dependsOn.filter((d) => d !== dep) : [...dependsOn, dep] });
	const bound = (app: string) => databases.find((d) => d.app === app);
	const toggleDb = (app: string) => set({ databases: bound(app) ? databases.filter((d) => d.app !== app) : [...databases, { app, env: "DATABASE_URL" }] });
	const setDbEnv = (app: string, env: string) => set({ databases: databases.map((d) => (d.app === app ? { ...d, env } : d)) });
	const setHealth = (path: string) => set({ healthcheck: path.trim() ? { ...(spec.healthcheck ?? {}), path } : null });
	const env = $derived(Object.entries(spec.env ?? {}));
	/** Rebuilds the env in the same order with one row changed; a name another row already has is not taken. */
	const setEnv = (index: number, name: string, value: string) => {
		if (env.some(([other], i) => i !== index && other === name)) return;
		set({ env: Object.fromEntries(env.map((row, i) => (i === index ? [name, value] : row))) });
	};
	const addEnv = () => {
		let name = "NAME";
		for (let n = 2; env.some(([other]) => other === name); n++) name = `NAME_${n}`;
		set({ env: { ...(spec.env ?? {}), [name]: "" } });
	};
	const known = (app: string) => siblings.some((s) => s.name === app);
	const setSecret = (index: number, patch: Partial<AppProposalSecret>) => onsecrets?.(secrets.map((s, i) => (i === index ? { ...s, ...patch } : s)));
	const generated = (s: AppProposalSecret) => !!s.generate && !s.own;
	const format = (g: NonNullable<AppProposalSecret["generate"]>) => `${g.prefix ? `${g.prefix} then ` : ""}${g.bytes ?? 32} random bytes, ${g.encoding ?? "base64"}`;
	/** A port's own access, else the app's. */
	const access = (port: AppProposalPort): AppProposalAccess => port.visibility ?? spec.visibility ?? "team";

	/** The commands and paths each kind uses. */
	const FIELDS: Record<AppProposalKind, { key: "workdir" | "setup" | "build" | "start" | "baseImage" | "publishDir" | "file"; label: string; placeholder: string }[]> = {
		service: [
			{ key: "workdir", label: "Directory", placeholder: "the repository root" },
			{ key: "setup", label: "Setup", placeholder: "bun install" },
			{ key: "build", label: "Build", placeholder: "none" },
			{ key: "start", label: "Start", placeholder: "bun run start" },
			{ key: "baseImage", label: "Base image", placeholder: "the computer's default" },
		],
		static: [
			{ key: "workdir", label: "Directory", placeholder: "the repository root" },
			{ key: "build", label: "Build", placeholder: "bun run build" },
			{ key: "publishDir", label: "Publish directory", placeholder: "dist" },
		],
		dockerfile: [
			{ key: "workdir", label: "Directory", placeholder: "the repository root" },
			{ key: "file", label: "Dockerfile", placeholder: "Dockerfile" },
		],
		database: [],
	};

	const LAYERS = $derived([...(projectName ? [{ value: "project", label: "This project" }] : []), { value: "workspace", label: "Whole workspace" }]);
	const ENGINES = [
		{ value: "postgres", label: "Postgres" },
		{ value: "mysql", label: "MySQL" },
		{ value: "redis", label: "Redis" },
	];
	const ACCESS = [
		{ value: "team", label: "Team" },
		{ value: "link", label: "Link" },
		{ value: "public", label: "Public" },
	];
	const ACCESS_WORDS: Record<AppProposalAccess, string> = { team: "Team: Yard sign-in", link: "Link: anyone with the link, at a random address", public: "Public: anyone" };
</script>

<!-- An app the agent proposes: edited here, saved to a layer only when the person confirms it. -->
<div class={cx("flex flex-col gap-3 rounded-(--r-3) border bg-(--panel) p-3 text-fg", done ? "border-line" : "border-line-strong")} data-app-proposal="{repo}/{name}" data-app-proposal-state={state}>
	<div class="flex flex-col gap-1">
		<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{done ? (state === "saved" ? "App set up" : "App skipped") : "Set up an app"}</span>
		<div class="flex flex-wrap items-center gap-2">
			{#if editable}
				<TextField size="sm" mono label="Name" value={name} class="w-[200px] max-w-full" oninput={(value) => onname?.(value)} />
			{:else}
				<span class="min-w-0 break-all text-(length:--text-md)/(--lh) font-semibold">{name}</span>
			{/if}
			<span class="flex flex-wrap items-center gap-1.5 self-end pb-1">
				<Tag>{KINDS[spec.kind]}</Tag>
				<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)" data-app-proposal-repo>{repo}</span>
			</span>
		</div>
		{#if why && !done}<span class="break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-app-proposal-why>{why}</span>{/if}
	</div>

	{#if done}
		<span class="flex items-start gap-2 break-words text-(length:--text-md)/(--lh)" role="status" data-app-proposal-result>
			{#if state === "saved"}<Icon name="circle-check" size={16} class="mt-1 flex-none text-ok-text" />{/if}
			<span class="min-w-0">{state === "saved" ? savedText : "Skipped. Nothing was saved."}</span>
		</span>
		{#if !readOnly && (onopen || onreopen)}
			<div class="flex flex-wrap items-center justify-end gap-2">
				{#if onreopen}<Button variant="ghost" size="md" onclick={() => onreopen()}>{state === "saved" ? "Change and save again" : "Set it up after all"}</Button>{/if}
				{#if state === "saved" && onopen}<Button variant="secondary" size="md" onclick={() => onopen()}>Open Apps</Button>{/if}
			</div>
		{/if}
	{:else if json !== null && editable}
		<TextArea label="App spec (JSON)" rows={12} value={json} class="font-mono" oninput={(value) => onjsontext?.(value)} />
	{:else}
		<div class="grid grid-cols-1 gap-2 sm:grid-cols-2" data-app-proposal-fields>
			{#if spec.kind === "database"}
				<Select size="sm" full label="Engine" value={spec.engine ?? ""} placeholder="Pick one" options={ENGINES} disabled={!editable} onchange={(value) => set({ engine: value as AppProposalSpec["engine"] })} />
				<TextField size="sm" mono label="Version" value={spec.version ?? ""} placeholder="latest" disabled={!editable} oninput={text("version")} />
			{:else}
				{#each FIELDS[spec.kind] as field (field.key)}
					<TextField size="sm" mono label={field.label} value={spec[field.key] ?? ""} placeholder={field.placeholder} disabled={!editable} class={field.key === "start" || field.key === "setup" || field.key === "build" ? "sm:col-span-2" : ""} oninput={text(field.key)} />
				{/each}
			{/if}
		</div>

		{#if spec.kind !== "database" || ports.length > 0}
			<div class="flex flex-col gap-1.5" data-app-proposal-ports>
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Ports and URL access</span>
				{#each ports as port, i (i)}
					<div class="flex flex-wrap items-end gap-2" data-app-proposal-port={i}>
						<TextField size="sm" mono label="Name" value={port.name ?? "web"} disabled={!editable} class="w-[110px]" oninput={(value) => setPort(i, { name: value })} />
						<TextField size="sm" mono label="Port" value={Number.isFinite(port.port) ? String(port.port) : ""} disabled={!editable} class="w-[90px]" oninput={(value) => setPort(i, { port: portNumber(value) })} />
						{#if port.protocol === "tcp" || port.public === false}
							<span class="pb-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Other apps only</span>
						{:else if editable}
							<Segmented label={`Who may open the ${port.name ?? "web"} URL`} items={ACCESS} value={access(port)} onchange={(value) => setPort(i, { visibility: value as AppProposalAccess })} />
						{:else}
							<span class="pb-2 text-(length:--text-sm)/(--lh) text-(--text-2)">{ACCESS_WORDS[access(port)]}</span>
						{/if}
						{#if editable}<Button variant="ghost" size="sm" label={`Remove port ${port.name ?? "web"}`} onclick={() => set({ ports: ports.filter((_, j) => j !== i) })}><Icon name="x" size={14} /></Button>{/if}
					</div>
				{:else}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">No ports.</span>
				{/each}
				{#if editable}
					<span><Button variant="ghost" size="sm" onclick={() => set({ ports: [...ports, { name: ports.length ? `port-${ports.length + 1}` : "web", port: 3000 }] })}>Add a port</Button></span>
				{/if}
			</div>
		{/if}

		{#if spec.kind !== "database"}
			<TextField size="sm" mono label="Health check" value={spec.healthcheck?.path ?? ""} placeholder="none (a TCP connect)" hint="An HTTP path on the first public port, e.g. /health." disabled={!editable} oninput={setHealth} />
		{/if}

		{#if others.length > 0 && spec.kind !== "database"}
			<div class="flex flex-col gap-1.5" data-app-proposal-depends>
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Depends on</span>
				<div class="flex flex-wrap gap-1.5">
					{#each others as other (other.name)}
						{@const on = dependsOn.includes(other.name)}
						<button type="button" aria-pressed={on} disabled={!editable} data-app-proposal-dep={other.name} class={cx("inline-flex h-7 items-center gap-1 rounded-(--r-2) border px-2 font-mono text-(length:--text-sm)/(--lh) transition-colors duration-150 disabled:opacity-60", on ? "border-fg bg-(--press) text-fg" : "border-line bg-(--panel) text-(--text-2) hover:bg-(--hover)")} onclick={() => toggleDep(other.name)}>
							{#if on}<Icon name="check" size={12} class="flex-none" />{/if}{other.name}
						</button>
					{/each}
				</div>
			</div>
		{/if}

		{#if others.some((o) => o.kind === "database") || databases.length > 0}
			<div class="flex flex-col gap-1.5" data-app-proposal-databases>
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Databases</span>
				{#each others.filter((o) => o.kind === "database" || bound(o.name)) as db (db.name)}
					{@const binding = bound(db.name)}
					<div class="flex flex-wrap items-center gap-2">
						<button type="button" aria-pressed={!!binding} disabled={!editable} class={cx("inline-flex h-7 items-center gap-1 rounded-(--r-2) border px-2 font-mono text-(length:--text-sm)/(--lh) transition-colors duration-150 disabled:opacity-60", binding ? "border-fg bg-(--press) text-fg" : "border-line bg-(--panel) text-(--text-2) hover:bg-(--hover)")} onclick={() => toggleDb(db.name)}>
							{#if binding}<Icon name="check" size={12} class="flex-none" />{/if}{db.name}
						</button>
						{#if binding}
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">URL in</span>
							<TextField size="sm" mono label={`Variable for ${db.name}`} value={binding.env} disabled={!editable} class="w-[180px]" oninput={(value) => setDbEnv(db.name, value)} />
						{/if}
					</div>
				{/each}
			</div>
		{/if}

		{#if spec.kind !== "database" && (env.length > 0 || editable)}
			<div class="flex flex-col gap-1.5" data-app-proposal-env>
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Env</span>
				{#each env as [key, value], i (i)}
					{@const links = envLinks(value)}
					<div class="flex flex-col gap-0.5" data-app-proposal-env-row={key}>
						<div class="flex flex-wrap items-end gap-2">
							<TextField size="sm" mono label="Name" value={key} disabled={!editable} class="w-[200px] max-w-full" oninput={(next) => setEnv(i, next.trim(), value)} />
							<TextField size="sm" mono label="Value" value={value} disabled={!editable} class="min-w-[180px] flex-1" oninput={(next) => setEnv(i, key, next)} />
							{#if editable}<Button variant="ghost" size="sm" label={`Remove ${key}`} onclick={() => set({ env: Object.fromEntries(env.filter((_, j) => j !== i)) })}><Icon name="x" size={14} /></Button>{/if}
						</div>
						{#each links as link (`${link.app}.${link.field}`)}
							{#if known(link.app)}
								<span class="text-(length:--text-sm)/(--lh) text-(--text-2)" data-app-proposal-env-link={link.app}>→ {link.app} {link.field === "url" ? "URL" : "host"}{link.field === "url" ? ", filled in when the app starts" : " on the project's network"}</span>
							{:else}
								<span class="text-(length:--text-sm)/(--lh) text-danger-text" data-app-proposal-env-link={link.app}>→ {link.app}: no app of that name in {repo}</span>
							{/if}
						{/each}
					</div>
				{:else}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">No values of its own.</span>
				{/each}
				{#if editable}
					<span><Button variant="ghost" size="sm" onclick={addEnv}>Add a variable</Button></span>
				{/if}
			</div>
		{/if}

		{#if secrets.length > 0}
			<div class="flex flex-col gap-1.5" data-app-proposal-secrets>
				<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Secrets</span>
				{#each secrets as secret, i (secret.name)}
					<div class="flex flex-wrap items-center gap-x-2 gap-y-0.5" data-app-proposal-secret={secret.name} data-app-proposal-secret-mode={generated(secret) ? "generate" : "own"}>
						<span class="min-w-0 break-all font-mono text-(length:--text-sm)/(--lh) text-fg">{secret.name}</span>
						{#if generated(secret)}
							<Tag>Generated on save</Tag>
						{:else}
							<Tag class="text-warn-text">You set this after saving</Tag>
						{/if}
						<span class="flex-1"></span>
						{#if editable && secret.generate}
							<Button variant="ghost" size="sm" onclick={() => setSecret(i, { own: !secret.own })}>{secret.own ? "Generate it" : "I'll paste my own"}</Button>
						{/if}
						{#if editable}<Button variant="ghost" size="sm" label={`Leave out ${secret.name}`} onclick={() => onsecrets?.(secrets.filter((_, j) => j !== i))}><Icon name="x" size={14} /></Button>{/if}
						{#if secret.why || generated(secret)}
							<span class="w-full break-words text-(length:--text-sm)/(--lh) text-(--text-2)">{[generated(secret) ? format(secret.generate!) : "", secret.why ?? ""].filter(Boolean).join(". ")}</span>
						{/if}
					</div>
				{/each}
				<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Values never appear here or in the chat. A name that already has a value for this app is left as it is.</span>
			</div>
		{/if}
	{/if}

	{#if !done}
		{#if error}<span class="break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-app-proposal-error>{error}</span>{/if}
		{#if !readOnly}
			<div class="flex flex-wrap items-center gap-2 border-t border-line pt-3">
				<Button variant="ghost" size="sm" disabled={saving} onclick={() => onjson?.(json === null)}>{json === null ? "Edit as JSON" : "Back to the form"}</Button>
				<span class="flex-1"></span>
				{#if LAYERS.length > 1}
					<Segmented label="Save to" items={LAYERS} value={layer} onchange={(value) => onlayer?.(value as AppProposalLayer)} />
				{:else}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Saves to the whole workspace</span>
				{/if}
				<Button variant="ghost" size="md" disabled={saving} onclick={() => onskip?.()}>Skip</Button>
				<Button variant="secondary" size="md" loading={saving} disabled={saving} onclick={() => onconfirm?.()}>Confirm</Button>
			</div>
		{/if}
	{/if}
</div>
