import type { AppDeps } from "../../deps.ts";
import { MonitorAlerts } from "./alerts.ts";
import { CronMonitors } from "./cron.ts";
import { MonitorDrafts } from "./drafts.ts";
import { Flows } from "./flows.ts";
import { Insights } from "./insights.ts";
import { MonitorSources } from "./sources.ts";

/**
 * Monitors of workspaces (docs/monitors.md): flows, environments, cron monitors, insights and alerts. Checks run on
 * the workspace's runner, in its box; the API keeps the definitions, the history and the schedule.
 */
export class Monitors {
	readonly alerts: MonitorAlerts;
	readonly flows: Flows;
	readonly cron: CronMonitors;
	readonly insights: Insights;
	/** The repository files monitors were written from ("Linked files"). */
	readonly sources: MonitorSources;
	/** Drafts in the workspace's documents and in projects: what each needs, turning them on, and the workspace merge. */
	readonly drafts: MonitorDrafts;

	constructor(private readonly deps: AppDeps) {
		this.alerts = new MonitorAlerts(deps);
		this.sources = new MonitorSources(deps);
		this.flows = new Flows(deps, this.alerts, this.sources);
		this.cron = new CronMonitors(deps, this.alerts, this.sources);
		this.insights = new Insights(deps);
		this.drafts = new MonitorDrafts(deps);
	}

	install(): void {
		this.flows.install();
		this.sources.install();
	}

	/** The periodic workers, each under its own cluster lock. */
	start(): void {
		const leader = (name: string, job: () => Promise<void>) => this.deps.cluster.leader(name, job);
		this.flows.start(leader);
		this.cron.start(leader);
		this.insights.start(leader);
	}

	stop(): void {
		this.flows.stop();
		this.cron.stop();
		this.insights.stop();
	}
}
