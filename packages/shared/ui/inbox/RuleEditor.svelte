<script lang="ts" module>
	/** A rule as the editor edits it: every field a string or a flag, empty when unused. */
	export interface RuleDraft {
		name: string;
		senderDomain: string;
		sender: string;
		to: string;
		subjectContains: string;
		source: string;
		hasAttachment: boolean;
		folder: string;
		label: string;
		owner: string;
		fileIntoProject: string;
		replyDueHours: string;
		markRead: boolean;
		skipInbox: boolean;
	}
	export interface RulePreviewRow {
		id: string;
		subject: string;
		from: string;
		time: string;
	}
	export interface RuleOption {
		value: string;
		label: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Checkbox from "../Checkbox.svelte";
	import Icon from "../Icon.svelte";
	import TextField from "../TextField.svelte";
	import Select from "../controls/Select.svelte";

	/**
	 * A rule's editor on the Sources and rules page: what it matches (sender domain, sender, to, subject, source, has
	 * an attachment), what it does (file in a folder or project, a label, an owner, a reply due, mark read, skip the
	 * inbox) and a test on threads already in the inbox: "Matches 3 of 40" with the threads.
	 */
	interface Props {
		draft: RuleDraft;
		folders?: readonly RuleOption[];
		projects?: readonly RuleOption[];
		people?: readonly RuleOption[];
		sources?: readonly RuleOption[];
		/** The test's answer; null before the first test. */
		preview?: { scanned: number; rows: readonly RulePreviewRow[] } | null;
		testing?: boolean;
		saving?: boolean;
		error?: string | null;
		/** Editing a saved rule (Save) or a new one (Add rule). */
		saved?: boolean;
		onchange: (next: RuleDraft) => void;
		ontest?: () => void;
		onsave?: () => void;
		oncancel?: () => void;
	}

	let { draft, folders = [], projects = [], people = [], sources = [], preview = null, testing = false, saving = false, error = null, saved = false, onchange, ontest, onsave, oncancel }: Props = $props();

	const set = <K extends keyof RuleDraft>(key: K, value: RuleDraft[K]) => onchange({ ...draft, [key]: value });
	const none = (label: string, list: readonly RuleOption[]) => [{ value: "", label }, ...list];
</script>

<div class="p-card editor" data-rule-editor>
	<TextField label="Name" value={draft.name} placeholder="Vendor invoices" oninput={(v) => set("name", v)} />
	<fieldset>
		<legend class="p-label">When a thread</legend>
		<div class="grid">
			<TextField label="Comes from the domain" value={draft.senderDomain} placeholder="vendor.example" data={{ field: "senderDomain" }} oninput={(v) => set("senderDomain", v)} />
			<TextField label="Comes from" value={draft.sender} placeholder="billing@vendor.example" oninput={(v) => set("sender", v)} />
			<TextField label="Is sent to" value={draft.to} placeholder="support@" oninput={(v) => set("to", v)} />
			<TextField label="Has in the subject" value={draft.subjectContains} placeholder="Invoice" data={{ field: "subjectContains" }} oninput={(v) => set("subjectContains", v)} />
			<Select label="Comes in as" value={draft.source} options={none("Anything", sources)} onchange={(v) => set("source", v)} />
			<label class="check"><Checkbox checked={draft.hasAttachment} label="Has an attachment" onchange={(on) => set("hasAttachment", on)} /> Has an attachment</label>
		</div>
	</fieldset>
	<fieldset>
		<legend class="p-label">Then</legend>
		<div class="grid">
			<Select label="File in the folder" value={draft.folder} options={none("No folder", folders)} onchange={(v) => set("folder", v)} />
			<Select label="File in the project" value={draft.fileIntoProject} options={none("Keep its project", projects)} onchange={(v) => set("fileIntoProject", v)} />
			<Select label="Give it to" value={draft.owner} options={none("Nobody", people)} onchange={(v) => set("owner", v)} />
			<TextField label="Label it" value={draft.label} placeholder="billing" oninput={(v) => set("label", v)} />
			<TextField label="Reply due in hours" value={draft.replyDueHours} placeholder="24" oninput={(v) => set("replyDueHours", v.replace(/\D/g, ""))} />
			<label class="check"><Checkbox checked={draft.markRead} label="Mark it read" onchange={(on) => set("markRead", on)} /> Mark it read</label>
			<label class="check"><Checkbox checked={draft.skipInbox} label="Skip the inbox" onchange={(on) => set("skipInbox", on)} /> Skip the inbox (archive it)</label>
		</div>
	</fieldset>
	{#if error}<p class="p-sm err">{error}</p>{/if}
	<div class="foot">
		{#if ontest}<Button icon="flask-conical" loading={testing} onclick={ontest}>Test on my inbox</Button>{/if}
		<span class="p-ml-auto"></span>
		{#if oncancel}<Button variant="ghost" onclick={oncancel}>Cancel</Button>{/if}
		{#if onsave}<Button variant="primary" loading={saving} onclick={onsave}>{saved ? "Save" : "Add rule"}</Button>{/if}
	</div>
	{#if preview}
		<div class="preview" data-rule-preview>
			<p class="p-sm"><Icon name="flask-conical" class="p-i sm" /> Matches <b data-matches>{preview.rows.length}</b> of {preview.scanned} threads in the inbox</p>
			{#each preview.rows as r (r.id)}
				<div class="p-row" data-match={r.id}>
					<div class="p-row-main">
						<div class="p-row-line"><span class="p-row-from">{r.from}</span><span class="p-row-meta">{r.time}</span></div>
						<div class="p-row-line"><span class="p-row-title">{r.subject}</span></div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.editor {
		display: flex;
		flex-direction: column;
		gap: var(--s3);
		padding: var(--s4);
	}
	fieldset {
		border: 0;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--s2);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: var(--s2) var(--s3);
		align-items: end;
	}
	.check {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: var(--text-sm);
	}
	.foot {
		display: flex;
		gap: var(--s2);
		align-items: center;
	}
	.err {
		color: var(--danger);
		margin: 0;
	}
	.preview {
		border-top: 1px solid var(--line);
		padding-top: var(--s3);
	}
	.preview p {
		margin: 0 0 var(--s2);
	}
</style>
