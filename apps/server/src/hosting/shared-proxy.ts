/**
 * The proxy as a second org's session sees it. One process serves several orgs behind one proxy container and one
 * listen address: the first org's `Hosting` owns the container (`Proxy`); every other org's `Hosting` gets this
 * stand-in, which attaches that org to the owner. What stays per org: its route files (a namespace of their own in
 * the shared dynamic directory), its forward-auth middlewares, its pages and its verified domains.
 */
import { memberPrefix, ownDomains, type HostingProxy, type Proxy, type ProxyDescription, type ProxySettings, type Route } from "./proxy.ts";
import type { ContainerInfo } from "./docker.ts";
import type { ProxyNames } from "./identity.ts";

export class SharedProxy implements HostingProxy {
	constructor(
		private readonly owner: () => Proxy | null,
		readonly org: string,
	) {}

	private get proxy(): Proxy {
		const p = this.owner();
		if (!p) throw new Error("the proxy of this computer is not set up yet: the first org's hosting starts it (this is retried)");
		return p;
	}

	get names(): ProxyNames | undefined {
		return this.owner()?.names;
	}

	describe(): ProxyDescription | null {
		return this.owner()?.describe() ?? null;
	}

	inspect(): Promise<ContainerInfo | null> {
		return this.proxy.inspect();
	}

	check(): Promise<"ok" | "missing" | "replaced" | "drifted"> {
		return this.proxy.check();
	}

	networks(): Promise<string[] | null> {
		return this.proxy.networks();
	}

	ensureNetwork(): Promise<void> {
		return this.proxy.ensureNetwork();
	}

	/** Never creates the container: it attaches this org to the one the first org's hosting runs. */
	async start(s: ProxySettings): Promise<void> {
		const proxy = this.proxy;
		if (!(await proxy.running())) throw new Error("the shared proxy is not running yet (the first org's hosting starts it)");
		await proxy.attach(this.org, { domains: ownDomains(s), daemonUrl: s.daemonUrl, authPath: s.authPath, edgeAuthPath: s.edgeAuthPath });
	}

	/** Leaves the proxy running for the other orgs; this org's routes and middlewares go. */
	async stop(): Promise<void> {
		await this.owner()?.detach(this.org);
	}

	running(): Promise<boolean> {
		return this.owner()?.running() ?? Promise.resolve(false);
	}

	join(network: string): Promise<void> {
		return this.proxy.join(network);
	}

	leave(network: string): Promise<void> {
		return this.proxy.leave(network);
	}

	publish(instanceId: string, routes: Route[]): void {
		this.proxy.publish(`${memberPrefix(this.org)}${instanceId}`, routes.map((r) => ({ ...r, org: this.org })));
	}

	unpublish(instanceId: string): void {
		this.owner()?.unpublish(`${memberPrefix(this.org)}${instanceId}`);
	}

	published(): string[] {
		return this.owner()?.publishedFor(this.org) ?? [];
	}

	tunnelEntrypoint(): string | null {
		return this.owner()?.tunnelEntrypoint() ?? null;
	}

	originAddress(): string | null {
		return this.owner()?.originAddress() ?? null;
	}
}
