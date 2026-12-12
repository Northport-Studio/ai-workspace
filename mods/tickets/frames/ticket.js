// The Tickets board's ticket page (mods/tickets): one ticket as a page of its own, `#/T-52`, in place of the old
// drawer. On the left its title and description: the description is a real doc, drawn by Yard over the frame where
// the doc slot is (`yard.doc`), made from the old details the first time someone edits it. On the right its fields:
// status, who works on it, repositories and the context attached to it, which takes drops from the app and from the
// computer (`yard.dropped`, `yard.attachFile`) and picks (`yard.pick`). "Start work…" opens Yard's start box on a
// draft of the ticket (`yard.start`). A started ticket's Project, Plan and Review tabs open inside the page.
// board.js owns the state and calls `ticketsPage(ctx)` once; the page draws whenever the board does.
(function () {
	"use strict";

	/** The task's states as the page says them. */
	var STATUS = [
		{ id: "todo", label: "Todo" },
		{ id: "doing", label: "In progress" },
		{ id: "review", label: "In review" },
		{ id: "done", label: "Done" },
		{ id: "dropped", label: "Dropped" },
	];

	/** What an attached thing's mark says, by kind. */
	var KIND_MARKS = { doc: "DOC", feedback: "FB", file: "FILE", upload: "FILE", "file-lines": "</>", image: "IMG", block: "BLK", canvas: "CNV", prototype: "UI", project: "PRJ", repo: "⎇", url: "↗", task: "T", conversation: "MSG", message: "MSG", chat: "MSG" };
	var KIND_WORDS = { doc: "Doc", feedback: "Feedback", file: "File", upload: "File", "file-lines": "Code", image: "Image", block: "Block", canvas: "Canvas", prototype: "Prototype", project: "Project", repo: "Repository", url: "Link", task: "Ticket", conversation: "Messages", message: "Message", chat: "Chat" };

	/** The drag types the page takes: the app's own items, files from the computer, links. */
	var DROP_TYPES = ["application/x-yard-item", "Files", "text/uri-list"];

	/** What the start box is written from: title, the description, then one line per attached thing. */
	function startText(title, text, attached) {
		var parts = [title || "Untitled"];
		if (text && text.trim()) parts.push(text.trim());
		if (attached && attached.length) {
			parts.push(
				"Context:\n" +
					attached
						.map(function (item) {
							return "- " + (KIND_WORDS[item.kind] || item.kind) + ": " + item.label;
						})
						.join("\n"),
			);
		}
		return parts.join("\n\n");
	}

	/** The chips of a start: the ticket, its doc, what is attached and its repositories; each once. */
	function startRefs(taskId, docId, attached, repos) {
		var out = [];
		var add = function (key) {
			if (key && out.indexOf(key) < 0) out.push(key);
		};
		add("task:" + String(taskId).replace(/^task:/, ""));
		if (docId) add("doc:" + docId);
		(attached || []).forEach(function (item) {
			add(item.ref);
		});
		(repos || []).forEach(function (repo) {
			add("repo:" + repo.id);
		});
		return out;
	}

	/** The repository ids of picked things: `repo:rp_1` and `repo:rp_1@…` are both rp_1. */
	function repoIdsOf(picked) {
		var out = [];
		(picked || []).forEach(function (p) {
			var m = /^repo:([^@\s]+)/.exec(p.ref || "");
			var id = m ? m[1] : null;
			if (id && out.indexOf(id) < 0) out.push(id);
		});
		return out;
	}

	/** Whether a drag carries something the page takes. */
	function takesDrag(types) {
		var list = Array.prototype.slice.call(types || []);
		return DROP_TYPES.some(function (t) {
			return list.indexOf(t) >= 0;
		});
	}

	/** The ticket a hash names (`#/T-52`), or null. */
	function hashTicket(hash) {
		var m = /^#\/(T-\d+)$/.exec(String(hash || ""));
		return m ? m[1] : null;
	}

	/**
	 * Runs on's choices: the workspace's machine (id ""), then each computer the workspace allows for every project
	 * (`computer` entities tagged `allowed`). A machine picked before and no longer allowed stays, named so.
	 */
	function machineOptions(computers, current) {
		var out = [{ id: "", label: "The workspace's machine" }];
		(computers || []).forEach(function (c) {
			var tags = (c.components && c.components.Tags && c.components.Tags.tags) || [];
			if (tags.indexOf("allowed") < 0) return;
			var id = String(c.id).slice(String(c.id).indexOf(":") + 1);
			var title = c.components && c.components.Title && c.components.Title.text;
			out.push({ id: id, label: title || id });
		});
		if (current && !out.some(function (o) { return o.id === current; })) out.push({ id: current, label: "A machine not allowed here" });
		return out;
	}

	/** The task's `agent` with Runs on set to `runnerId` ("" for the workspace's machine), who works on it kept; null when nothing is left. */
	function withRunner(agent, runnerId) {
		var next = {};
		["agentId", "ruleId", "whenFree", "model", "flow"].forEach(function (k) {
			if (agent && agent[k]) next[k] = agent[k];
		});
		if (runnerId) next.runnerId = runnerId;
		return Object.keys(next).length ? next : null;
	}

	var logic = { STATUS: STATUS, startText: startText, startRefs: startRefs, repoIdsOf: repoIdsOf, takesDrag: takesDrag, hashTicket: hashTicket, machineOptions: machineOptions, withRunner: withRunner };

	/**
	 * The page. `ctx` is what the board shares: `yard`, `doc`, `h`, `$`, `data`, `rawId`, `call`, `tried`, `said`,
	 * `toast`, `markdown`, `compose`, `reload`, `state`, `agentSelect`, `agentChoice`, `agentKey`, `agentOf`,
	 * `nameOf`, `tabs` ({ project, plan, review }, each item → elements), `defaultTab` and `close`.
	 */
	function ticketsPage(ctx) {
		var yard = ctx.yard;
		var h = ctx.h;
		var $ = ctx.$;
		var data = ctx.data;
		// The description doc Yard draws over the slot: which task it is for, and its handle once placed.
		var shown = { task: null, handle: null, pending: false, failed: null };
		var dragDepth = 0;

		var closeDoc = function () {
			if (shown.handle) shown.handle.close();
			shown = { task: null, handle: null, pending: false, failed: null };
			$("ticket-doc").hidden = true;
			$("ticket-doc").style.height = "";
		};

		/**
		 * Asks Yard to draw the ticket's doc over the slot. Without a click Yard only opens a doc that is there; from a
		 * click it makes one first. `fromClick` says which, so a refusal reads right.
		 */
		var openDoc = function (task, fromClick) {
			if (typeof yard.doc !== "function") return Promise.resolve(false);
			if (shown.task === task.id && (shown.handle || shown.pending)) return Promise.resolve(true);
			closeDoc();
			var slot = $("ticket-doc");
			slot.hidden = false;
			shown = { task: task.id, handle: null, pending: true, failed: null };
			var mine = shown;
			return yard.doc(task.id, slot).then(
				function (handle) {
					// Left the page, or opened another ticket, while Yard opened it.
					if (shown !== mine) {
						handle.close();
						return false;
					}
					mine.pending = false;
					mine.handle = handle;
					render();
					return true;
				},
				function (err) {
					if (shown !== mine) return false;
					mine.pending = false;
					mine.failed = ctx.said(err);
					slot.hidden = true;
					if (fromClick) ctx.toast(mine.failed);
					render();
					return false;
				},
			);
		};

		/** The old way to edit the details, for a Yard without `yard.doc` or when the doc cannot open. */
		var composeDetails = function (task) {
			ctx.compose(
				{
					heading: "Edit " + ((data(task, "Status") || {}).label || "ticket"),
					submit: "Save",
					title: { label: "Title", placeholder: "What needs doing?", value: (data(task, "Title") || {}).text || "" },
					body: { label: "Details", placeholder: "What done looks like. Attach files, or @ a doc, project or repo.", value: (data(task, "Text") || {}).markdown || "" },
				},
				function (v) {
					if (!v.title.trim()) return "Give the ticket a title.";
					return ctx.tried("core.task.set", { task: task.id, title: v.title.trim(), body: v.body || null }).then(function () {
						ctx.toast("Saved.");
						ctx.reload();
					}, ctx.said);
				},
			);
		};

		// ---- Context: attach, detach, drop -------------------------------------------------------------------------
		var attach = function (task, refs) {
			if (!refs.length) return Promise.resolve(null);
			return ctx.call("core.task.attach", { task: task.id, items: refs }).then(function (out) {
				if (out) {
					ctx.toast(refs.length === 1 ? "Attached." : refs.length + " things attached.");
					ctx.reload();
				}
				return out;
			});
		};

		var addContext = function (task) {
			if (typeof yard.pick !== "function") return ctx.toast("This Yard cannot open the picker here. Reload the page.");
			yard.pick({ title: "Add context to " + ((data(task, "Status") || {}).label || "the ticket") }).then(
				function (picked) {
					attach(
						task,
						(picked || []).map(function (p) {
							return p.ref;
						}),
					);
				},
				function (err) {
					ctx.toast(ctx.said(err));
				},
			);
		};

		var pickRepos = function (task) {
			if (typeof yard.pick !== "function") return ctx.toast("This Yard cannot open the picker here. Reload the page.");
			var had = ((data(task, "Repos") || {}).items || []).map(function (r) {
				return r.id;
			});
			yard.pick({ title: "Repositories for " + ((data(task, "Status") || {}).label || "the ticket") }).then(
				function (picked) {
					var ids = repoIdsOf(picked);
					if (!ids.length) {
						if ((picked || []).length) ctx.toast("Pick a repository: other things go under Context.");
						return;
					}
					var next = had.concat(
						ids.filter(function (id) {
							return had.indexOf(id) < 0;
						}),
					);
					ctx.call("core.task.set", { task: task.id, repoIds: next }).then(function (out) {
						if (out) ctx.reload();
					});
				},
				function (err) {
					ctx.toast(ctx.said(err));
				},
			);
		};

		var dropOn = function (task, e) {
			var dt = e.dataTransfer;
			var files = Array.prototype.slice.call((dt && dt.files) || []);
			var types = Array.prototype.slice.call((dt && dt.types) || []);
			// The app's own items first: a file of a repository is an item, not a file from the computer.
			if (types.indexOf("application/x-yard-item") < 0 && files.length) {
				if (typeof yard.attachFile !== "function") return ctx.toast("This Yard cannot take files here. Reload the page.");
				ctx.toast(files.length === 1 ? "Uploading " + files[0].name + "…" : "Uploading " + files.length + " files…");
				Promise.all(
					files.slice(0, 10).map(function (file) {
						return yard.attachFile(file).then(null, function (err) {
							ctx.toast(file.name + ": " + ctx.said(err));
							return null;
						});
					}),
				).then(function (refs) {
					attach(
						task,
						refs.filter(function (r) {
							return !!r;
						}),
					);
				});
				return;
			}
			if (typeof yard.dropped !== "function") return ctx.toast("This Yard cannot take drops here. Reload the page.");
			yard.dropped(dt).then(
				function (things) {
					if (!things || !things.length) return ctx.toast("Nothing in that drop can be attached.");
					attach(
						task,
						things.map(function (t) {
							return t.ref;
						}),
					);
				},
				function (err) {
					ctx.toast(ctx.said(err));
				},
			);
		};

		// ---- Drawing --------------------------------------------------------------------------------------------------
		var prop = function (label, value) {
			return h("div", { className: "prop" }, h("span", { className: "prop-label" }, label), h("span", { className: "v" }, value));
		};

		var statusSelect = function (task) {
			var now = (data(task, "Status") || {}).state || "todo";
			var select = h("select", {
				name: "status",
				"aria-label": "Status",
				onchange: function () {
					select.disabled = true;
					ctx.call("core.task.set", { task: task.id, status: select.value }).then(function (out) {
						select.disabled = false;
						if (out) ctx.reload();
					});
				},
			});
			STATUS.forEach(function (s) {
				var o = h("option", { value: s.id }, s.label);
				if (s.id === now) o.selected = true;
				select.appendChild(o);
			});
			return select;
		};

		/** Who works on it: a person, or an agent or a rule (with the agent's model), saved as soon as it is picked. */
		var worksOn = function (task) {
			var agent = data(task, "Agent") || {};
			var key = ctx.agentKey(task);
			var select = ctx.agentSelect(key, "works-on");
			select.setAttribute("aria-label", "Works on it");
			select.addEventListener("change", function () {
				// A person (`person:<userId>`) is who the ticket is handed to; an agent or a rule replaces them.
				var person = select.value.indexOf("person:") === 0 ? select.value.slice(7) : null;
				var choice = person ? null : ctx.agentChoice(select.value, ctx.state.agents, !!agent.whenFree);
				if (choice && agent.flow) choice.flow = agent.flow;
				// Where it runs stays when who works on it changes.
				if (agent.runnerId) choice = Object.assign(choice || {}, { runnerId: agent.runnerId });
				select.disabled = true;
				ctx.call("core.task.set", { task: task.id, agent: choice, assigneeId: person }).then(function (out) {
					select.disabled = false;
					if (out) ctx.reload();
				});
			});
			var a = key ? ctx.agentOf(key) : null;
			var tags = (a && (data(a, "Tags") || {}).tags) || [];
			var model = a ? agent.model || (tags[0] !== "rule" ? tags[1] : null) : null;
			return h("span", { className: "works-on" }, select, model ? h("span", { className: "model" }, model) : null);
		};

		/**
		 * Runs on: the workspace's machine, or another computer the workspace allows for every project (`computer`
		 * entities tagged `allowed`). The project made from the ticket runs its commands there.
		 */
		var runsOn = function (task) {
			var agent = data(task, "Agent") || {};
			var select = h("select", {
				name: "runs-on",
				"aria-label": "Runs on",
				onchange: function () {
					select.disabled = true;
					ctx.call("core.task.set", { task: task.id, agent: withRunner(agent, select.value) }).then(function (out) {
						select.disabled = false;
						if (out) ctx.reload();
					});
				},
			});
			machineOptions(ctx.state.computers, agent.runnerId || "").forEach(function (m) {
				var o = h("option", { value: m.id }, m.label);
				if (m.id === (agent.runnerId || "")) o.selected = true;
				select.appendChild(o);
			});
			return select;
		};

		var repoList = function (task) {
			var repos = (data(task, "Repos") || {}).items || [];
			var out = h("div", { className: "props-part", "data-repos": true });
			out.appendChild(h("div", { className: "ctx-head" }, h("h3", null, "Repositories"), h("button", { type: "button", className: "btn ghost", onclick: function () { pickRepos(task); } }, "+ Pick")));
			if (!repos.length) out.appendChild(h("p", { className: "auto-note" }, "None picked: worked out from the description and context when work starts."));
			repos.forEach(function (repo) {
				out.appendChild(
					h(
						"div",
						{ className: "repo-row" },
						h("span", { className: "rk", "aria-hidden": "true" }, "⎇"),
						h("span", { className: "t" }, repo.name),
						h("button", {
							type: "button",
							className: "x",
							title: "Remove",
							"aria-label": "Remove " + repo.name,
							onclick: function () {
								var next = repos
									.map(function (r) {
										return r.id;
									})
									.filter(function (id) {
										return id !== repo.id;
									});
								ctx.call("core.task.set", { task: task.id, repoIds: next }).then(function (res) {
									if (res) ctx.reload();
								});
							},
						}, "×"),
					),
				);
			});
			return out;
		};

		var contextList = function (task) {
			var items = (data(task, "Attached") || {}).items || [];
			var out = h("div", { className: "props-part", "data-context": true });
			out.appendChild(h("div", { className: "ctx-head" }, h("h3", null, items.length ? "Context · " + items.length : "Context"), h("button", { type: "button", className: "btn ghost", onclick: function () { addContext(task); } }, "+ Add context")));
			var list = h("ul", { className: "ctx-list" });
			items.forEach(function (item) {
				var kind = item.kind || String(item.ref).split(":")[0];
				list.appendChild(
					h(
						"li",
						{ className: "ctx", "data-ref": item.ref },
						h("span", { className: "k " + kind, "aria-hidden": "true" }, KIND_MARKS[kind] || kind.slice(0, 3).toUpperCase()),
						h("span", { className: "t" }, h("span", { className: "label" }, item.label || item.ref), h("small", null, KIND_WORDS[kind] || kind)),
						h("button", {
							type: "button",
							className: "x",
							title: "Remove",
							"aria-label": "Remove " + (item.label || item.ref),
							onclick: function () {
								ctx.call("core.task.detach", { task: task.id, ref: item.ref }).then(function (res) {
									if (res) ctx.reload();
								});
							},
						}, "×"),
					),
				);
			});
			if (items.length) out.appendChild(list);
			out.appendChild(h("div", { className: "drop-hint" }, "Drop files, docs, feedback, blocks, prototypes, code or links here"));
			return out;
		};

		var props = function (item) {
			var task = item.task;
			var agent = data(task, "Agent") || {};
			var root = $("ticket-props");
			root.textContent = "";
			root.appendChild(h("h3", null, "Ticket"));
			root.appendChild(prop("Status", statusSelect(task)));
			root.appendChild(prop("Works on it", worksOn(task)));
			root.appendChild(prop("Runs on", runsOn(task)));
			if (!item.project && ctx.agentKey(task)) {
				var queued = !!agent.whenFree;
				var free = h("input", {
					type: "checkbox",
					checked: queued,
					onchange: function () {
						var choice = ctx.agentChoice(ctx.agentKey(task), ctx.state.agents, free.checked);
						if (choice && agent.flow) choice.flow = agent.flow;
						free.disabled = true;
						ctx.call("core.task.set", { task: task.id, agent: choice }).then(function (res) {
							free.disabled = false;
							if (res) {
								ctx.toast(free.checked ? "It starts when " + ctx.nameOf(ctx.agentKey(task)) + " is free." : "It waits until you start it.");
								ctx.reload();
							}
						});
					},
				});
				root.appendChild(prop("When free", h("label", { className: "check" }, free, "Start it by itself")));
			}
			root.appendChild(h("hr"));
			root.appendChild(repoList(task));
			root.appendChild(h("hr"));
			root.appendChild(contextList(task));
			root.appendChild(h("hr"));
			var href = item.project ? (data(item.project, "Preview") || {}).href : null;
			root.appendChild(prop("Project", href ? h("button", { type: "button", className: "link", onclick: function () { yard.open(href); } }, (data(item.project, "Title") || {}).text || "Open") : h("span", { className: "muted" }, "Made on start")));
		};

		/** Start work: the start box on a draft of the ticket, who works on it and its flow; the project made is linked. */
		var startWork = function (task, button) {
			if (typeof yard.start !== "function") return ctx.toast("This Yard cannot open the start box here. Reload the page.");
			var agent = data(task, "Agent") || {};
			var a = ctx.agentKey(task) ? ctx.agentOf(ctx.agentKey(task)) : null;
			var tags = (a && (data(a, "Tags") || {}).tags) || [];
			var provider = a && tags[0] !== "rule" ? tags[0] : null;
			var attached = (data(task, "Attached") || {}).items || [];
			var docId = (data(task, "Doc") || {}).id || null;
			button.disabled = true;
			yard
				.start({
					text: startText((data(task, "Title") || {}).text, (data(task, "Text") || {}).markdown, attached),
					refs: startRefs(task.id, docId, attached, (data(task, "Repos") || {}).items),
					agent: provider || agent.runnerId ? { provider: provider || null, model: provider ? agent.model || tags[1] || null : null, runnerId: agent.runnerId || null } : null,
					flow: agent.flow || null,
					task: task.id,
				})
				.then(
					function (made) {
						button.disabled = false;
						if (made) {
							ctx.toast("Started. The ticket moves to In progress.");
							ctx.reload();
						}
					},
					function (err) {
						button.disabled = false;
						ctx.toast(ctx.said(err));
					},
				);
		};

		var startNow = function (task, button) {
			var choice = ctx.agentChoice(ctx.agentKey(task), ctx.state.agents, false) || {};
			button.disabled = true;
			ctx.call("core.task.start", { task: task.id, agentId: choice.agentId, ruleId: choice.ruleId }).then(function (res) {
				button.disabled = false;
				if (res) {
					ctx.toast("Started.");
					ctx.reload();
				}
			});
		};

		var header = function (item) {
			var task = item.task;
			var status = data(task, "Status") || {};
			$("ticket-ref").textContent = status.label || "";
			$("ticket-owned").hidden = !data(task, "Doc");
			var actions = $("ticket-actions");
			actions.textContent = "";
			if (!item.project) {
				var now = h("button", { type: "button", className: "btn", "data-start-now": true, onclick: function () { startNow(task, now); } }, "Start now");
				var work = h("button", { type: "button", className: "btn primary", "data-start-work": true, onclick: function () { startWork(task, work); } }, "Start work…");
				actions.appendChild(now);
				actions.appendChild(work);
			} else {
				var href = (data(item.project, "Preview") || {}).href;
				if (href) actions.appendChild(h("button", { type: "button", className: "btn primary", onclick: function () { yard.open(href); } }, "Open project"));
			}
			var drop = h("button", {
				type: "button",
				className: "btn ghost",
				onclick: function () {
					ctx.call("core.task.set", { task: task.id, status: "dropped" }).then(function (res) {
						if (res) {
							ctx.close();
							ctx.reload();
						}
					});
				},
			}, "Drop");
			if (status.state !== "dropped") actions.appendChild(drop);
		};

		/** The title is edited in place: Enter or leaving it saves. */
		var title = function (task) {
			var el = $("ticket-title");
			var text = (data(task, "Title") || {}).text || "Untitled";
			if (ctx.doc.activeElement !== el) el.textContent = text;
			el.onkeydown = function (e) {
				if (e.key === "Enter") {
					e.preventDefault();
					el.blur();
				} else if (e.key === "Escape") {
					el.textContent = text;
					el.blur();
				}
			};
			el.onblur = function () {
				var next = el.textContent.replace(/\s+/g, " ").trim();
				if (!next) el.textContent = text;
				else if (next !== text)
					ctx.call("core.task.set", { task: task.id, title: next }).then(function (res) {
						if (res) ctx.reload();
						else el.textContent = text;
					});
			};
		};

		/** The description: the doc when there is one (or one can be made), else its text with a way to edit it. */
		var description = function (task) {
			var desc = $("ticket-desc");
			desc.textContent = "";
			var docLink = data(task, "Doc");
			var canDoc = typeof yard.doc === "function";
			if (canDoc && docLink && !shown.failed) {
				openDoc(task, false);
				if (shown.pending) desc.appendChild(h("p", { className: "muted", "data-loading": true }, "Opening the description…"));
				return;
			}
			var text = (data(task, "Text") || {}).markdown || "";
			desc.appendChild(text.trim() ? ctx.markdown(ctx.doc, text) : h("p", { className: "muted" }, "No description yet."));
			var edit = h("button", {
				type: "button",
				className: "btn",
				"data-edit-description": true,
				onclick: function () {
					if (!canDoc) return composeDetails(task);
					edit.disabled = true;
					// From the click, so Yard may make the doc: written from these details, and kept with the ticket.
					shown.failed = null;
					openDoc(task, true).then(function (ok) {
						edit.disabled = false;
						if (!ok && !shown.handle) composeDetails(task);
					});
				},
			}, text.trim() ? "Edit description" : "Write a description");
			desc.appendChild(h("div", { className: "actions" }, edit));
			if (shown.failed) desc.appendChild(h("p", { className: "muted" }, "The doc did not open: " + shown.failed));
		};

		var tabs = function (item, tab) {
			var bar = $("ticket-tabs");
			bar.hidden = !item.project;
			Array.prototype.forEach.call(bar.querySelectorAll("button"), function (b) {
				b.setAttribute("aria-selected", b.getAttribute("data-tab") === tab ? "true" : "false");
			});
			var body = $("ticket-tab");
			body.textContent = "";
			body.hidden = tab === "ticket";
			if (tab === "ticket") return;
			(ctx.tabs[tab] ? ctx.tabs[tab](item) : []).forEach(function (el) {
				if (el) body.appendChild(el);
			});
		};

		var current = null;
		var render = function () {
			if (!current) return;
			var item = current;
			var task = item.task;
			var tab = item.project ? ctx.state.tab || ctx.defaultTab(item) : "ticket";
			ctx.state.shownTab = tab;
			header(item);
			title(task);
			$("ticket-meta").textContent = [((data(task, "Status") || {}).label || ""), (STATUS.filter(function (s) { return s.id === (data(task, "Status") || {}).state; })[0] || {}).label].filter(Boolean).join(" · ");
			$("ticket-main").hidden = tab !== "ticket";
			if (tab === "ticket") description(task);
			else closeDoc();
			tabs(item, tab);
			props(item);
		};

		// ---- Wiring -------------------------------------------------------------------------------------------------
		var page = $("ticket");
		page.addEventListener("dragenter", function (e) {
			if (!current || !takesDrag(e.dataTransfer && e.dataTransfer.types)) return;
			dragDepth++;
			page.classList.add("dropping");
		});
		page.addEventListener("dragover", function (e) {
			if (!current || !takesDrag(e.dataTransfer && e.dataTransfer.types)) return;
			e.preventDefault();
			if (e.dataTransfer) e.dataTransfer.dropEffect = "link";
		});
		page.addEventListener("dragleave", function () {
			dragDepth = Math.max(0, dragDepth - 1);
			if (!dragDepth) page.classList.remove("dropping");
		});
		page.addEventListener("drop", function (e) {
			dragDepth = 0;
			page.classList.remove("dropping");
			if (!current || !takesDrag(e.dataTransfer && e.dataTransfer.types)) return;
			e.preventDefault();
			dropOn(current.task, e);
		});
		Array.prototype.forEach.call($("ticket-tabs").querySelectorAll("button"), function (b) {
			b.addEventListener("click", function () {
				ctx.state.tab = b.getAttribute("data-tab");
				render();
			});
		});
		$("ticket-back").addEventListener("click", function () {
			ctx.close();
		});

		return {
			/** Draws the page for `item` ({ task, project }), or hides it with null. */
			show: function (item) {
				if (!item) {
					current = null;
					closeDoc();
					page.hidden = true;
					return;
				}
				if (current && current.task.id !== item.task.id) closeDoc();
				current = item;
				page.hidden = false;
				render();
			},
			/** Draws the open tab again (a project's overview came in). */
			redraw: render,
		};
	}

	if (typeof window !== "undefined") window.ticketsPage = ticketsPage;
	if (typeof globalThis !== "undefined") globalThis.ticketsPageLogic = logic;
})();
