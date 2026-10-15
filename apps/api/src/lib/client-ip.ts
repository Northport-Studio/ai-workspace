/**
 * The client's address behind trusted proxies, from `X-Forwarded-For`. Each proxy appends the address it got the
 * request from, so only the entries the trusted proxies added are true: `hops` from the right (one proxy: the last
 * entry). Anything left of them is what the client wrote itself, and keying a rate limit on it would let a client pick
 * a fresh key per request. Undefined when the header has fewer entries than that.
 */
export function forwardedClient(header: string | null | undefined, hops = 1): string | undefined {
	const entries = (header ?? "")
		.split(",")
		.map((e) => e.trim())
		.filter(Boolean);
	return entries.length >= hops ? entries[entries.length - hops] : undefined;
}
