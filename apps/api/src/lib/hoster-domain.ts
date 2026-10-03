import type { Env } from "../env.ts";

/** A hoster's domain, lowercased, or null when it is malformed or the app's own domain or a parent of it (apps there could read its cookies). */
export function hosterDomain(env: Pick<Env, "PUBLIC_API_URL" | "PUBLIC_WEB_URL" | "COOKIE_DOMAIN">, raw: string): string | null {
	const domain = raw.trim().toLowerCase();
	const own = [env.PUBLIC_API_URL, env.PUBLIC_WEB_URL].map((u) => new URL(u).hostname);
	if (!/^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$|^localhost$/.test(domain)) return null;
	if (domain === "localhost") return domain;
	if (own.some((h) => h === domain || h.endsWith(`.${domain}`))) return null;
	if (env.COOKIE_DOMAIN && env.COOKIE_DOMAIN.replace(/^\./, "").endsWith(domain)) return null;
	return domain;
}
