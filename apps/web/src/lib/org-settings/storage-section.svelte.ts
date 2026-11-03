import { retentionDays } from "#lib/format/retention.ts";
import { BucketsState } from "#lib/state/buckets.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { StorageState } from "#lib/state/storage.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Organization settings, Storage & git: the bucket settings, the org's buckets, retention. Call while the section starts. */
export function storageSection(orgState: () => OrgState) {
	const storage = new StorageState(() => orgState().org?.id);
	const buckets = new BucketsState(() => {
		const org = orgState().org;
		return org ? { kind: "org", orgId: org.id } : null;
	});

	$effect(() => {
		if (orgState().org?.id && orgState().isAdmin) {
			void storage.load();
			void buckets.load();
		}
	});

	async function save() {
		if (await storage.save()) toasts.show("Storage settings saved");
	}

	async function setRetention(value: string) {
		const state = orgState();
		if (await state.update({ retentionDays: retentionDays(value) })) toasts.show("Retention updated");
		else toasts.show(state.error ?? "Could not update retention", "error");
	}

	return { storage, buckets, save, setRetention };
}
