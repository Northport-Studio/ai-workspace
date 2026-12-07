/**
 * What a "Test route" and `yard runner hosting doctor` conclude from one probe of a sample host
 * (`doctor-xxxxxx.<domain>`) through the proxy in front of a runner. One place decides the plain words, so the
 * settings page, the API and the doctor say the same thing: the cause, and one fix.
 */
export type RouteCause = "ok" | "dns" | "unreachable" | "certificate" | "no-router" | "upstream" | "wrong-target";

export interface RouteProbe {
	/** The addresses the sample host resolves to; empty: it does not resolve. */
	addresses: string[];
	/** The answer to `GET https://<sample>/.well-known/yard-runner`, or the error that stopped it. */
	response: { status: number; body: string } | { error: string };
}

export interface RouteDiagnosis {
	ok: boolean;
	cause: RouteCause;
	/** What was found, in a sentence. */
	message: string;
	/** The one thing to do about it; null when it works. */
	fix: string | null;
}

const diagnosis = (cause: RouteCause, message: string, fix: string | null): RouteDiagnosis => ({ ok: cause === "ok", cause, message, fix });

/** A sample host that no one registered: `doctor-<6 letters or digits>.<domain>`. */
export const sampleHost = (domain: string, rand: () => number = Math.random): string => `doctor-${Math.floor(rand() * 36 ** 6).toString(36).padStart(6, "0")}.${domain}`;

/** What a hosting doctor report already found, for a 502 to name (the cause, and where to run the doctor). */
export interface DetectedCause {
	/** One sentence, e.g. "proxy coolify-proxy is on network coolify; runner listens on 127.0.0.1:8443". */
	cause: string;
	/** What to do, when the doctor proposed one. */
	doctorHint?: string;
}

export const DOCTOR_HINT = "Run the Hosting doctor (Hosting settings, or `yard hosting doctor` on the machine): it finds the address that proxy can reach the computer on.";

export function diagnoseRoute(domain: string, p: RouteProbe, detected?: DetectedCause | null): RouteDiagnosis {
	if (p.addresses.length === 0) {
		return diagnosis("dns", `*.${domain} does not resolve.`, `Create a wildcard DNS record: *.${domain} → this machine's address (the same one as ${domain}).`);
	}
	if ("error" in p.response) {
		const e = p.response.error;
		if (/CERT|self.signed|unable to verify|altname|hostname|issuer|SSL|TLS|handshake/i.test(e)) {
			return diagnosis("certificate", `The proxy answered with a certificate that does not cover *.${domain} (${e.slice(0, 120)}).`, `Issue a wildcard certificate for ${domain} and *.${domain} on the front proxy (DNS-01), and list both under tls.domains in the router.`);
		}
		return diagnosis("unreachable", `Nothing answered on https for *.${domain} (${e.slice(0, 120)}).`, "Open port 443 to the front proxy, and check that the wildcard record points at this machine.");
	}
	const { status, body } = p.response;
	if (status === 200 && /yard/i.test(body) && /runner/i.test(body)) return diagnosis("ok", `*.${domain} reaches this computer through the proxy.`, null);
	// Traefik's own answer when no router matches the host.
	if (status === 404 && /^\s*404 page not found\s*$/i.test(body)) {
		return diagnosis("no-router", `The proxy has no router for *.${domain} ("404 page not found" / "no available server").`, "Load the generated file in the front proxy (Coolify: the yard-<runner>.yaml file in /data/coolify/proxy/dynamic), check its entrypoint name, and that no other router outranks it.");
	}
	if (status === 502 || status === 503 || status === 504) {
		const found = detected?.cause ? ` ${detected.cause.replace(/\.?$/, ".")}` : "";
		return diagnosis("upstream", `The proxy matched the host but could not reach the computer (HTTP ${status}).${found}`, detected?.doctorHint ?? `The proxy cannot reach the computer's listen address (a proxy in a container does not share the host's 127.0.0.1). ${DOCTOR_HINT}`);
	}
	return diagnosis("wrong-target", `*.${domain} answered with HTTP ${status}, but not as this computer.`, `Another router or site takes *.${domain}: give the Yard router a rule that matches, or remove the other.`);
}
