<script lang="ts">
	import type { Assertion, ComparisonOperator } from "../../src/contract/monitors.ts";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Select from "../controls/Select.svelte";

	interface Props {
		assertions: Assertion[];
		/** The whole list after a change. */
		onchange: (assertions: Assertion[]) => void;
		disabled?: boolean;
	}

	let { assertions, onchange, disabled = false }: Props = $props();

	type Kind = Assertion["type"];
	const KINDS: { value: Kind; label: string }[] = [
		{ value: "status_code", label: "Status code" },
		{ value: "response_time", label: "Response time" },
		{ value: "field_exists", label: "Body field exists" },
		{ value: "field_equals", label: "Body field equals" },
		{ value: "condition", label: "Condition" },
		{ value: "response_schema", label: "JSON schema" },
	];
	const OPERATORS: { value: ComparisonOperator; label: string; unary?: true }[] = [
		{ value: "equals", label: "equals" },
		{ value: "not_equals", label: "does not equal" },
		{ value: "contains", label: "contains" },
		{ value: "not_contains", label: "does not contain" },
		{ value: "starts_with", label: "starts with" },
		{ value: "ends_with", label: "ends with" },
		{ value: "gt", label: "is greater than" },
		{ value: "gte", label: "is at least" },
		{ value: "lt", label: "is less than" },
		{ value: "lte", label: "is at most" },
		{ value: "matches_regex", label: "matches" },
		{ value: "not_matches_regex", label: "does not match" },
		{ value: "type_is", label: "is of type" },
		{ value: "is_null", label: "is null", unary: true },
		{ value: "is_not_null", label: "is not null", unary: true },
		{ value: "is_defined", label: "is defined", unary: true },
		{ value: "is_undefined", label: "is undefined", unary: true },
		{ value: "is_nullish", label: "is null or missing", unary: true },
		{ value: "is_not_nullish", label: "is set", unary: true },
		{ value: "is_truthy", label: "is true", unary: true },
		{ value: "is_falsy", label: "is false", unary: true },
		{ value: "is_empty", label: "is empty", unary: true },
		{ value: "is_not_empty", label: "is not empty", unary: true },
	];

	const fresh = (kind: Kind): Assertion => {
		switch (kind) {
			case "status_code":
				return { type: kind, expected: 200 };
			case "response_time":
				return { type: kind, maxMs: 2000 };
			case "field_exists":
				return { type: kind, path: "id" };
			case "field_equals":
				return { type: kind, path: "status", expected: "ok" };
			case "condition":
				return { type: kind, left: "{{steps.0.body.ok}}", operator: "equals", right: "true" };
			case "response_schema":
				return { type: kind, schema: { type: "object" } };
		}
	};

	const set = (index: number, next: Assertion) => onchange(assertions.map((a, i) => (i === index ? next : a)));
	const remove = (index: number) => onchange(assertions.filter((_, i) => i !== index));

	/** A typed value: a number or `true` reads as one, anything else as text. */
	const parsed = (text: string): unknown => {
		try {
			return JSON.parse(text);
		} catch {
			return text;
		}
	};
	const shown = (value: unknown): string => (typeof value === "string" ? value : JSON.stringify(value ?? null));

	let schemaErrors = $state<Record<number, string>>({});
	function setSchema(index: number, text: string) {
		try {
			const schema = JSON.parse(text);
			if (!schema || typeof schema !== "object" || Array.isArray(schema)) throw new Error("not an object");
			schemaErrors = { ...schemaErrors, [index]: "" };
			set(index, { type: "response_schema", schema });
		} catch {
			schemaErrors = { ...schemaErrors, [index]: "Write the schema as a JSON object." };
		}
	}

	const INPUT = "h-10 w-full min-w-0 rounded-(--r-2) border border-(--line-strong) bg-(--panel) px-3 text-(length:--text-sm)/(--lh) text-fg placeholder:text-(--text-2) disabled:opacity-60";
</script>

<div class="flex flex-col gap-2" data-assertion-editor>
	{#each assertions as assertion, i (i)}
		<div class="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-start gap-2 max-sm:grid-cols-[minmax(0,1fr)_auto]" data-assertion={assertion.type}>
			<Select value={assertion.type} options={KINDS} label="Check {i + 1}" hideLabel full {disabled} onchange={(v) => set(i, fresh(v as Kind))} />
			<div class="flex min-w-0 flex-wrap items-center gap-2 max-sm:col-span-2 max-sm:row-start-2">
				{#if assertion.type === "status_code"}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">equals</span>
					<input class="{INPUT} max-w-28 font-mono" type="number" inputmode="numeric" aria-label="Expected status code" value={assertion.expected} {disabled} onchange={(e) => set(i, { ...assertion, expected: Number(e.currentTarget.value) || 200 })} />
				{:else if assertion.type === "response_time"}
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">below</span>
					<input class="{INPUT} max-w-28 font-mono" type="number" inputmode="numeric" aria-label="Most milliseconds" value={assertion.maxMs} {disabled} onchange={(e) => set(i, { ...assertion, maxMs: Math.max(1, Number(e.currentTarget.value) || 2000) })} />
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">ms</span>
				{:else if assertion.type === "field_exists"}
					<input class="{INPUT} flex-1 font-mono" aria-label="Field of the body" placeholder="order.id" value={assertion.path} {disabled} onchange={(e) => set(i, { ...assertion, path: e.currentTarget.value })} />
				{:else if assertion.type === "field_equals"}
					<input class="{INPUT} min-w-32 flex-1 font-mono" aria-label="Field of the body" placeholder="status" value={assertion.path} {disabled} onchange={(e) => set(i, { ...assertion, path: e.currentTarget.value })} />
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">equals</span>
					<input class="{INPUT} min-w-24 flex-1 font-mono" aria-label="Expected value" value={shown(assertion.expected)} {disabled} onchange={(e) => set(i, { ...assertion, expected: parsed(e.currentTarget.value) })} />
				{:else if assertion.type === "condition"}
					{@const op = OPERATORS.find((o) => o.value === assertion.operator)}
					<input class="{INPUT} min-w-32 flex-1 font-mono" aria-label="Value to check" placeholder={"{{steps.0.body.total}}"} value={assertion.left} {disabled} onchange={(e) => set(i, { ...assertion, left: e.currentTarget.value })} />
					<div class="w-44 flex-none"><Select value={assertion.operator} options={OPERATORS} label="Comparison" hideLabel full {disabled} onchange={(v) => set(i, { ...assertion, operator: v as ComparisonOperator, right: OPERATORS.find((o) => o.value === v)?.unary ? undefined : (assertion.right ?? "") })} /></div>
					{#if !op?.unary}
						<input class="{INPUT} min-w-24 flex-1 font-mono" aria-label="Compared with" value={assertion.right ?? ""} {disabled} onchange={(e) => set(i, { ...assertion, right: e.currentTarget.value })} />
					{/if}
				{:else if assertion.type === "response_schema"}
					<div class="flex w-full flex-col gap-1">
						<textarea class="{INPUT} h-auto resize-y py-2 font-mono" rows="5" aria-label="JSON schema" spellcheck="false" {disabled} onchange={(e) => setSchema(i, e.currentTarget.value)}>{JSON.stringify(assertion.schema, null, 2)}</textarea>
						{#if schemaErrors[i]}<span class="text-(length:--text-sm)/(--lh) text-danger-text" role="alert">{schemaErrors[i]}</span>{/if}
					</div>
				{/if}
			</div>
			{#if !disabled}
				<IconButton label="Remove check {i + 1}" size={40} variant="bare" onclick={() => remove(i)}><Icon name="x" size={16} /></IconButton>
			{/if}
		</div>
	{:else}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No checks yet. A step without checks passes whenever it gets an answer.</p>
	{/each}
	{#if !disabled}
		<div><Button variant="secondary" size="sm" onclick={() => onchange([...assertions, fresh(assertions.some((a) => a.type === "status_code") ? "field_exists" : "status_code")])}><Icon name="plus" size={16} />Add check</Button></div>
	{/if}
</div>
