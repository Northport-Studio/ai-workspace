import { randomToken } from "@yard/shared";

/** Short-lived, single-use values that survive a browser redirect (OAuth `state`). Held in memory. */
export class OneTimeStates<T> {
	private readonly values = new Map<string, { value: T; expiresAt: number }>();

	constructor(private readonly ttlMs = 10 * 60_000) {}

	issue(value: T): string {
		const now = Date.now();
		for (const [key, entry] of this.values) if (entry.expiresAt < now) this.values.delete(key);
		const token = randomToken(24);
		this.values.set(token, { value, expiresAt: now + this.ttlMs });
		return token;
	}

	/** The value without using it up; null when unknown or expired. */
	peek(token: string | undefined): T | null {
		if (!token) return null;
		const entry = this.values.get(token);
		if (!entry || entry.expiresAt < Date.now()) return null;
		return entry.value;
	}

	/** Replaces the value of a live token, keeping its expiry. */
	update(token: string, value: T): void {
		const entry = this.values.get(token);
		if (entry) entry.value = value;
	}

	/** Returns the value once; a second use, an unknown token or an expired one gives null. */
	consume(token: string | undefined): T | null {
		if (!token) return null;
		const entry = this.values.get(token);
		this.values.delete(token);
		return entry && entry.expiresAt >= Date.now() ? entry.value : null;
	}
}
