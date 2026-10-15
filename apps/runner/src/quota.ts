export type Quota = { boxes?: number; apps?: number; cpu?: number; memoryMb?: number };
export type Usage = { boxes: number; apps: number; cpu: number; memoryMb: number };
export type Demand = { kind: "box" | "app"; cpu?: number; memoryMb?: number; /** What the container belongs to (a box's workspace), for resizes. */ tag?: string; /** resize: what the container held before */ replaces?: { cpu?: number; memoryMb?: number } };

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
	private items = new Map<string, Required<Pick<Demand, "kind">> & { cpu: number; memoryMb: number; tag?: string }>();
	/** Told after every change of what is used or of the limits (the runner reports it to the API). */
	onChange?: () => void;
	constructor(readonly orgId: string, private quota: Quota = {}) {}

	setQuota(q: Quota) {
		this.quota = q;
		this.onChange?.();
	}

	/**
	 * A resize of everything tagged `tag` (a workspace's boxes) to `cpu` and `memoryMb` (null: unchanged) is checked
	 * against the org's totals before it is applied: the sum over all containers, not one container's limit.
	 */
	checkResize(tag: string, cpu: number | null, memoryMb: number | null): void {
		const u = this.usage();
		let dCpu = 0, dMem = 0;
		for (const i of this.items.values()) {
			if (i.tag !== tag) continue;
			if (cpu !== null) dCpu += cpu - i.cpu;
			if (memoryMb !== null) dMem += memoryMb - i.memoryMb;
		}
		const q = this.quota;
		if (q.cpu !== undefined && dCpu > 0 && u.cpu + dCpu > q.cpu) throw new QuotaError(this.orgId, "cpu", u.cpu, q.cpu, dCpu);
		if (q.memoryMb !== undefined && dMem > 0 && u.memoryMb + dMem > q.memoryMb) throw new QuotaError(this.orgId, "memoryMb", u.memoryMb, q.memoryMb, dMem);
	}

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
		this.items.set(id, { kind: d.kind, cpu: d.cpu ?? 0, memoryMb: d.memoryMb ?? 0, ...(d.tag ? { tag: d.tag } : {}) });
		this.onChange?.();
	}

	release(id: string): void {
		if (this.items.delete(id)) this.onChange?.();
	}
}
