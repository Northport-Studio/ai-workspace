<script lang="ts">
	import type { SchemaTable } from "@yard/shared/doc";
	import { SchemaBlock } from "@yard/shared/ui";

	let { editable = true, sample = "Salons", expanded = false }: { editable?: boolean; sample?: string; expanded?: boolean } = $props();

	const USERS: SchemaTable = {
		name: "users",
		note: "Who signs in",
		fields: [
			{ name: "id", type: "uuid", constraints: "pk", note: "" },
			{ name: "email", type: "text", constraints: "unique, not null", note: "Sign-in address" },
			{ name: "password_hash", type: "text", constraints: "", note: "Bun.password, argon2id" },
			{ name: "google_sub", type: "text", constraints: "unique", note: "" },
			{ name: "is_staff", type: "boolean", constraints: "not null", note: "Default false" },
		],
	};

	const SAMPLES: Record<string, SchemaTable[]> = {
		Salons: [
			USERS,
			{
				name: "salons",
				note: "One per business",
				fields: [
					{ name: "id", type: "uuid", constraints: "pk", note: "" },
					{ name: "timezone", type: "text", constraints: "not null", note: "Europe/Berlin" },
					{ name: "bank_reference_prefix", type: "text", constraints: "", note: "A" },
				],
			},
			{
				name: "memberships",
				note: "",
				fields: [
					{ name: "salon_id", type: "uuid", constraints: "not null, → salons", note: "Index starts with it" },
					{ name: "user_id", type: "uuid", constraints: "not null, → users", note: "" },
					{ name: "role", type: "owner or staff", constraints: "not null", note: "" },
				],
			},
		],
		"One table": [USERS],
		"Long table": [
			{
				name: "bookings",
				note: "One visit, booked online or at the desk",
				fields: [
					{ name: "id", type: "uuid", constraints: "pk", note: "" },
					{ name: "salon_id", type: "uuid", constraints: "not null, → salons", note: "" },
					{ name: "client_id", type: "uuid", constraints: "→ clients", note: "Empty for a walk-in" },
					{ name: "staff_id", type: "uuid", constraints: "not null, → users", note: "" },
					{ name: "starts_at", type: "timestamptz", constraints: "not null", note: "" },
					{ name: "minutes", type: "integer", constraints: "not null", note: "" },
					{ name: "status", type: "booked, done or cancelled", constraints: "not null", note: "" },
					{ name: "created_at", type: "timestamptz", constraints: "default now()", note: "" },
				],
			},
		],
		Empty: [],
	};

	// The story keeps the tables the block hands back, as the doc's node does.
	let tables = $state<SchemaTable[]>([]);
	$effect.pre(() => {
		tables = SAMPLES[sample] ?? [];
	});
</script>

<SchemaBlock {tables} {editable} {expanded} onchange={(next) => (tables = next)} />
