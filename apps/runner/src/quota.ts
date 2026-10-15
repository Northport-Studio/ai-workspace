export type Quota = { boxes?: number; apps?: number; cpu?: number; memoryMb?: number };
export type Usage = { boxes: number; apps: number; cpu: number; memoryMb: number };
export type Demand = { kind: "box" | "app"; cpu?: number; memoryMb?: number; /** resize: what the container held before */ replaces?: { cpu?: number; memoryMb?: number } };

export class QuotaError extends Error {
	constructor(readonly orgId: string, readonly resource: keyof Usage, readonly used: number, readonly limit: number, readonly wanted: number) {
		super(`org ${orgId} would exceed its ${resource} quota: ${used} used + ${wanted} requested > ${limit}`);
	}
}

/**
 * Per-org totals. Docker limits cap one container; on a shared daemon the org's total is only held by summing every
 * container the org has. `check` refuses a start or resize that would pass a limit; unset limits never refuse.
 */
export class QuotaLedger {
	private items = new Map<string, Required<Pick<Demand, "kind">> & { cpu: number; memoryMb: number }>();
	constructor(readonly orgId: string, private quota: Quota = {}) {}

	setQuota(q: Quota) { this.quota = q; }

	usage(): Usage {
		const u: Usage = { boxes: 0, apps: 0, cpu: 0, memoryMb: 0 };
		for (const i of this.items.values()) {
			if (i.kind === "box") u.boxes++; else u.apps++;
			u.cpu += i.cpu;
			u.memoryMb += i.memoryMb;
		}
		return u;
	}

	/** Used versus limit, for the runner's state. */
	report() {
		return { orgId: this.orgId, used: this.usage(), limit: this.quota };
	}

	check(d: Demand): void {
		const u = this.usage();
		const q = this.quota;
		const addCount = d.replaces ? 0 : 1;
		const cpu = (d.cpu ?? 0) - (d.replaces?.cpu ?? 0);
		const mem = (d.memoryMb ?? 0) - (d.replaces?.memoryMb ?? 0);
		const key = d.kind === "box" ? "boxes" : "apps";
		if (q[key] !== undefined && u[key] + addCount > q[key]!) throw new QuotaError(this.orgId, key, u[key], q[key]!, addCount);
		if (q.cpu !== undefined && u.cpu + cpu > q.cpu) throw new QuotaError(this.orgId, "cpu", u.cpu, q.cpu, cpu);
		if (q.memoryMb !== undefined && u.memoryMb + mem > q.memoryMb) throw new QuotaError(this.orgId, "memoryMb", u.memoryMb, q.memoryMb, mem);
	}

	/** Checks and records in one step. */
	admit(id: string, d: Demand): void {
		const had = this.items.get(id);
		// Admitting the same container again (a restart) replaces what it held instead of counting twice.
		this.check(had ? { ...d, replaces: { cpu: had.cpu, memoryMb: had.memoryMb } } : d);
		this.items.set(id, { kind: d.kind, cpu: d.cpu ?? 0, memoryMb: d.memoryMb ?? 0 });
	}

	release(id: string): void { this.items.delete(id); }
}
