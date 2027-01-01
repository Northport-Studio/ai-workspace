/** You → Security (O11): the password, two-step sign-in, email codes and passkeys. The rules are `SecurityTabView`'s. */
import { SecurityTabView } from "#lib/account/security-tab.svelte.ts";
import { auth, type User } from "#lib/state/auth.svelte.ts";

export class SecuritySystem extends SecurityTabView {
	get user(): User | null {
		return auth.user;
	}
}

export const create = () => new SecuritySystem();
