import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { type VaultHolder, VaultState } from "#lib/state/vault.svelte.ts";
import { VaultNamesState } from "#lib/vault/vault.svelte.ts";

/** Organization settings, Vault: setting it up, approving, rotating, resetting and revoking. Create while the section starts. */
export class VaultSectionView {
	readonly vault: VaultState;
	/** The login vault and named secrets beside it (A65). */
	readonly names: VaultNamesState;
	revoking = $state<VaultHolder | null>(null);
	rotating = $state(false);
	resetting = $state(false);

	constructor(orgState: () => OrgState) {
		this.vault = new VaultState(() => orgState().org?.id);
		this.names = new VaultNamesState(() => orgState().org?.id, (text, tone) => toasts.show(text, tone === "error" ? "error" : undefined));
		$effect(() => {
			if (orgState().org?.id) {
				void this.vault.load();
				void this.names.load();
			}
		});
	}

	setUp = async () => {
		if (await this.vault.setUp()) toasts.show("Vault set up");
		else toasts.show(this.vault.error ?? "Could not set up the vault", "error");
	};

	approve = async (runnerId: string, name: string) => {
		if (await this.vault.approve(runnerId)) toasts.show(`${name} can open this organization's secrets`);
		else toasts.show(this.vault.error ?? "Could not approve vault access", "error");
	};

	confirmRotate = async () => {
		const ok = await this.vault.rotate();
		this.rotating = false;
		if (ok) toasts.show("Vault rotated: every secret is sealed to the new key");
		else toasts.show(this.vault.error ?? "Could not rotate the vault", "error");
	};

	confirmReset = async () => {
		const ok = await this.vault.reset();
		this.resetting = false;
		if (ok) toasts.show("Vault reset: enter the secrets that were sealed to the old one again");
		else toasts.show(this.vault.error ?? "Could not reset the vault", "error");
	};

	confirmRevoke = async () => {
		if (!this.revoking) return;
		const name = this.revoking.name;
		const ok = await this.vault.revoke(this.revoking.runnerId);
		this.revoking = null;
		if (ok) toasts.show(`${name} no longer has vault access`);
		else toasts.show(this.vault.error ?? "Could not revoke vault access", "error");
	};
}
