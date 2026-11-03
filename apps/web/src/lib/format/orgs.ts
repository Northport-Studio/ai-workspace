/** `example.com`, as the API stores an allowed email domain: lowercase, no `@`. Null when it is not one. */
export function emailDomain(value: string): string | null {
	const domain = value.trim().toLowerCase().replace(/^@/, "");
	return /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain) ? domain : null;
}

/** The most domains an organization may restrict joining to. */
export const MAX_EMAIL_DOMAINS = 20;
