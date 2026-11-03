import { goto } from "$app/navigation";
import { auth } from "#lib/state/auth.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

/** Account → Profile: the name form and signing out. Create while the tab starts. */
export class ProfileTabView {
	name = $state(auth.user?.name ?? "");
	/** Which form was submitted last: its button spins and it shows `error`. */
	active = $state<"profile" | "signout" | null>(null);

	constructor() {
		auth.clearError();
	}

	get busy(): boolean {
		return auth.busy;
	}

	get error(): string | null {
		return auth.error;
	}

	saveProfile = async (event: SubmitEvent) => {
		event.preventDefault();
		if (auth.busy || !this.name.trim()) return;
		this.active = "profile";
		if (await auth.updateProfile(this.name.trim())) {
			this.name = auth.user?.name ?? this.name;
			toasts.show("Profile saved");
		}
	};

	signOut = async () => {
		if (auth.busy) return;
		this.active = "signout";
		if (await auth.signOut()) await goto("/signin");
	};
}
