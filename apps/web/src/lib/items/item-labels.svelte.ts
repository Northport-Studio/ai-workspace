/**
 * An item's labels (wave 18): the org's labels and its project's, the ones the item carries (`item.labels`), picked
 * from a menu or made there and picked at once (`POST /orgs/{org}/labels`). Saving sends the whole set
 * (`PATCH /items/{id}` `labelIds`). The list filters on them with `label:<name>`.
 */
import type { Item, Label } from "@yard/shared/contract";

/** What it reads and calls: the API in the app (`items-api.ts`), fakes in tests. */
export interface ItemLabelsDeps {
	/** The org's labels and the project's. */
	list(org: string, project: string): Promise<Label[]>;
	create(org: string, body: { name: string; color: number; projectId: string | null }): Promise<Label>;
	/** Saves the item's set; answers the item. */
	save(itemId: string, labelIds: string[]): Promise<Item>;
	toast?: (text: string, tone?: "default" | "error") => void;
}

type Picked = NonNullable<Item["labels"]>[number];

const message = (err: unknown) => (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err));

/** The colour a new label gets: the first of the ten not taken yet, else by count. */
export function nextColor(labels: readonly Pick<Label, "color">[]): number {
	for (let c = 1; c <= 10; c++) if (!labels.some((l) => l.color === c)) return c;
	return (labels.length % 10) + 1;
}

export class ItemLabels {
	choices = $state.raw<Label[]>([]);
	loaded = $state(false);
	busy = $state<"save" | "create" | null>(null);
	error = $state<string | null>(null);

	constructor(
		readonly deps: ItemLabelsDeps,
		/** The item as the page has it now. */
		readonly item: () => Item | null,
		/** The saved item, for the page to take. */
		readonly onsaved: (item: Item) => void = () => {},
	) {}

	/** The labels it carries, by name. */
	get picked(): Picked[] {
		return this.item()?.labels ?? [];
	}
	get pickedIds(): string[] {
		return this.picked.map((l) => l.id);
	}
	get readOnly(): boolean {
		return !!this.item()?.deletedAt;
	}

	async load(): Promise<void> {
		const item = this.item();
		if (!item) return;
		try {
			this.choices = await this.deps.list(item.orgId, item.projectId);
			this.error = null;
		} catch (err) {
			this.error = message(err);
		} finally {
			this.loaded = true;
		}
	}

	/** Puts a label on, or takes it off. */
	async toggle(labelId: string): Promise<boolean> {
		const ids = this.pickedIds;
		return this.#save(ids.includes(labelId) ? ids.filter((id) => id !== labelId) : [...ids, labelId], "save");
	}

	/** Makes a label (the project's, or the whole org's) and puts it on. A name it has already just picks that one. */
	async create(name: string, scope: "project" | "org" = "project"): Promise<boolean> {
		const item = this.item();
		const text = name.trim();
		if (!item || !text || this.busy) return false;
		const same = this.choices.find((l) => l.name.toLowerCase() === text.toLowerCase());
		if (same) return this.pickedIds.includes(same.id) ? true : this.toggle(same.id);
		this.busy = "create";
		try {
			const made = await this.deps.create(item.orgId, { name: text, color: nextColor(this.choices), projectId: scope === "project" ? item.projectId : null });
			this.choices = [...this.choices, made].sort((a, b) => a.name.localeCompare(b.name));
			this.busy = null;
			return await this.#save([...this.pickedIds, made.id], "create");
		} catch (err) {
			this.error = message(err);
			this.deps.toast?.(`Could not make the label: ${this.error}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}

	async #save(labelIds: string[], busy: "save" | "create"): Promise<boolean> {
		const item = this.item();
		if (!item || this.readOnly || (this.busy && this.busy !== busy)) return false;
		this.busy = busy;
		try {
			this.onsaved(await this.deps.save(item.id, labelIds));
			this.error = null;
			return true;
		} catch (err) {
			this.error = message(err);
			this.deps.toast?.(`Could not change the labels: ${this.error}`, "error");
			return false;
		} finally {
			this.busy = null;
		}
	}
}
