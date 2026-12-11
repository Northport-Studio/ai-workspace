// The Tickets board (mods/tickets): the workspace's tasks as tickets, in five columns that come from where each
// ticket's project stands (Review.state), never from dragging. It runs in a frame and reaches Yard only through
// `window.yard` (frame SDK v3): query and watch task, project and agent, call the core actions the mod lists under
// needs, and write a ticket in Yard's own sidebar (`yard.compose`: a block editor with files and references), so the
// frame has no form. The logic up to `start()` is plain functions, so a test can run it without a page.
(function () {
	"use strict";

	/** The columns, in order. */
	var COLUMNS = [
		{ id: "inbox", label: "Inbox", hint: "No agent yet", empty: "Nothing new. Add a ticket, or ask an agent to." },
		{ id: "ready", label: "Ready", hint: "Has an agent, not started", empty: "Hand a ticket to an agent and it waits here." },
		{ id: "working", label: "Agents working", hint: "", empty: "No agent is on a ticket now." },
		{ id: "needs", label: "Needs you", hint: "A plan, work or a question", empty: "Nothing waits on you." },
		{ id: "done", label: "Done", hint: "", empty: "Finished tickets land here." },
	];

	/** What a project in Needs you waits on, by Review.state. */
	var NEEDS = { plan: "Plan to review", work: "Work to review", question: "Question" };

	var data = function (row, type) {
		return (row && row.components && row.components[type]) || null;
	};
	var rawId = function (id) {
		return String(id || "").replace(/^[a-z]+:/, "");
	};

	/** The ticket's agent or rule: its key in the agents list (`agent:<id>`), or null. */
	function agentKey(task) {
		var a = data(task, "Agent");
		if (!a) return null;
		return a.agentId ? "agent:" + a.agentId : a.ruleId ? "agent:" + a.ruleId : null;
	}

	/** The column of a ticket: from its project's Review.state when it has one, else from whether it has an agent. */
	function columnOf(task, project) {
		var status = (data(task, "Status") || {}).state;
		if (status === "dropped") return null;
		if (status === "done") return "done";
		var review = project ? data(project, "Review") : null;
		if (data(task, "Project")) {
			var state = review && review.state;
			if (state === "done") return "done";
			if (state === "plan" || state === "work" || state === "question") return "needs";
			return "working";
		}
		return agentKey(task) ? "ready" : "inbox";
	}

	/** Tickets by column, each with its project (or null); oldest first in Inbox and Ready, newest first in Done. */
	function arrange(tasks, projects) {
		var byId = {};
		(projects || []).forEach(function (p) {
			byId[rawId(p.id)] = p;
		});
		var out = { inbox: [], ready: [], working: [], needs: [], done: [] };
		var ticketed = {};
		(tasks || []).forEach(function (task) {
			var link = data(task, "Project");
			var project = link ? byId[link.id] || null : null;
			if (project) ticketed[rawId(project.id)] = true;
			var column = columnOf(task, project);
			if (column) out[column].push({ task: task, project: project });
		});
		// A project that waits on you but was not started from a ticket (from a selection, a chat) is under Needs you
		// too, so the board says what the sidebar row counts.
		(projects || []).forEach(function (project) {
			var review = data(project, "Review") || {};
			if (NEEDS[review.state] && !ticketed[rawId(project.id)]) out.needs.push({ task: null, project: project });
		});
		var number = function (item) {
			var label = (data(item.task, "Status") || {}).label || "";
			return Number(label.replace(/\D/g, "")) || 0;
		};
		out.inbox.sort(function (a, b) {
			return number(a) - number(b);
		});
		out.ready.sort(function (a, b) {
			return number(a) - number(b);
		});
		out.done.sort(function (a, b) {
			return number(b) - number(a);
		});
		out.done = out.done.slice(0, 30);
		return out;
	}

	/** The agent field of a task for a choice in the agents list (`agent:wag_…` or `agent:crw_…`), or null. */
	function agentChoice(key, agents, whenFree) {
		if (!key) return null;
		var found = (agents || []).filter(function (a) {
			return a.id === key;
		})[0];
		if (!found) return null;
		var isRule = ((data(found, "Tags") || {}).tags || []).indexOf("rule") >= 0;
		var choice = isRule ? { ruleId: rawId(found.id) } : { agentId: rawId(found.id) };
		if (whenFree) choice.whenFree = true;
		return choice;
	}

	/** What a reference chip says before its label, by kind (`[[kind:target]](label)`). */
	var REF_KINDS = { image: "Image", file: "File", doc: "Doc", project: "Project", repo: "Repo", code: "Code", task: "Ticket", link: "Link", block: "Block" };

	/**
	 * A short Markdown subset (headings, lists, code, bold, inline code) as DOM nodes; never HTML from the text.
	 * References (`[[kind:target]](label)`) and attachments (`![title](path)`, `[title](path "N bytes")`) read as
	 * chips: the frame cannot load workspace files, so it names them.
	 */
	function markdown(doc, text) {
		var root = doc.createElement("div");
		root.className = "markdown";
		var lines = String(text || "").split("\n");
		var list = null;
		var para = [];
		var inline = function (parent, s) {
			var re = /(`[^`]+`|\*\*[^*]+\*\*|\[\[[a-z]+(?:-[a-z]+)*:[^\s]+?\]\]\((?:\\.|\([^()\n]*\)|[^()\n])*\)|!?\[[^\]\n]*\]\([^)\s]+(?: "[^"\n]*")?\))/g;
			var at = 0;
			var m;
			while ((m = re.exec(s))) {
				if (m.index > at) parent.appendChild(doc.createTextNode(s.slice(at, m.index)));
				var tok = m[0];
				var ref = /^\[\[([a-z-]+):([^\s]+?)\]\]\(((?:\\.|\([^()]*\)|[^()])*)\)$/.exec(tok);
				var link = ref ? null : /^(!?)\[([^\]]*)\]\(([^)\s]+)(?: "([^"]*)")?\)$/.exec(tok);
				var el;
				if (ref || link) {
					var kind = ref ? ref[1] : link[1] ? "image" : /^https?:/i.test(link[3]) ? "link" : "file";
					var label = ref ? ref[3].replace(/\\(.)/g, "$1") : link[2];
					var target = ref ? ref[2] : link[3];
					el = doc.createElement("span");
					el.className = "ref-chip";
					el.setAttribute("data-ref", kind);
					el.title = target;
					var what = doc.createElement("span");
					what.className = "ref-kind";
					what.textContent = REF_KINDS[kind] || kind;
					el.appendChild(what);
					el.appendChild(doc.createTextNode(label.trim() || target.split("/").pop()));
				} else {
					el = doc.createElement(tok[0] === "`" ? "code" : "strong");
					el.textContent = tok[0] === "`" ? tok.slice(1, -1) : tok.slice(2, -2);
				}
				parent.appendChild(el);
				at = m.index + tok.length;
			}
			if (at < s.length) parent.appendChild(doc.createTextNode(s.slice(at)));
		};
		var flush = function () {
			if (para.length) {
				var p = doc.createElement("p");
				inline(p, para.join(" "));
				root.appendChild(p);
				para = [];
			}
			list = null;
		};
		for (var i = 0; i < lines.length; i++) {
			var line = lines[i];
			if (/^```/.test(line)) {
				flush();
				var code = [];
				for (i++; i < lines.length && !/^```/.test(lines[i]); i++) code.push(lines[i]);
				var pre = doc.createElement("pre");
				var c = doc.createElement("code");
				c.textContent = code.join("\n");
				pre.appendChild(c);
				root.appendChild(pre);
				continue;
			}
			var h = /^(#{1,6})\s+(.*)$/.exec(line);
			var li = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
			if (h) {
				flush();
				var hn = doc.createElement("h" + Math.min(h[1].length + 1, 3));
				inline(hn, h[2]);
				root.appendChild(hn);
			} else if (li) {
				if (para.length) flush();
				if (!list) {
					list = doc.createElement(/^\s*\d/.test(line) ? "ol" : "ul");
					root.appendChild(list);
				}
				var item = doc.createElement("li");
				// A checklist item has its own mark, so no bullet.
				if (/^\[( |x)\]/i.test(li[1])) item.className = "check";
				inline(item, li[1].replace(/^\[( |x)\]\s*/i, function (_m, x) {
					return x.trim() ? "✓ " : "○ ";
				}));
				list.appendChild(item);
			} else if (!line.trim()) flush();
			else {
				list = null;
				para.push(line.trim());
			}
		}
		flush();
		return root;
	}

	var logic = { COLUMNS: COLUMNS, NEEDS: NEEDS, columnOf: columnOf, arrange: arrange, agentChoice: agentChoice, agentKey: agentKey, markdown: markdown };

	function start(yard, doc) {
		var $ = function (id) {
			return doc.getElementById(id);
		};
		var state = { tasks: [], projects: [], agents: [], filter: null, open: null, tab: null, loaded: false };

		/** `h("div", { className: "x", onclick: f }, child, "text")`. */
		var h = function (tag, props) {
			var el = doc.createElement(tag);
			Object.keys(props || {}).forEach(function (key) {
				var value = props[key];
				if (value === undefined || value === null || value === false) return;
				if (key.indexOf("on") === 0) el.addEventListener(key.slice(2), value);
				else if (key === "className" || key === "textContent" || key === "value" || key === "checked" || key === "disabled" || key === "type") el[key] = value;
				else el.setAttribute(key, value === true ? "" : String(value));
			});
			for (var i = 2; i < arguments.length; i++) {
				var child = arguments[i];
				if (child === null || child === undefined || child === false) continue;
				el.appendChild(typeof child === "string" ? doc.createTextNode(child) : child);
			}
			return el;
		};

		var toastTimer = 0;
		var toast = function (text) {
			var el = $("toast");
			el.textContent = text;
			el.hidden = false;
			clearTimeout(toastTimer);
			toastTimer = setTimeout(function () {
				el.hidden = true;
			}, 4000);
		};

		/** Runs a core action; a refusal or a "needs approval" is said, not thrown. */
		var call = function (action, args) {
			return yard.call(action, args).then(
				function (out) {
					if (out && out.needs_approval) {
						toast("Yard asks you to approve that first.");
						return null;
					}
					return out;
				},
				function (err) {
					toast(String((err && err.message) || err));
					return null;
				},
			);
		};

		var agentOf = function (key) {
			return (
				state.agents.filter(function (a) {
					return a.id === key;
				})[0] || null
			);
		};
		var nameOf = function (key) {
			var a = agentOf(key);
			return a ? (data(a, "Title") || {}).text || rawId(key) : "An agent that is gone";
		};
		var isRule = function (agent) {
			return ((data(agent, "Tags") || {}).tags || []).indexOf("rule") >= 0;
		};

		// ---- Loading ----------------------------------------------------------------------------------------------
		var loading = null;
		var load = function () {
			if (loading) return loading;
			loading = Promise.all([yard.query("task", { limit: 200 }), yard.query("project", { limit: 200 }), yard.query("agent", { limit: 200 })])
				.then(function (r) {
					state.tasks = r[0] || [];
					state.projects = r[1] || [];
					state.agents = r[2] || [];
					state.loaded = true;
					$("notice").hidden = true;
					render();
				})
				.catch(function (err) {
					$("notice").textContent = "The board cannot read the workspace: " + String((err && err.message) || err);
					$("notice").hidden = false;
				})
				.then(function () {
					loading = null;
				});
			return loading;
		};
		var later = 0;
		var reload = function () {
			clearTimeout(later);
			later = setTimeout(load, 250);
		};

		// ---- The board ----------------------------------------------------------------------------------------------
		var shown = function (item) {
			return !state.filter || agentKey(item.task) === state.filter;
		};

		// A project with no ticket: its card says what it waits for and opens the project.
		var projectCard = function (project) {
			var review = data(project, "Review") || {};
			var href = (data(project, "Preview") || {}).href;
			var meta = h("div", { className: "card-meta" }, h("span", { className: "tag warn" }, NEEDS[review.state]));
			if (review.criteriaTotal) meta.appendChild(h("span", null, review.criteriaDone + "/" + review.criteriaTotal + " criteria"));
			if (review.pr) meta.appendChild(h("span", { className: "diff" }, h("span", { className: "add" }, "+" + review.pr.additions), " ", h("span", { className: "del" }, "−" + review.pr.deletions)));
			return h(
				"button",
				{ type: "button", className: "card", "data-project": project.id, disabled: !href, onclick: function () { if (href) yard.open(href); } },
				h("div", { className: "card-top" }, h("span", { className: "ref" }, "Project")),
				h("div", { className: "card-title" }, (data(project, "Title") || {}).text || "Untitled"),
				meta,
			);
		};

		var card = function (item) {
			if (!item.task) return projectCard(item.project);
			var task = item.task;
			var status = data(task, "Status") || {};
			var review = item.project ? data(item.project, "Review") : null;
			var key = agentKey(task);
			var agent = data(task, "Agent") || {};
			var meta = h("div", { className: "card-meta" });
			if (key) meta.appendChild(h("span", { className: "tag" }, h("span", { className: "dot " + (((data(agentOf(key), "Status") || {}).state) || "") }), nameOf(key)));
			if (!item.project && agent.whenFree) meta.appendChild(h("span", { className: "tag info" }, "Starts when free"));
			if (review && NEEDS[review.state]) meta.appendChild(h("span", { className: "tag warn" }, NEEDS[review.state]));
			if (review && review.criteriaTotal) meta.appendChild(h("span", null, review.criteriaDone + "/" + review.criteriaTotal + " criteria"));
			if (review && review.pr) meta.appendChild(h("span", { className: "diff" }, h("span", { className: "add" }, "+" + review.pr.additions), " ", h("span", { className: "del" }, "−" + review.pr.deletions)));
			return h(
				"button",
				{ type: "button", className: "card" + (state.open === task.id ? " open" : ""), "data-ticket": task.id, onclick: function () { openDrawer(task.id); } },
				h("div", { className: "card-top" }, h("span", { className: "ref" }, status.label || ""), status.state === "review" ? h("span", { className: "tag" }, "In review") : null),
				h("div", { className: "card-title" }, (data(task, "Title") || {}).text || "Untitled"),
				meta.childNodes.length ? meta : null,
			);
		};

		var render = function () {
			var cols = arrange(state.tasks, state.projects);
			var root = $("columns");
			root.textContent = "";
			root.setAttribute("aria-busy", state.loaded ? "false" : "true");
			COLUMNS.forEach(function (col) {
				var items = cols[col.id].filter(shown);
				var list = h("div", { className: "cards" });
				if (!items.length) list.appendChild(h("p", { className: "empty" }, col.empty));
				items.forEach(function (item) {
					list.appendChild(card(item));
				});
				root.appendChild(
					h(
						"section",
						{ className: "column " + col.id, "data-column": col.id, "aria-label": col.label },
						h("header", { className: "column-head" }, h("h3", null, col.label), h("span", { className: "count" }, items.length ? String(items.length) : "")),
						col.hint ? h("p", { className: "column-hint" }, col.hint) : null,
						list,
					),
				);
			});
			var needs = cols.needs.length;
			$("summary").textContent = needs ? needs + (needs === 1 ? " needs you" : " need you") : "";
			renderChips(cols);
			renderDrawer();
		};

		var renderChips = function (cols) {
			var root = $("chips");
			root.textContent = "";
			var counts = {};
			["ready", "working", "needs"].forEach(function (c) {
				cols[c].forEach(function (item) {
					var k = agentKey(item.task);
					if (k) counts[k] = (counts[k] || 0) + 1;
				});
			});
			var chip = function (key, label, dot) {
				return h(
					"button",
					{ type: "button", className: "chip", "aria-pressed": state.filter === key ? "true" : "false", onclick: function () { state.filter = state.filter === key ? null : key; render(); } },
					dot === undefined ? null : h("span", { className: "dot " + dot, title: dot === "free" ? "Free" : dot === "busy" ? "Working" : "Off" }),
					label,
					key && counts[key] ? h("span", { className: "count" }, String(counts[key])) : null,
				);
			};
			root.appendChild(chip(null, "All"));
			state.agents.forEach(function (a) {
				root.appendChild(chip(a.id, (data(a, "Title") || {}).text || rawId(a.id), (data(a, "Status") || {}).state || "off"));
			});
		};

		// ---- The drawer ---------------------------------------------------------------------------------------------
		var openDrawer = function (taskId, tab) {
			state.open = taskId;
			state.tab = tab || null;
			$("drawer").hidden = false;
			render();
		};
		var closeDrawer = function () {
			state.open = null;
			$("drawer").hidden = true;
			render();
		};

		var projectRef = function (project) {
			return "project:" + rawId(project.id);
		};

		var reply = function (project, label, placeholder, done) {
			var box = h("textarea", { rows: 4, placeholder: placeholder });
			var send = h("button", {
				type: "button",
				className: "btn",
				textContent: label,
				onclick: function () {
					var text = box.value.trim();
					if (!text) return box.focus();
					send.disabled = true;
					call("core.project.reply", { project: projectRef(project), text: text }).then(function (out) {
						send.disabled = false;
						if (!out) return;
						box.value = "";
						toast(done);
						reload();
					});
				},
			});
			return h("div", { className: "field" }, box, h("div", { className: "actions" }, send));
		};

		var openProject = function (project) {
			var href = (data(project, "Preview") || {}).href;
			return href ? h("button", { type: "button", className: "btn ghost", textContent: "Open the project", onclick: function () { yard.open(href); } }) : null;
		};

		var planTab = function (item) {
			var project = item.project;
			if (!project) return [h("p", { className: "muted" }, item.task && agentKey(item.task) ? "No plan yet. Start the ticket and, in the plan-first flow, its agent writes a plan for you to approve here." : "No plan yet. Hand the ticket to an agent first.")];
			var review = data(project, "Review") || {};
			var text = (data(project, "Text") || {}).markdown || "";
			var out = [];
			if (review.state === "plan") {
				var approve = h("button", {
					type: "button",
					className: "btn primary",
					textContent: "Approve plan and start",
					onclick: function () {
						approve.disabled = true;
						call("core.project.approve", { project: projectRef(project) }).then(function (res) {
							approve.disabled = false;
							if (res) {
								toast("Approved. The agent starts the work.");
								reload();
							}
						});
					},
				});
				out.push(h("div", { className: "callout warn" }, h("strong", null, "Plan to review"), h("span", null, "The agent waits for you to approve its plan, or to ask for changes.")));
				out.push(text ? markdown(doc, text) : h("p", { className: "muted" }, "The plan is in the project."));
				out.push(h("div", { className: "actions" }, approve, openProject(project)));
				out.push(h("h3", null, "Ask for changes"));
				out.push(reply(project, "Send changes", "What to change in the plan", "Sent to the agent."));
			} else {
				out.push(h("p", { className: "muted" }, "The plan was approved."));
				if (text) out.push(markdown(doc, text));
				out.push(h("div", { className: "actions" }, openProject(project)));
			}
			return out;
		};

		var reviewTab = function (item) {
			var project = item.project;
			if (!project) return [h("p", { className: "muted" }, "Nothing to review until the ticket is started.")];
			var review = data(project, "Review") || {};
			var out = [];
			var facts = h("dl", { className: "kv" });
			if (review.criteriaTotal) {
				var pct = Math.round((100 * (review.criteriaDone || 0)) / review.criteriaTotal);
				facts.appendChild(h("dt", null, "Criteria"));
				facts.appendChild(h("dd", null, h("div", null, review.criteriaDone + " of " + review.criteriaTotal + " met"), h("div", { className: "progress", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }, h("span", { style: "width:" + pct + "%" }))));
			}
			if (review.pr) {
				facts.appendChild(h("dt", null, "Pull request"));
				facts.appendChild(h("dd", null, "#" + review.pr.number + " · " + review.pr.state + " · ", h("span", { className: "diff" }, h("span", { className: "add" }, "+" + review.pr.additions), " ", h("span", { className: "del" }, "−" + review.pr.deletions))));
			}
			if (review.state === "work") {
				out.push(h("div", { className: "callout warn" }, h("strong", null, "Work to review"), h("span", null, review.pr ? "The agent finished. Look over the pull request and merge it." : "The agent finished. The work is ready to push.")));
				if (facts.childNodes.length) out.push(facts);
				if (review.summary) out.push(markdown(doc, review.summary));
				var done = h("button", {
					type: "button",
					className: "btn primary",
					textContent: "Mark the ticket done",
					onclick: function () {
						done.disabled = true;
						call("core.task.set", { task: item.task.id, status: "done" }).then(function (res) {
							done.disabled = false;
							if (res) reload();
						});
					},
				});
				out.push(h("div", { className: "actions" }, openProject(project), done));
				out.push(h("h3", null, "Ask for more"));
				out.push(reply(project, "Send changes", "What else to change", "Sent to the agent."));
			} else if (review.state === "question") {
				out.push(h("div", { className: "callout warn" }, h("strong", null, "Question"), h("span", null, "The agent stopped and waits for you.")));
				if (review.summary) out.push(markdown(doc, review.summary));
				out.push(reply(project, "Answer", "Your answer", "Answered. The agent goes on."));
				out.push(h("div", { className: "actions" }, openProject(project)));
			} else {
				out.push(h("p", { className: "muted" }, review.state === "done" ? "Done." : review.state === "plan" ? "The plan waits for you: see Plan." : "The agent is working on it."));
				if (facts.childNodes.length) out.push(facts);
				if (review.summary) out.push(markdown(doc, review.summary));
				out.push(h("div", { className: "actions" }, openProject(project)));
			}
			return out;
		};

		/** The agents and rules as options of a compose `select`: grouped, with "nobody yet" first. */
		var agentOptions = function () {
			var options = [{ value: "", label: "Nobody yet (Inbox)" }];
			state.agents.forEach(function (a) {
				var tags = (data(a, "Tags") || {}).tags || [];
				options.push({ value: a.id, label: (data(a, "Title") || {}).text || rawId(a.id), group: isRule(a) ? "Rules" : "Agents", hint: !isRule(a) && tags[1] ? tags[1] : undefined });
			});
			return options;
		};

		/** A refusal as words the sidebar shows (a "needs approval" reads as one too). */
		var said = function (err) {
			return String((err && err.message) || err || "That did not work.");
		};
		var tried = function (action, args) {
			return yard.call(action, args).then(function (out) {
				if (out && out.needs_approval) throw new Error("Yard asks you to approve that first.");
				return out;
			});
		};

		/** Opens Yard's sidebar to write in; an older Yard without it says so. */
		var compose = function (spec, onsubmit) {
			if (typeof yard.compose !== "function") {
				toast("This Yard cannot open the ticket sidebar. Reload the page.");
				return Promise.resolve(null);
			}
			return yard.compose(spec, onsubmit).catch(function (err) {
				toast(said(err));
				return null;
			});
		};

		var agentSelect = function (selected, name) {
			var select = h("select", { name: name || "agent" });
			select.appendChild(h("option", { value: "" }, "No one yet (Inbox)"));
			var agents = h("optgroup", { label: "Agents" });
			var rules = h("optgroup", { label: "Rules" });
			state.agents.forEach(function (a) {
				var tags = (data(a, "Tags") || {}).tags || [];
				var detail = isRule(a) ? "" : tags[1] ? " · " + tags[1] : "";
				var option = h("option", { value: a.id }, ((data(a, "Title") || {}).text || rawId(a.id)) + detail);
				if (a.id === selected) option.selected = true;
				(isRule(a) ? rules : agents).appendChild(option);
			});
			if (agents.childNodes.length) select.appendChild(agents);
			if (rules.childNodes.length) select.appendChild(rules);
			return select;
		};

		var ticketTab = function (item) {
			var task = item.task;
			var agent = data(task, "Agent") || {};
			var text = (data(task, "Text") || {}).markdown || "";
			var select = agentSelect(agentKey(task));
			var whenFree = h("input", { type: "checkbox", checked: !!agent.whenFree });
			var started = !!data(task, "Project");
			var save = h("button", {
				type: "button",
				className: "btn",
				textContent: "Save",
				onclick: function () {
					save.disabled = true;
					call("core.task.set", { task: task.id, agent: agentChoice(select.value, state.agents, whenFree.checked) }).then(function (res) {
						save.disabled = false;
						if (res) {
							toast("Saved.");
							reload();
						}
					});
				},
			});
			var edit = h("button", {
				type: "button",
				className: "btn",
				"data-edit-details": true,
				textContent: "Edit details",
				onclick: function () {
					compose(
						{
							heading: "Edit " + ((data(task, "Status") || {}).label || "ticket"),
							submit: "Save",
							title: { label: "Title", placeholder: "What needs doing?", value: (data(task, "Title") || {}).text || "" },
							body: { label: "Details", placeholder: "What done looks like. Attach files, or @ a doc, project or repo.", value: text },
						},
						function (v) {
							if (!v.title.trim()) return "Give the ticket a title.";
							return tried("core.task.set", { task: task.id, title: v.title.trim(), body: v.body || null }).then(
								function () {
									toast("Saved.");
									reload();
								},
								said,
							);
						},
					);
				},
			});
			var out = [
				h("section", { className: "details" }, h("header", { className: "details-head" }, h("h3", null, "Details"), edit), text.trim() ? markdown(doc, text) : h("p", { className: "muted" }, "No details yet.")),
				h("label", { className: "field" }, h("span", null, "Hand to"), select),
				h("label", { className: "check" }, whenFree, "Start when free"),
			];
			var buttons = h("div", { className: "actions" }, save);
			if (!started) {
				var go = h("button", {
					type: "button",
					className: "btn primary",
					textContent: "Start now",
					onclick: function () {
						var choice = agentChoice(select.value, state.agents, false) || {};
						go.disabled = true;
						call("core.task.start", { task: task.id, agentId: choice.agentId, ruleId: choice.ruleId }).then(function (res) {
							go.disabled = false;
							if (res) {
								toast("Started.");
								reload();
							}
						});
					},
				});
				buttons.appendChild(go);
			}
			var drop = h("button", {
				type: "button",
				className: "btn ghost",
				textContent: "Drop",
				onclick: function () {
					call("core.task.set", { task: task.id, status: "dropped" }).then(function (res) {
						if (res) {
							closeDrawer();
							reload();
						}
					});
				},
			});
			buttons.appendChild(drop);
			out.push(buttons);
			var open = (data(task, "Preview") || {}).href;
			if (open) out.push(h("div", { className: "actions" }, h("button", { type: "button", className: "btn ghost", textContent: "Open in Plan", onclick: function () { yard.open(open); } })));
			return out;
		};

		var defaultTab = function (item) {
			var review = item.project ? data(item.project, "Review") : null;
			if (review && review.state === "plan") return "plan";
			if (review && (review.state === "work" || review.state === "question" || review.state === "working")) return "review";
			return "ticket";
		};

		var renderDrawer = function () {
			if (!state.open) return;
			var task = state.tasks.filter(function (t) {
				return t.id === state.open;
			})[0];
			if (!task) return closeDrawer();
			var link = data(task, "Project");
			var project = link
				? state.projects.filter(function (p) {
						return rawId(p.id) === link.id;
					})[0] || null
				: null;
			var item = { task: task, project: project };
			var tab = state.tab || defaultTab(item);
			var review = project ? data(project, "Review") : null;
			var column = columnOf(task, project);
			$("drawer-ref").textContent = (data(task, "Status") || {}).label || "";
			$("drawer-title").textContent = (data(task, "Title") || {}).text || "Untitled";
			var label = review && NEEDS[review.state] ? NEEDS[review.state] : (COLUMNS.filter(function (c) { return c.id === column; })[0] || {}).label || "";
			$("drawer-state").className = "tag" + (review && NEEDS[review.state] ? " warn" : "");
			$("drawer-state").textContent = label;
			Array.prototype.forEach.call(doc.querySelectorAll(".tabs button"), function (b) {
				b.setAttribute("aria-selected", b.getAttribute("data-tab") === tab ? "true" : "false");
			});
			var body = $("drawer-body");
			body.textContent = "";
			(tab === "plan" ? planTab(item) : tab === "review" ? reviewTab(item) : ticketTab(item)).forEach(function (el) {
				if (el) body.appendChild(el);
			});
		};

		// ---- New ticket ---------------------------------------------------------------------------------------------
		// Written in Yard's sidebar (`yard.compose`), sent with core actions: no form, which the frame's sandbox refuses.
		var newTicket = function () {
			var made = null;
			compose(
				{
					heading: "New ticket",
					submit: "Add ticket",
					title: { label: "Title", placeholder: "Fix the checkout total on mobile", value: "" },
					body: { label: "Details", placeholder: "What done looks like. Attach files, or @ a doc, project or repo.", value: "" },
					fields: [
						{ name: "agent", label: "Hand to", type: "select", value: state.filter || "", options: agentOptions() },
						{
							name: "start",
							label: "Start",
							type: "choice",
							value: "later",
							options: [
								{ value: "later", label: "Wait in Ready" },
								{ value: "free", label: "When free" },
								{ value: "now", label: "Now" },
							],
						},
						{
							name: "flow",
							label: "Flow",
							type: "select",
							value: "",
							options: [
								{ value: "", label: "The workspace's default" },
								{ value: "spec", label: "Plan first, then work" },
								{ value: "direct", label: "Straight to work" },
							],
						},
					],
				},
				function (v) {
					var title = v.title.trim();
					var startWith = v.fields.start;
					var choice = agentChoice(v.fields.agent, state.agents, startWith === "free");
					if (!title) return "Give the ticket a title.";
					if (startWith !== "later" && !choice) return "Pick an agent or a rule to start it.";
					if (choice && v.fields.flow) choice.flow = v.fields.flow;
					// A second submit after a failed start must not add the ticket again.
					var ticket = made
						? Promise.resolve(made)
						: tried("core.task.create", { title: title, body: v.body || undefined, agent: choice || undefined }).then(function (out) {
								made = out;
								return out;
							});
					return ticket
						.then(function (out) {
							if (startWith !== "now") return out;
							return tried("core.task.start", { task: out.id }).then(function () {
								return out;
							});
						})
						.then(
							function (out) {
								toast((out.ref || "The ticket") + " added.");
								reload();
							},
							function (err) {
								if (made) reload();
								return made ? (made.ref || "The ticket") + " was added, but did not start: " + said(err) : said(err);
							},
						);
				},
			);
		};

		// ---- Wiring -------------------------------------------------------------------------------------------------
		$("new-ticket").addEventListener("click", newTicket);
		$("drawer-close").addEventListener("click", closeDrawer);
		Array.prototype.forEach.call(doc.querySelectorAll(".tabs button"), function (b) {
			b.addEventListener("click", function () {
				state.tab = b.getAttribute("data-tab");
				renderDrawer();
			});
		});
		doc.addEventListener("keydown", function (e) {
			if (e.key === "Escape" && state.open) closeDrawer();
		});

		["task", "project", "agent"].forEach(function (kind) {
			yard.watch(kind, reload);
		});
		// Agents' states and pull requests change without an entity event: read again now and then too.
		setInterval(load, 30000);
		render();
		load();
	}

	if (typeof window !== "undefined" && window.yard && typeof document !== "undefined") start(window.yard, document);
	else if (typeof globalThis !== "undefined") globalThis.ticketsBoard = logic;
})();
