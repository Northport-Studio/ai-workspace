const KEY = "yard:review-digest";

function read(): boolean {
	try {
		return localStorage.getItem(KEY) === "on";
	} catch {
		return false;
	}
}

/**
 * Whether the review digest is computed and shown for this person. Off until they turn it on, kept in this
 * browser: the runner does no structural analysis for a project nobody asked it for.
 */
class DigestOptIn {
	enabled = $state(typeof localStorage === "undefined" ? false : read());

	set(on: boolean): void {
		this.enabled = on;
		try {
			localStorage.setItem(KEY, on ? "on" : "off");
		} catch {
			// Private mode: the choice lasts for this page only.
		}
	}
}

export const digestOptIn = new DigestOptIn();
