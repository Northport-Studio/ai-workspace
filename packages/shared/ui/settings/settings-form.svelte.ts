/**
 * The draft of a settings page that saves with a button (O8): what was loaded (`saved`), what the person has typed
 * (`draft`), which fields differ, and whether Save may run. The page makes one per section, passes `changed` and
 * `count` to `UnsavedBar`, and calls `save` with its own API call. Pages whose controls save as they change do not
 * need it.
 *
 *   const form = new SettingsForm({ name: org.name, slug: org.slug });
 *   form.set("name", "Northport");          // form.dirty, form.count === 1
 *   form.error("slug", "Use lowercase …");  // form.canSave === false
 *   await form.save((values) => api.put(…)) // saved = draft on success
 */

type Values = Record<string, unknown>;

/** Two values are the same setting: primitives by value, arrays and plain objects by their JSON. */
export function same(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	return JSON.stringify(a) === JSON.stringify(b);
}

/** The keys whose draft differs from what was saved. */
export function changedKeys<T extends Values>(saved: T, draft: T): (keyof T & string)[] {
	const keys = new Set([...Object.keys(saved), ...Object.keys(draft)]);
	return [...keys].filter((key) => !same(saved[key], draft[key])) as (keyof T & string)[];
}

export class SettingsForm<T extends Values> {
	/** What the server has. */
	saved = $state() as T;
	/** What is on screen. */
	draft = $state() as T;
	/** A field's problem in words; a field with one blocks Save. */
	errors = $state<Partial<Record<keyof T & string, string>>>({});
	/** Save is in flight. */
	saving = $state(false);
	/** Why the last save failed, in words. */
	failure = $state<string | null>(null);

	constructor(initial: T) {
		this.saved = structuredClone(initial);
		this.draft = structuredClone(initial);
	}

	/** The fields that differ, in the order of the saved object. */
	readonly changed = $derived(changedKeys(this.saved, this.draft));
	readonly count = $derived(this.changed.length);
	readonly dirty = $derived(this.changed.length > 0);
	readonly invalid = $derived(Object.values(this.errors).some(Boolean));
	/** Save is offered: something changed, nothing is wrong and no save is running. */
	readonly canSave = $derived(this.dirty && !this.invalid && !this.saving);

	/** Change one field of the draft. Its error goes with the old value. */
	set<K extends keyof T & string>(key: K, value: T[K]): void {
		this.draft = { ...this.draft, [key]: value };
		if (this.errors[key]) this.errors = { ...this.errors, [key]: undefined };
		this.failure = null;
	}

	/** Mark a field wrong (or right again with `null`). */
	error<K extends keyof T & string>(key: K, message: string | null): void {
		this.errors = { ...this.errors, [key]: message ?? undefined };
	}

	isChanged(key: keyof T & string): boolean {
		return this.changed.includes(key);
	}

	/** Back to what was saved. */
	discard(): void {
		this.draft = structuredClone($state.snapshot(this.saved) as T);
		this.errors = {};
		this.failure = null;
	}

	/** New values from the server (another tab saved, a refetch): a field the person has not touched follows them. */
	reset(next: T, { keepDraft = true }: { keepDraft?: boolean } = {}): void {
		const changed = keepDraft ? new Set<string>(this.changed) : new Set<string>();
		const draft = structuredClone(next) as Values;
		for (const key of changed) draft[key] = $state.snapshot(this.draft[key]);
		this.saved = structuredClone(next);
		this.draft = draft as T;
	}

	/**
	 * Run `write` with the draft; on success what was written becomes `saved`. A thrown error leaves the draft as it is
	 * and its message in `failure`. Returns whether it saved.
	 */
	async save(write: (values: T, changed: (keyof T & string)[]) => Promise<T | void>): Promise<boolean> {
		if (!this.canSave) return false;
		const values = $state.snapshot(this.draft) as T;
		const changed = [...this.changed];
		this.saving = true;
		this.failure = null;
		try {
			const result = await write(values, changed);
			const stored = structuredClone(result ?? values) as T;
			// A field typed into during the save stays a change; the others take what the server stored.
			const draft = { ...stored } as Values;
			for (const key of Object.keys(this.draft)) if (!same(this.draft[key], values[key])) draft[key] = $state.snapshot(this.draft[key]);
			this.saved = stored;
			this.draft = draft as T;
			return true;
		} catch (error) {
			this.failure = error instanceof Error ? error.message : String(error);
			return false;
		} finally {
			this.saving = false;
		}
	}
}
