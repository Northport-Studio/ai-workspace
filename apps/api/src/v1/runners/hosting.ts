import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { RunnerEdgeBody, RunnerHosting, RunnerHostingBody, RunnerHostingDoctor, RunnerHostingDoctorApply, RunnerHostingDoctorApplyBody, RunnerHostingDomainBody, RunnerProxyConfig, RunnerRouteCheck } from "@yard/shared/contract";
import { BehindConfigError, behindConfig, diagnoseRoute, directProofMessage, isPrivateHost, PROXY_FLAVORS, sampleHost } from "@yard/shared/protocol";
import { and, count, eq, inArray } from "drizzle-orm";
import type { App } from "../../app.ts";
import { hostedInstance, runner } from "../../db/schema/index.ts";
import type { AppDeps } from "../../deps.ts";
import { audit } from "../../lib/admin.ts";
import { LIVE_STATES } from "../../lib/hosting.ts";
import { domainStatus, validateDomain } from "../../lib/hosting-domains.ts";
import { errorResponses, jsonBody, jsonRes } from "../../lib/openapi.ts";
import type { requireOrgAdmin } from "../../lib/scope.ts";
import { requireAuth, requireInstanceAdmin } from "../../middleware/auth.ts";
import { OrgParam, tags } from "./routes.ts";

type RunnerRow = typeof runner.$inferSelect;

// Hosting (docs/hosting.md): the same three for an org's runner, a personal one and an official one, with the permissions of the runner's other settings.
const hostingRoutes = <P extends z.ZodObject>(prefix: string, who: string, params: P) => ({
	get: createRoute({ method: "get", path: `${prefix}/hosting`, tags, summary: `A runner's hosting: settings, its domain's status and DNS records, and its live state (${who})`, request: { params }, responses: { 200: jsonRes(RunnerHosting), ...errorResponses } }),
	put: createRoute({
		method: "put",
		path: `${prefix}/hosting`,
		tags,
		summary: `Turn hosting on or off and configure it: domain, TLS, max apps, free subdomains, hosting-only (${who}). A new domain starts pending until its TXT record is seen`,
		request: { params, body: jsonBody(RunnerHostingBody) },
		responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
	}),
	proxyConfig: createRoute({
		method: "get",
		path: `${prefix}/hosting/proxy-config`,
		tags,
		summary: `The config to paste into the reverse proxy in front of this runner (Traefik/Coolify, nginx or Caddy), for its verified domains and listen address (${who})`,
		request: { params, query: z.object({ flavor: z.enum(["traefik", "nginx", "caddy"]).default("traefik"), upstream: z.enum(["loopback", "bridge"]).default("loopback") }) },
		responses: { 200: jsonRes(RunnerProxyConfig), ...errorResponses },
	}),
	testRoute: createRoute({
		method: "post",
		path: `${prefix}/hosting/test-route`,
		tags,
		summary: `Test that a sample host under the runner's verified domain reaches it through the proxy in front, and say what is missing: DNS, a router or the certificate (${who})`,
		request: { params },
		responses: { 200: jsonRes(RunnerRouteCheck), ...errorResponses },
	}),
	doctor: createRoute({
		method: "post",
		path: `${prefix}/hosting/doctor`,
		tags,
		summary: `Run the runner's hosting doctor (read only): the deployment mode found, a checklist, and a proposed fix as a diff. Changes nothing (${who}). 409 when the runner is offline or too old`,
		request: { params },
		responses: { 200: jsonRes(RunnerHostingDoctor), ...errorResponses },
	}),
	doctorApply: createRoute({
		method: "post",
		path: `${prefix}/hosting/doctor/apply`,
		tags,
		summary: `Apply the doctor's proposal with this id, and only what it listed; the doctor then runs again with the route test. A proposal that changed since the report is refused (${who}; audited)`,
		request: { params, body: jsonBody(RunnerHostingDoctorApplyBody) },
		responses: { 200: jsonRes(RunnerHostingDoctorApply), ...errorResponses },
	}),
	verify: createRoute({ method: "post", path: `${prefix}/hosting/verify`, tags, summary: `Check the runner's hosting domains (their TXT records) and proxy address now (${who})`, request: { params }, responses: { 200: jsonRes(RunnerHosting), ...errorResponses } }),
	addDomain: createRoute({
		method: "post",
		path: `${prefix}/hosting/domains`,
		tags,
		summary: `Add another domain to a runner's hosting (${who}). It starts pending until its TXT record is seen; the first one becomes the default`,
		request: { params, body: jsonBody(RunnerHostingDomainBody) },
		responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
	}),
	removeDomain: createRoute({
		method: "delete",
		path: `${prefix}/hosting/domains/{domain}`,
		tags,
		summary: `Give up one of a runner's hosting domains (${who}). Removing the default makes the next verified one the default`,
		request: { params: params.extend({ domain: z.string() }) },
		responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
	}),
});
const orgHosting = hostingRoutes("/orgs/{org}/runners/{id}", "org admins", OrgParam.extend({ id: z.string() }));
const meHosting = hostingRoutes("/me/runners/{id}", "its owner", z.object({ id: z.string() }));
const adminHosting = hostingRoutes("/admin/runners/{id}", "instance admins, official runners", z.object({ id: z.string() }));
const setEdge = createRoute({
	method: "put",
	path: "/admin/runners/{id}/hosting/edge",
	tags,
	summary: "Make an official runner the public edge, or stop (instance admins). The edge forwards free subdomains to customer runners and runs no apps",
	request: { params: z.object({ id: z.string() }), body: jsonBody(RunnerEdgeBody) },
	responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
});
const vouchDomain = createRoute({
	method: "post",
	path: "/admin/runners/{id}/hosting/domain/vouch",
	tags,
	summary: "Mark an official runner's hosting domain verified without DNS (instance admins; audited)",
	request: { params: z.object({ id: z.string() }) },
	responses: { 200: jsonRes(RunnerHosting), ...errorResponses },
});

/** A runner's hosting routes, for an org's runner, a personal one and an official one (see `../runners.ts`). */
export function registerRunnerHostingRoutes(
	v1: App,
	deps: AppDeps,
	{ orgRunner, myRunner }: {
		orgRunner: (c: Parameters<typeof requireOrgAdmin>[0], orgRef: string, id: string) => Promise<RunnerRow>;
		myRunner: (c: Parameters<typeof requireAuth>[0], id: string) => Promise<{ row: RunnerRow; me: string }>;
	},
): void {
	const { db, links, env } = deps;

	// ---- hosting ----

	/** A proxy-mode origin: `host:port` or `https://host:port`, as an https origin; never Yard's own. */
	const publicOrigin = (raw: string): string => {
		let url: URL;
		try {
			url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
		} catch {
			throw new RequestError(400, "invalid_request", "Not an address. Use 203.0.113.7:443 or runner-1.example.com:8443.");
		}
		if (url.protocol !== "https:") throw new RequestError(400, "invalid_request", "The edge reaches a computer over https only.");
		if (url.pathname !== "/" || url.search || url.hash || url.username) throw new RequestError(400, "invalid_request", "Only the host and port, without a path.");
		const host = url.hostname.replace(/^\[|\]$/g, "");
		const internal = /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host) || host === "localhost" || host === "::1" || /^f[cd]/i.test(host) || /^fe80:/i.test(host);
		if (internal && env.NODE_ENV === "production") throw new RequestError(400, "invalid_request", "The edge reaches a computer on a public address, not a private or loopback one.");
		if ([env.PUBLIC_API_URL, env.PUBLIC_WEB_URL].some((o) => new URL(o).host === url.host)) throw new RequestError(400, "invalid_request", "That is the app's own address.");
		return url.origin;
	};

	/** The runner answers at its proxy-mode origin as itself: a fresh nonce signed with its device key, like a direct address. */
	const verifyOrigin = async (row: RunnerRow): Promise<void> => {
		if (!row.hostingPublicOrigin) return;
		let status: "ok" | "unreachable" = "unreachable";
		let error: string | null = null;
		try {
			if (!row.devicePublicKey) throw new Error("the computer is not pinned to a machine");
			const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
			// The origin's certificate is the proxy's own (self-signed): the edge pins it, and the device key proves who answers.
			const res = await fetch(`${row.hostingPublicOrigin}/.well-known/yard-runner?nonce=${nonce}`, { signal: AbortSignal.timeout(5_000), tls: { rejectUnauthorized: false } } as RequestInit);
			if (!res.ok) throw new Error(`answered ${res.status}`);
			const body = (await res.json()) as { runnerId?: string; signature?: string };
			if (body.runnerId !== row.id || !body.signature) throw new Error("answered as another computer");
			const key = await crypto.subtle.importKey("raw", Buffer.from(row.devicePublicKey, "base64"), { name: "Ed25519" }, false, ["verify"]);
			if (!(await crypto.subtle.verify({ name: "Ed25519" }, key, Buffer.from(body.signature, "base64"), new TextEncoder().encode(directProofMessage(nonce))))) throw new Error("the signature is not this computer's");
			status = "ok";
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		}
		await db.update(runner).set({ hostingPublicStatus: status, hostingPublicCheckedAt: new Date(), hostingPublicError: error }).where(eq(runner.id, row.id));
		deps.hosting.scheduleEdgeSync();
	};

	const hostingOf = async (id: string): Promise<z.infer<typeof RunnerHosting>> => {
		const [row] = await db.select().from(runner).where(eq(runner.id, id));
		const all = await deps.hosting.domainRows(row!.id);
		const d = all.find((x) => x.domain === row!.hostingDomain) ?? null;
		return {
			enabled: row!.hostingEnabled,
			supported: deps.hosting.supported(row!),
			domain: d ? domainStatus(d) : null,
			domains: [...(d ? [d] : []), ...all.filter((x) => x.id !== d?.id)].map((x) => domainStatus(x)),
			tls: row!.hostingTls,
			maxApps: row!.hostingMaxApps,
			maxAppsPerOrg: row!.hostingMaxAppsPerOrg,
			listen: row!.hostingListen,
			publicSubdomains: row!.hostingPublicSubdomains,
			publicMode: row!.hostingPublicMode,
			publicOrigin: row!.hostingPublicOrigin,
			publicOriginStatus: row!.hostingPublicOrigin ? (row!.hostingPublicStatus ?? "unverified") : null,
			publicOriginError: row!.hostingPublicError,
			acceptsWorkspaces: row!.acceptsWorkspaces,
			edge: row!.hostingEdge,
			edgeDomain: await deps.hosting.edgeDomain(),
			state: deps.hosting.state(row!.id),
		};
	};

	/** The proxy config for a runner's verified domains, from its saved settings and its reported state: no round trip to the runner. */
	const proxyConfigOf = async (id: string, flavor: (typeof PROXY_FLAVORS)[number], which: "loopback" | "bridge"): Promise<z.infer<typeof RunnerProxyConfig>> => {
		const h = await hostingOf(id);
		const [row] = await db.select({ name: runner.name }).from(runner).where(eq(runner.id, id));
		const domains = h.domains.filter((d) => d.status === "verified").map((d) => d.domain);
		const behind = h.state?.behindProxy ?? null;
		const upstream = which === "bridge" && behind?.bridgeUpstream ? behind.bridgeUpstream : (behind?.upstream ?? h.state?.listen ?? h.listen ?? null);
		const base = { flavor, path: null, upstream, domains, bridgeUpstream: behind?.bridgeUpstream ?? null, needsDns01: h.tls === "http01" };
		const fail = (error: string) => ({ ...base, text: "", error });
		if (domains.length === 0) return fail("Verify a domain first: the config is written for your verified domains.");
		if (!upstream) return fail("The computer has not said where it listens yet. Turn hosting on and wait for it to connect.");
		try {
			const made = behindConfig(flavor, domains.map((domain) => ({ domain, upstream })), row?.name ?? id);
			return { ...base, path: made.path, text: made.text, error: null };
		} catch (err) {
			if (err instanceof BehindConfigError) return fail(err.message);
			throw err;
		}
	};

	/** "Test route": one request to a sample host of the default verified domain, as a visitor would make it. */
	const testRouteOf = async (id: string): Promise<z.infer<typeof RunnerRouteCheck>> => {
		const h = await hostingOf(id);
		const domain = h.domains.find((d) => d.status === "verified")?.domain ?? null;
		if (!domain) return { ok: false, cause: "no-domain", host: null, message: "There is no verified domain to test yet.", fix: "Verify a domain first." };
		const host = sampleHost(domain);
		let addresses: string[] = [];
		try {
			const { lookup } = await import("node:dns/promises");
			addresses = (await lookup(host, { all: true })).map((a) => a.address);
		} catch {
			addresses = [];
		}
		// The API never makes a request to an internal address, whatever a domain's record says.
		if (addresses.some((a) => isPrivateHost(a))) return { ok: false, cause: "private", host, message: `${host} resolves to a private address (${addresses.join(", ")}), which Yard cannot reach from the internet.`, fix: "Run `yard server hosting doctor` on the machine to test it from there." };
		let response: { status: number; body: string } | { error: string };
		if (addresses.length === 0) response = { error: "no address" };
		else {
			try {
				const res = await fetch(`https://${host}/.well-known/yard-runner`, { signal: AbortSignal.timeout(6_000), redirect: "manual" });
				response = { status: res.status, body: (await res.text()).slice(0, 500) };
			} catch (err) {
				const e = err as { code?: string; message?: string };
				response = { error: `${e.code ?? ""} ${e.message ?? String(err)}`.trim() };
			}
		}
		const d = diagnoseRoute(domain, { addresses, response });
		return { ok: d.ok, cause: d.cause, host, message: d.message, fix: d.fix };
	};

	/** One hosting-doctor call to a runner: offline or too old to know the method is a 409 with the usual wording. */
	const doctorCall = async <M extends "hosting.doctor" | "hosting.doctor.apply">(row: RunnerRow, method: M, params: Parameters<typeof links.call<M>>[2]) => {
		if (!links.isOnline(row.id)) throw new RequestError(409, "runner_offline", "This computer is offline: the doctor runs on the computer itself. Start it, then run the check again.");
		try {
			return await links.call(row.id, method, params, { timeoutMs: 60_000 });
		} catch (err) {
			if (/unknown method|not supported|no such method/i.test(String(err))) throw new RequestError(409, "runner_update_required", `This computer (${row.version ?? "an older build"}) has no hosting doctor yet. Update it (yard update) first.`);
			throw err;
		}
	};

	/** Saves a runner's hosting settings, claims its domain, checks a proxy address, and tells the runner. */
	const applyHosting = async (row: RunnerRow, body: z.infer<typeof RunnerHostingBody>) => {
		if (body.maxAppsPerOrg !== undefined && body.maxAppsPerOrg !== null && row.scope !== "official") throw new RequestError(400, "invalid_request", "A cap per organization is for official computers only.");
		if (body.enabled && links.isOnline(row.id) && deps.hosting.supported(row) === false) throw new RequestError(409, "runner_update_required", `This computer (${row.version ?? "an older build"}) cannot host apps yet. Update it (yard update) first.`);
		if (body.publicSubdomains && row.hostingEdge) throw new RequestError(409, "invalid_request", "The edge gives out free subdomains; it does not take one.");
		let domain = row.hostingDomain;
		if (body.domain !== undefined) {
			domain = body.domain ? validateDomain(env, body.domain, row.hostingEdge ? null : await deps.hosting.edgeDomain({ online: false })) : null;
			if (domain) await deps.hosting.domains.claim(row, domain);
		}
		const proxy = body.publicSubdomains && body.publicMode === "proxy";
		const origin = body.publicOrigin === undefined ? row.hostingPublicOrigin : body.publicOrigin ? publicOrigin(body.publicOrigin) : null;
		if (proxy && !origin) throw new RequestError(400, "invalid_request", "Proxy mode needs the address the edge reaches this computer at.");
		const originChanged = origin !== row.hostingPublicOrigin;
		const [saved] = await db
			.update(runner)
			.set({
				hostingEnabled: body.enabled,
				hostingDomain: domain,
				hostingTls: body.tls,
				...(body.maxApps !== undefined ? { hostingMaxApps: body.maxApps } : {}),
				...(body.maxAppsPerOrg !== undefined ? { hostingMaxAppsPerOrg: body.maxAppsPerOrg } : {}),
				...(body.listen !== undefined ? { hostingListen: body.listen || null } : {}),
				hostingPublicSubdomains: body.publicSubdomains,
				hostingPublicMode: body.publicMode,
				hostingPublicOrigin: origin,
				...(originChanged ? { hostingPublicStatus: origin ? ("unverified" as const) : null, hostingPublicCheckedAt: null, hostingPublicError: null } : {}),
				acceptsWorkspaces: row.hostingEdge ? false : body.acceptsWorkspaces,
			})
			.where(eq(runner.id, row.id))
			.returning();
		// The hosting proxy must be up before the origin can answer: configure first, then check.
		await deps.hosting.configure(row.id).catch((err) => console.error(JSON.stringify({ tag: "hosting_configure_failed", runnerId: row.id, error: String(err) })));
		if (proxy && origin && (originChanged || saved!.hostingPublicStatus !== "ok")) await verifyOrigin(saved!);
		deps.hosting.scheduleEdgeSync();
	};

	/** Adds a domain to a runner's hosting: the first becomes its default, a later one is served beside it once verified. */
	const addHostingDomain = async (row: RunnerRow, raw: string) => {

		const domain = validateDomain(env, raw, row.hostingEdge ? null : await deps.hosting.edgeDomain({ online: false }));
		await deps.hosting.domains.claim(row, domain);
		if (!row.hostingDomain) await db.update(runner).set({ hostingDomain: domain }).where(eq(runner.id, row.id));
	};

	/** Gives a domain up. The default's place goes to the next one that serves, else to the next claimed, else to none. */
	const removeHostingDomain = async (row: RunnerRow, raw: string) => {
		const domain = raw.trim().toLowerCase();
		const d = await deps.hosting.domains.rowFor(row.id, domain);
		if (!d) throw new RequestError(404, "domain_not_found", "This computer has no such domain.");
		if (row.hostingDomain === domain) {
			const rest = (await deps.hosting.domainRows(row.id)).filter((x) => x.id !== d.id);
			const next = rest.find((x) => x.status === "verified") ?? rest.find((x) => x.status === "pending") ?? null;
			await db.update(runner).set({ hostingDomain: next?.domain ?? null }).where(eq(runner.id, row.id));
		}
		await deps.hosting.domains.remove(d);
		await deps.hosting.configure(row.id).catch((err) => console.error(JSON.stringify({ tag: "hosting_configure_failed", runnerId: row.id, error: String(err) })));
	};

	const checkHosting = async (row: RunnerRow) => {
		const claimed = await deps.hosting.domainRows(row.id);
		if (!row.hostingDomain && claimed.length === 0 && !row.hostingPublicOrigin) throw new RequestError(409, "no_domain", "This computer has no hosting domain to check.");
		// The default whatever its state (a verified one is checked again), and every other that is not verified yet.
		for (const d of claimed) if (d.domain === row.hostingDomain || d.status !== "verified") await deps.hosting.domains.verify(d, { manual: true });
		if (row.hostingPublicOrigin && row.hostingPublicSubdomains && row.hostingPublicMode === "proxy") await verifyOrigin(row);
	};

	v1.openapi(orgHosting.get, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await hostingOf((await orgRunner(c, orgRef, id)).id), 200);
	});
	v1.openapi(orgHosting.proxyConfig, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const q = c.req.valid("query") as { flavor: "traefik" | "nginx" | "caddy"; upstream: "loopback" | "bridge" };
		return c.json(await proxyConfigOf((await orgRunner(c, orgRef, id)).id, q.flavor, q.upstream), 200);
	});
	v1.openapi(meHosting.proxyConfig, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		const q = c.req.valid("query") as { flavor: "traefik" | "nginx" | "caddy"; upstream: "loopback" | "bridge" };
		return c.json(await proxyConfigOf(row.id, q.flavor, q.upstream), 200);
	});
	v1.openapi(adminHosting.proxyConfig, async (c) => {
		requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		const q = c.req.valid("query") as { flavor: "traefik" | "nginx" | "caddy"; upstream: "loopback" | "bridge" };
		return c.json(await proxyConfigOf(row.id, q.flavor, q.upstream), 200);
	});
	v1.openapi(orgHosting.testRoute, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await testRouteOf((await orgRunner(c, orgRef, id)).id), 200);
	});
	v1.openapi(meHosting.testRoute, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await testRouteOf(row.id), 200);
	});
	v1.openapi(adminHosting.testRoute, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await testRouteOf((await officialRunner((c.req.valid("param") as { id: string }).id)).id), 200);
	});
	v1.openapi(orgHosting.doctor, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await doctorCall(await orgRunner(c, orgRef, id), "hosting.doctor", {}), 200);
	});
	v1.openapi(meHosting.doctor, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await doctorCall(row, "hosting.doctor", {}), 200);
	});
	v1.openapi(adminHosting.doctor, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await doctorCall(await officialRunner((c.req.valid("param") as { id: string }).id), "hosting.doctor", {}), 200);
	});
	const applyDoctor = async (c: Parameters<typeof requireAuth>[0], row: RunnerRow, proposalId: string) => {
		const result = await doctorCall(row, "hosting.doctor.apply", { proposalId });
		await audit(deps, c, { actorId: requireAuth(c).user.id, action: "hosting.doctor_apply", targetKind: "runner", targetId: row.id, payload: { proposalId, applied: result.applied } });
		return result;
	};
	v1.openapi(orgHosting.doctorApply, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		return c.json(await applyDoctor(c, await orgRunner(c, orgRef, id), c.req.valid("json").proposalId), 200);
	});
	v1.openapi(meHosting.doctorApply, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await applyDoctor(c, row, c.req.valid("json").proposalId), 200);
	});
	v1.openapi(adminHosting.doctorApply, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await applyDoctor(c, await officialRunner((c.req.valid("param") as { id: string }).id), c.req.valid("json").proposalId), 200);
	});
	v1.openapi(orgHosting.put, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const row = await orgRunner(c, orgRef, id);
		await applyHosting(row, c.req.valid("json"));
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(orgHosting.verify, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const row = await orgRunner(c, orgRef, id);
		await checkHosting(row);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(orgHosting.addDomain, async (c) => {
		const { org: orgRef, id } = c.req.valid("param") as { org: string; id: string };
		const row = await orgRunner(c, orgRef, id);
		await addHostingDomain(row, c.req.valid("json").domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(orgHosting.removeDomain, async (c) => {
		const { org: orgRef, id, domain } = c.req.valid("param") as { org: string; id: string; domain: string };
		const row = await orgRunner(c, orgRef, id);
		await removeHostingDomain(row, domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.addDomain, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		await addHostingDomain(row, c.req.valid("json").domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.removeDomain, async (c) => {
		const { id, domain } = c.req.valid("param") as { id: string; domain: string };
		const { row } = await myRunner(c, id);
		await removeHostingDomain(row, domain);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.get, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.put, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		await applyHosting(row, c.req.valid("json"));
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(meHosting.verify, async (c) => {
		const { row } = await myRunner(c, (c.req.valid("param") as { id: string }).id);
		await checkHosting(row);
		return c.json(await hostingOf(row.id), 200);
	});

	const officialRunner = async (id: string) => {
		const [row] = await db.select().from(runner).where(and(eq(runner.id, id), eq(runner.scope, "official")));
		if (!row) throw new RequestError(404, "runner_not_found");
		return row;
	};
	/** The edge runs no apps: an official runner that hosts some stops them first. */
	const assertNoApps = async (row: RunnerRow) => {
		const [live] = await db.select({ n: count() }).from(hostedInstance).where(and(eq(hostedInstance.runnerId, row.id), inArray(hostedInstance.state, [...LIVE_STATES, "sleeping"])));
		if ((live?.n ?? 0) > 0) throw new RequestError(409, "edge_has_apps", `${row.name} runs ${live!.n} app${live!.n === 1 ? "" : "s"}. The edge runs none: stop them (or turn hosting off) first.`);
	};
	v1.openapi(adminHosting.get, async (c) => {
		requireInstanceAdmin(c);
		return c.json(await hostingOf((await officialRunner((c.req.valid("param") as { id: string }).id)).id), 200);
	});
	v1.openapi(adminHosting.put, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		const body = c.req.valid("json");
		await applyHosting(row, body);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.hosting", targetKind: "runner", targetId: row.id, payload: { enabled: body.enabled, domain: body.domain ?? null, tls: body.tls } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(adminHosting.verify, async (c) => {
		requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		await checkHosting(row);
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(adminHosting.addDomain, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner((c.req.valid("param") as { id: string }).id);
		const { domain } = c.req.valid("json");
		await addHostingDomain(row, domain);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.hosting_domain_added", targetKind: "runner", targetId: row.id, payload: { domain } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(adminHosting.removeDomain, async (c) => {
		const auth = requireInstanceAdmin(c);
		const { id, domain } = c.req.valid("param") as { id: string; domain: string };
		const row = await officialRunner(id);
		await removeHostingDomain(row, domain);
		await audit(deps, c, { actorId: auth.user.id, action: "runner.hosting_domain_removed", targetKind: "runner", targetId: row.id, payload: { domain } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(vouchDomain, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner(c.req.valid("param").id);
		if (!row.hostingDomain) throw new RequestError(409, "no_domain", "This computer has no hosting domain.");
		const d = (await deps.hosting.domains.rowFor(row.id, row.hostingDomain)) ?? (await deps.hosting.domains.claim(row, row.hostingDomain));
		await deps.hosting.domains.markVerified(d);
		await audit(deps, c, { actorId: auth.user.id, action: "hosting.domain_vouched", targetKind: "runner", targetId: row.id, payload: { domain: d.domain } });
		return c.json(await hostingOf(row.id), 200);
	});
	v1.openapi(setEdge, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await officialRunner(c.req.valid("param").id);
		const { edge } = c.req.valid("json");
		if (edge) {
			const other = await deps.hosting.edgeRow();
			if (other && other.id !== row.id) throw new RequestError(409, "edge_exists", `${other.name} is the public edge already. One edge per instance.`);
			await assertNoApps(row);
		}
		// The edge forwards only: hosting on, no workspaces, no free subdomain of its own. Off again, hosting is off until an admin turns it on (official hosting).
		await db.update(runner).set({ hostingEdge: edge, hostingEnabled: edge, acceptsWorkspaces: edge ? false : row.acceptsWorkspaces, hostingPublicSubdomains: false }).where(eq(runner.id, row.id));
		await audit(deps, c, { actorId: auth.user.id, action: edge ? "hosting.edge_on" : "hosting.edge_off", targetKind: "runner", targetId: row.id });
		await deps.hosting.configure(row.id).catch(() => null);
		// Every runner with free subdomains learns where (or that there is no edge any more).
		for (const r of await db.select({ id: runner.id }).from(runner).where(eq(runner.hostingPublicSubdomains, true))) await deps.hosting.configure(r.id).catch(() => null);
		return c.json(await hostingOf(row.id), 200);
	});
}
