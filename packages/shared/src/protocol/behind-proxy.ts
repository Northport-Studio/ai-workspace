/**
 * Config a runner behind another reverse proxy needs in that proxy: one block per verified domain that sends
 * `*.<domain>` (and the bare domain) to the runner's listen address. Pure functions, used by the API (the settings
 * page) and the runner (its doctor). Every input is validated first and never reaches the output unchecked: a domain
 * and an upstream cannot carry a backtick, a quote or a newline into the file. Nothing here holds a token.
 */
import { isPrivateHost } from "./hosting.ts";

export type ProxyFlavor = "traefik" | "nginx" | "caddy";
export const PROXY_FLAVORS: ProxyFlavor[] = ["traefik", "nginx", "caddy"];

export interface BehindInput {
	/** A verified domain (`apps.example.com`). */
	domain: string;
	/** Where the other proxy sends traffic: the runner's listen address, `host:port`. */
	upstream: string;
	/** Wildcard certificate and router (`*.domain`). On by default. */
	wildcard?: boolean;
	/** Traefik: the entrypoint of the front proxy that serves https. Coolify's is `https`. */
	entryPoint?: string;
	/** Traefik: the front proxy's certificate resolver, only when it issues certificates. Coolify's is `letsencrypt`. */
	certResolver?: string | null;
}

export class BehindConfigError extends Error {}

const HOST = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const UPSTREAM = /^(\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\]|[a-z0-9.-]+):(\d{1,5})$/;
const NAME = /^[a-z][a-z0-9_-]{0,31}$/;

/** Throws `BehindConfigError` for anything that is not a plain domain, a private `host:port`, or a plain name. */
export function validateBehind(i: BehindInput): { domain: string; upstream: string; host: string; port: number; entryPoint: string; certResolver: string | null; wildcard: boolean } {
	const domain = i.domain.trim().toLowerCase();
	if (!HOST.test(domain)) throw new BehindConfigError(`"${i.domain.slice(0, 80)}" is not a domain name.`);
	const upstream = i.upstream.trim().toLowerCase();
	const m = UPSTREAM.exec(upstream);
	if (!m) throw new BehindConfigError("The upstream must be host:port, such as 127.0.0.1:8443.");
	const host = m[1]!;
	const port = Number(m[2]);
	if (port < 1 || port > 65535) throw new BehindConfigError("The upstream's port must be between 1 and 65535.");
	if (host === "0.0.0.0" || host === "[::]" || !isPrivateHost(host)) throw new BehindConfigError(`The upstream ${host} is not a loopback or private address: a proxy behind another proxy never listens on a public one.`);
	const entryPoint = (i.entryPoint ?? "https").trim();
	if (!NAME.test(entryPoint)) throw new BehindConfigError("The entrypoint is a plain name such as https.");
	const certResolver = i.certResolver?.trim() || null;
	if (certResolver && !NAME.test(certResolver)) throw new BehindConfigError("The certificate resolver is a plain name such as letsencrypt.");
	return { domain, upstream, host, port, entryPoint, certResolver, wildcard: i.wildcard ?? true };
}

const id = (domain: string) => `yard-${domain.replace(/[^a-z0-9]+/g, "-")}`;
const re = (domain: string) => domain.replace(/\./g, "\\.");

/** Where Coolify's proxy reads dynamic files from. */
export const COOLIFY_DYNAMIC_DIR = "/data/coolify/proxy/dynamic";
/** The file of a runner that has no name to go by. */
export const COOLIFY_DYNAMIC_PATH = `${COOLIFY_DYNAMIC_DIR}/yard.yaml`;

/** A runner's name as a file-name part (`Build box 2` becomes `build-box-2`), or null when nothing usable is left. */
export function runnerFileSlug(name: string | null | undefined): string | null {
	const slug = (name ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
	return slug || null;
}

/** One runner, one file: `yard-<runner>.yaml`, so a second runner on the same server never overwrites the first one's routes. */
export function coolifyDynamicPath(runner?: string | null): string {
	const slug = runnerFileSlug(runner);
	return slug ? `${COOLIFY_DYNAMIC_DIR}/yard-${slug}.yaml` : COOLIFY_DYNAMIC_PATH;
}

/**
 * A Traefik file-provider file (`/data/coolify/proxy/dynamic/yard.yaml` on Coolify). The router has priority 1, the
 * lowest: the exact `Host()` routers Coolify writes for its own apps (their priority is their rule's length) win.
 */
export function traefikFileConfig(inputs: BehindInput | BehindInput[], runner?: string | null): string {
	const list = (Array.isArray(inputs) ? inputs : [inputs]).map(validateBehind);
	const lines = [
		`# Yard hosting behind this proxy. Save as ${coolifyDynamicPath(runner)} (Traefik's file provider reloads it).`,
		`# One wildcard domain goes to exactly one runner: ${list.map((i) => `*.${i.domain}`).join(", ")} -> ${[...new Set(list.map((i) => i.upstream))].join(", ")}.`,
		"# Another runner on this server needs its own file, its own port and its own domain.",
		"http:",
		"  routers:",
	];
	for (const i of list) {
		lines.push(
			`    ${id(i.domain)}:`,
			`      rule: '${i.wildcard ? `HostRegexp(\`^.+\\.${re(i.domain)}$\`) || ` : ""}Host(\`${i.domain}\`)'`,
			"      priority: 1",
			"      entryPoints:",
			`        - ${i.entryPoint}`,
			`      service: ${id(i.domain)}`,
			"      tls:",
		);
		if (i.certResolver) lines.push(`        certResolver: ${i.certResolver}`);
		if (i.wildcard) lines.push("        domains:", `          - main: ${i.domain}`, "            sans:", `              - "*.${i.domain}"`);
		else if (!i.certResolver) lines[lines.length - 1] = "      tls: {}";
	}
	lines.push("  services:");
	for (const i of list) lines.push(`    ${id(i.domain)}:`, "      loadBalancer:", "        passHostHeader: true", "        servers:", `          - url: "http://${i.upstream}"`);
	return `${lines.join("\n")}\n`;
}

/** An nginx `server` block per domain; the certificate paths are the ones certbot writes, change them to yours. */
export function nginxConfig(inputs: BehindInput | BehindInput[]): string {
	const list = (Array.isArray(inputs) ? inputs : [inputs]).map(validateBehind);
	const blocks = list.map(
		(i) => `server {
    listen 443 ssl;
    server_name ${i.wildcard ? `.${i.domain}` : i.domain};
    # A wildcard certificate (DNS-01) for *.${i.domain}: nginx does not issue it.
    ssl_certificate     /etc/letsencrypt/live/${i.domain}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${i.domain}/privkey.pem;

    location / {
        proxy_pass http://${i.upstream};
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}`,
	);
	return `${blocks.join("\n\n")}\n`;
}

/** A Caddyfile block per domain; Caddy sends the original Host on by default. */
export function caddyConfig(inputs: BehindInput | BehindInput[]): string {
	const list = (Array.isArray(inputs) ? inputs : [inputs]).map(validateBehind);
	const blocks = list.map(
		(i) => `${i.wildcard ? `*.${i.domain}, ` : ""}${i.domain} {
    # A wildcard certificate needs the DNS-01 challenge: build Caddy with your DNS provider's module and add
    #   tls { dns <provider> <credentials from the environment> }
    reverse_proxy ${i.upstream}
}`,
	);
	return `${blocks.join("\n\n")}\n`;
}

export function behindConfig(flavor: ProxyFlavor, inputs: BehindInput | BehindInput[], runner?: string | null): { flavor: ProxyFlavor; text: string; path: string | null } {
	if (flavor === "traefik") return { flavor, text: traefikFileConfig(inputs, runner), path: coolifyDynamicPath(runner) };
	const slug = runnerFileSlug(runner);
	if (flavor === "nginx") return { flavor, text: nginxConfig(inputs), path: `/etc/nginx/conf.d/yard${slug ? `-${slug}` : ""}.conf` };
	return { flavor, text: caddyConfig(inputs), path: "/etc/caddy/Caddyfile" };
}
