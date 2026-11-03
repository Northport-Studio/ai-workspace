/** The buckets panel's actions and what each says: what `BucketsPanel` draws over `BucketsState`. */
import type { BucketsState, StorageBucket } from "#lib/state/buckets.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export function bucketsPanel(buckets: () => BucketsState) {
	let removing = $state<StorageBucket | null>(null);

	async function act(promise: Promise<boolean>, done: string) {
		if (await promise) toasts.show(done);
		else toasts.show(buckets().error ?? "That did not work", "error");
	}

	/** The Add bucket form: only success is said here; the dialog shows the error itself. */
	async function add() {
		if (await buckets().add()) toasts.show("Bucket added");
	}

	async function confirmRemove() {
		if (!removing) return;
		await act(buckets().remove(removing), "Bucket removed");
		removing = null;
	}

	return {
		get removing() { return removing; },
		set removing(value) { removing = value; },
		act,
		add,
		confirmRemove,
	};
}
