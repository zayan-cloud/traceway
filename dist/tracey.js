"use strict";

const traceyWidgets = {
  trade: { label: "CUSMA review", terms: /\b(?:cusma|review|trade( updates)?|compliance|tracker|certificates?)\b/i },
  map: { label: "Product Map", terms: /\b(?:map|globe|shipments?|shipping|freight|origins?|supply chain)\b/i },
  passport: { label: "Buyer passport", terms: /\b(?:passport|buyer|publication|exports?|approved fields)\b/i },
};
let traceyHidden = false;
const traceyVisibilityKey = () => `traceway:hide-tracey:${workspaceKey}:${mockWorkspace ? "sample" : "workspace"}`;

function readTraceyVisibility() {
  try {
    traceyHidden = sessionStorage.getItem(traceyVisibilityKey()) === "true";
  } catch {
    traceyHidden = false;
  }
}

function setTraceyHidden(hidden) {
  traceyHidden = hidden;
  el("tracey-companion").hidden = hidden;
  el("tracey-restore").hidden = !hidden;
  try {
    if (hidden) sessionStorage.setItem(traceyVisibilityKey(), "true");
    else sessionStorage.removeItem(traceyVisibilityKey());
  } catch {
    // The current page still honors the preference when storage is unavailable.
  }
}

function validTraceyOrder(items) {
  return Array.isArray(items) && items.length > 0 &&
    new Set(items).size === items.length &&
    items.every((item) => typeof item === "string" && Object.hasOwn(traceyWidgets, item));
}

function traceyAvatar() {
  return '<span class="tracey-avatar" aria-hidden="true"><span class="tracey-face"><i></i><i></i></span></span>';
}

function traceyRobot() {
  return `<span class="tracey-pet" aria-hidden="true">
      <span class="tracey-shadow"></span>
      <span class="tracey-robot">
        <span class="tracey-leg tracey-leg-left"></span><span class="tracey-leg tracey-leg-right"></span>
        <span class="tracey-arm tracey-arm-left"></span><span class="tracey-arm tracey-arm-right"></span>
        <span class="tracey-body"></span>
        <span class="tracey-head">
          <span class="tracey-antenna"></span>
          <span class="tracey-screen"><span class="tracey-eye"></span><span class="tracey-eye"></span><span class="tracey-mouth"></span></span>
        </span>
      </span>
    </span>`;
}

function asksTraceyToDance(prompt) {
  const words = prompt.toLowerCase().replace(/[^a-z]+/g, " ").trim();
  return /^(?:(?:hey|hi) )?(?:tracey )?(?:(?:can|could|would|will) you )?(?:please )?(?:dance(?: (?:for me|a little))?|do (?:a |a little )?dance|show me (?:your )?dance moves)(?: (?:tracey|please)){0,2}$/.test(words);
}

function traceyDanceReply() {
  traceyDance();
  return `<span class="tracey-dance">${traceyRobot()}<span>Beep boop! Watch me go.</span></span>`;
}

// Makes the corner robot dance for a few seconds. Triggered by typing "dance"
// anywhere on the page, or by asking Tracey to dance in either text box.
let traceyDanceTimer;
function traceyDance() {
  const companion = document.getElementById("tracey-companion");
  if (!companion || companion.hidden) return;
  const reaction = companion.querySelector(".tracey-reaction");
  clearTimeout(traceyDanceTimer);
  companion.classList.remove("tracey-dancing", "tracey-waving");
  void companion.offsetWidth; // restart the animation if it is already running
  companion.classList.add("tracey-dancing");
  if (reaction) {
    reaction.textContent = "Beep boop! 🎶";
    reaction.hidden = false;
  }
  traceyDanceTimer = setTimeout(() => {
    companion.classList.remove("tracey-dancing");
    if (reaction) {
      reaction.hidden = true;
      reaction.textContent = "Oh, hi!";
    }
  }, 3800);
}

(() => {
  let typed = "";
  document.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
    const target = event.target;
    const field = target.closest?.("input, textarea, select, [contenteditable='true']");
    // Outside text fields, the letters d-a-n-c-e in a row start the dance.
    if (field) return;
    typed = (typed + event.key.toLowerCase()).slice(-5);
    if (typed === "dance") {
      typed = "";
      traceyDance();
    }
  });
  // Inside Tracey's text boxes, typing exactly "dance" starts the dance straight away.
  document.addEventListener("input", (event) => {
    const field = event.target;
    if (!field.matches?.("#tracey-question, #tracey-dialog textarea, #tracey-dialog input[type='text']")) return;
    if (field.value.trim().toLowerCase() === "dance") traceyDance();
  });
})();

function mountTraceyCompanion() {
  const companion = el("tracey-companion");
  companion.innerHTML = `<p class="tracey-reaction" aria-hidden="true" hidden>Oh, hi!</p>
    <button type="button" class="tracey-launch" data-action="tracey-open" aria-haspopup="dialog">
      ${traceyRobot()}
      <span class="tracey-label">Ask Tracey</span>
    </button>`;
  companion.hidden = traceyHidden;
  const launcher = companion.querySelector(".tracey-launch");
  const reaction = companion.querySelector(".tracey-reaction");
  const motion = matchMedia("(prefers-reduced-motion: no-preference)");

  function wave() {
    if (!motion.matches || !reaction.hidden) return;
    companion.classList.add("tracey-waving");
    reaction.hidden = false;
    setTimeout(() => {
      companion.classList.remove("tracey-waving");
      reaction.hidden = true;
    }, 2100);
  }

  launcher.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse") wave();
  });
  launcher.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse" || !motion.matches) return;
    const { left, top, width, height } = launcher.getBoundingClientRect();
    launcher.style.setProperty("--eye-x", `${(event.clientX - left) / width * 5 - 2.5}px`);
    launcher.style.setProperty("--eye-y", `${(event.clientY - top) / height * 3 - 1.5}px`);
  });
  launcher.addEventListener("pointerleave", () => {
    launcher.style.removeProperty("--eye-x");
    launcher.style.removeProperty("--eye-y");
  });
  setTimeout(() => {
    if (!companion.hidden && !document.hidden && !document.querySelector("dialog[open]")) wave();
  }, 1400);
}

function localTraceyDraft(prompt, current) {
  const matches = [], excluded = new Set();
  for (const clause of prompt.split(/[,.;]|\b(?:and then|then|but|and)\b/i)) {
    const offset = clause.search(/\b(?:hide|remove|without|skip|exclude|leave out|no|don['’]t show)\b/i);
    const widgets = Object.entries(traceyWidgets)
      .map(([id, widget]) => [id, clause.search(widget.terms)])
      .filter(([, index]) => index >= 0)
      .sort((a, b) => a[1] - b[1]);
    for (const [id, index] of widgets) {
      if (offset >= 0 && index > offset) excluded.add(id);
      else if (!matches.includes(id)) matches.push(id);
    }
  }
  const explicit = matches.filter((id) => !excluded.has(id));
  const extras = current.filter((id) => !excluded.has(id) && !explicit.includes(id));
  const only = /\b(?:only|just)\b/i.test(prompt);
  const proposed = only && explicit.length ? explicit : [...explicit, ...extras];
  return { widgets: proposed, matched: matches.length > 0 || excluded.size > 0 };
}

function traceyFilePanel() {
  const hasFiles = state.sources.length > 0;
  return `<div class="tracey-content" id="tracey-files-panel">
    ${hasFiles ? "" : `<p>Import files into this workspace to ask about them.</p>
      <a class="button white tracey-add-files" href="#setup" data-tracey-import>Go to file import</a>`}
    <form id="tracey-files-form">
      <label for="tracey-question">Ask a question about your files</label>
      <textarea id="tracey-question" rows="2" maxlength="400" required ${hasFiles ? 'placeholder="What did the buyer request?"' : ""}></textarea>
      ${hasFiles ? `<div class="tracey-examples" aria-label="Example file questions">
        <button type="button" class="button white" data-question="What did the buyer request?">Buyer request</button>
        <button type="button" class="button white" data-question="What are the shipping costs for each good?">Shipping costs</button>
        <button type="button" class="button white" data-question="Which inputs have unresolved material origin?">Missing origins</button>
      </div>` : ""}
      <div class="tracey-submit"><button type="submit" class="button primary">Ask about files</button>
      <small>${mockWorkspace ? "Fictional sample files" : "Questions and files stay on this device"}</small></div>
    </form>
    <div id="tracey-file-answers" aria-live="polite"></div>
  </div>`;
}

function bindTraceyFiles() {
  const form = el("tracey-files-form");
  const input = el("tracey-question");
  const answerPanel = el("tracey-file-answers");
  let previous;
  form.addEventListener("click", (event) => {
    if (!event.target.dataset.question) return;
    input.value = event.target.dataset.question;
    input.focus();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question) return;
    const dancing = asksTraceyToDance(question);
    const result = dancing ? {} : TraceyFiles.answer(question, state.sources.map(({ document }) => document), model, previous);
    const seen = new Set();
    const refs = (result.refs || []).filter((ref) => {
      if (!sourceIndex.has(ref?.sourceId)) return false;
      const key = JSON.stringify([ref.sourceId, ref.locator]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (!dancing) previous = { refs };
    const reply = document.createElement("article");
    reply.className = "tracey-file-answer";
    reply.innerHTML = `<h3>${esc(question)}</h3>${dancing ? traceyDanceReply() : `<p>${esc(result.text)}</p>`}
      ${result.lines?.length ? `<ul class="tracey-answer-lines">${result.lines.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>` : ""}
      ${result.quote ? `<blockquote>${esc(result.quote)}</blockquote>` : ""}
      ${refs.length ? `<details class="tracey-answer-sources" open><summary>Sources (${refs.length})</summary><ol>
      ${refs.map((ref) => {
        const name = sourceIndex.get(ref.sourceId).document.name;
        return `<li><button type="button" class="text-button tracey-citation" data-source="${esc(ref.sourceId)}" data-locator="${esc(ref.locator)}">${esc(name)}${ref.locator ? ` · ${esc(ref.locator)}` : ""}</button>
        ${ref.excerpt && ref.excerpt !== result.quote ? `<blockquote>${esc(ref.excerpt)}</blockquote>` : ""}
        ${ref.english ? `<p><strong>English interpretation</strong> ${esc(ref.english)}</p>` : (window.TracewayTranslate?.block(ref.excerpt) || "")}</li>`;
      }).join("")}</ol></details>` : ""}`;
    answerPanel.replaceChildren(reply);
    input.value = "";
    reply.scrollIntoView({ block: "start", behavior: "instant" });
  });
}

function openTracey(trigger) {
  if (busy) {
    notify("Tracey will be ready as soon as the current workspace action finishes.");
    return;
  }
  const panel = el("tracey-dialog");
  panel.innerHTML = `<div class="tracey-panel">
    <header class="tracey-header">${traceyAvatar()}<h2 id="tracey-title">Tracey</h2>
      <div class="tracey-header-actions"><button type="button" class="button white tracey-hide">Hide Tracey</button>
        <button type="button" class="button white tracey-close" aria-label="Close Tracey">×</button></div>
    </header>
    <nav class="tracey-tools" aria-label="Tracey tools">
      <button type="button" class="button white" data-tracey-tool="files" aria-controls="tracey-files-panel" aria-pressed="true">Files Q&A</button>
      <button type="button" class="button white" data-tracey-tool="layout" aria-controls="tracey-layout-panel" aria-pressed="false">Customize dashboard</button>
    </nav>
    ${traceyFilePanel()}
    <div class="tracey-content" id="tracey-layout-panel" hidden>
      <form id="tracey-form">
        <label for="tracey-prompt">What do you want to see first?</label>
        <textarea id="tracey-prompt" rows="2" maxlength="400" required placeholder="Put the map first, then CUSMA review. Hide the passport."></textarea>
        <div class="tracey-examples" aria-label="Example requests">
          <button type="button" class="button white" data-prompt="Put the map and freight first">Map first</button>
          <button type="button" class="button white" data-prompt="Put CUSMA review first, then the map">CUSMA first</button>
          <button type="button" class="button white" data-prompt="Show only the buyer passport">Passport only</button>
        </div>
        <div class="tracey-submit"><button type="submit" class="button white">Draft layout</button><small id="tracey-mode">Local draft · runs in this browser</small></div>
      </form>
      <div class="tracey-preview">
        <h3>Layout preview</h3>
        <ol id="tracey-order"></ol>
        <div id="tracey-add" class="tracey-examples"></div>
      </div>
      <p id="tracey-feedback" role="status" aria-live="polite"></p>
      <button id="tracey-apply" class="button primary">Apply to my dashboard</button>
    </div>
  </div>`;
  const saved = state.setup.customStages;
  const preset = knownLayout(state.setup.layout) ? state.setup.layout : dashboardRecommendation(model).key;
  let order = [...(validTraceyOrder(saved) ? saved : dashboardLayouts[preset].stages)];
  let available = false, pending = false, saving = false, applied = false;
  const controller = new AbortController();
  const { signal } = controller;
  const form = el("tracey-form");
  const prompt = el("tracey-prompt");
  const draft = form.querySelector('[type="submit"]');
  const apply = el("tracey-apply");
  const list = el("tracey-order");
  const add = el("tracey-add");
  const close = panel.querySelector(".tracey-close");
  const hide = panel.querySelector(".tracey-hide");
  const feedback = (message) => { el("tracey-feedback").textContent = message; };
  const tools = [...panel.querySelectorAll("[data-tracey-tool]")];
  const fileControl = el("tracey-question");
  bindTraceyFiles();
  panel.querySelector("[data-tracey-import]")?.addEventListener("click", () => {
    applied = true;
    panel.close();
  });
  for (const tool of tools) {
    tool.addEventListener("click", () => {
      const showingFiles = tool.dataset.traceyTool === "files";
      for (const control of tools) control.setAttribute("aria-pressed", String(control === tool));
      el("tracey-files-panel").hidden = !showingFiles;
      el("tracey-layout-panel").hidden = showingFiles;
      (showingFiles ? fileControl : prompt).focus();
    });
  }

  function paint() {
    const disabled = pending || saving;
    prompt.readOnly = disabled;
    draft.disabled = disabled;
    apply.disabled = disabled;
    close.disabled = saving;
    hide.disabled = saving;
    for (const tool of tools) tool.disabled = saving;
    form.querySelectorAll("[data-prompt]").forEach((example) => { example.disabled = disabled; });
    list.innerHTML = order.map((id, index) => {
      const name = traceyWidgets[id].label;
      return `<li data-tracey-row="${id}" tabindex="-1"><span>${name}</span><span class="tracey-row-controls">
        <button type="button" class="button white" data-widget="${id}" data-move="-1" aria-label="Move ${name} up" ${disabled || index === 0 ? "disabled" : ""}>↑</button>
        <button type="button" class="button white" data-widget="${id}" data-move="1" aria-label="Move ${name} down" ${disabled || index === order.length - 1 ? "disabled" : ""}>↓</button>
        <button type="button" class="button white" data-widget="${id}" data-move="remove" aria-label="Remove ${name}" ${disabled || order.length === 1 ? "disabled" : ""}>×</button>
      </span></li>`;
    }).join("");
    add.innerHTML = Object.entries(traceyWidgets)
      .filter(([id]) => !order.includes(id))
      .map(([id, { label }]) => `<button type="button" class="button white" data-add="${id}" ${disabled ? "disabled" : ""}>Add ${label}</button>`)
      .join("");
  }

  paint();
  close.onclick = () => panel.close();
  hide.onclick = () => {
    setTraceyHidden(true);
    panel.close();
    notify("Use Show Tracey in the workspace menu to bring it back.");
  };
  panel.oncancel = (event) => { if (saving) event.preventDefault(); };
  panel.onclose = () => {
    controller.abort();
    if (applied) return;
    if (traceyHidden) {
      const restore = el("tracey-restore");
      const target = getComputedStyle(restore).visibility === "visible" ? restore : document.querySelector('[data-action="menu"]');
      target?.focus();
    } else if (trigger.isConnected) trigger.focus({ preventScroll: true });
  };
  form.addEventListener("click", (event) => {
    if (event.target.dataset.prompt) {
      prompt.value = event.target.dataset.prompt;
      prompt.focus();
    }
  });
  list.addEventListener("click", (event) => {
    const { widget, move } = event.target.dataset;
    if (!widget || pending || saving) return;
    const from = order.indexOf(widget);
    if (move === "remove") order.splice(from, 1);
    else {
      const to = from + Number(move);
      [order[from], order[to]] = [order[to], order[from]];
    }
    paint();
    const focused = move === "remove" ? order[Math.min(from, order.length - 1)] : widget;
    list.querySelector(`[data-tracey-row="${focused}"]`)?.focus();
  });
  add.addEventListener("click", (event) => {
    const id = event.target.dataset.add;
    if (!id || pending || saving) return;
    order.push(id);
    paint();
    list.querySelector(`[data-tracey-row="${id}"]`)?.focus();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const preference = prompt.value.trim();
    if (pending || saving || !preference) {
      if (!preference) feedback("Enter a dashboard preference or choose an example.");
      return;
    }
    if (asksTraceyToDance(preference)) {
      const reaction = el("tracey-feedback");
      reaction.innerHTML = traceyDanceReply();
      reaction.scrollIntoView({ block: "nearest" });
      return;
    }
    pending = true;
    paint();
    feedback(available ? "Tracey is drafting your layout…" : "Drafting in your browser…");
    let widgets, source;
    try {
      if (available) {
        const response = await fetch("/api/tracey", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: preference, current: order }), signal,
        });
        if (!response.ok) throw Error();
        ({ widgets } = await response.json());
        if (!validTraceyOrder(widgets)) throw Error();
        source = "GPT draft ready. You can change it before applying.";
      }
    } catch {
      if (signal.aborted) return;
      source = "GPT was unavailable. Showing a local draft.";
    }
    if (!widgets || !validTraceyOrder(widgets)) {
      const local = localTraceyDraft(preference, order);
      widgets = local.widgets;
      source ||= local.matched ? "Local draft ready. You can change it before applying." : "Try mentioning the map, CUSMA review, or buyer passport. You can also edit the preview.";
    }
    if (validTraceyOrder(widgets)) order = widgets;
    else source = "Keep at least one widget on your dashboard. Edit the preview to choose which one.";
    pending = false;
    paint();
    feedback(source);
    if (!el("tracey-layout-panel").hidden) draft.focus();
  });
  apply.onclick = async () => {
    if (pending || saving || busy || !validTraceyOrder(order)) return;
    saving = true;
    paint();
    feedback("Saving your layout…");
    try {
      await mutate((s) => {
        s.setup.customStages = [...order];
        if (!knownLayout(s.setup.layout)) s.setup.layout = order[0];
        s.setup.complete = true;
      });
      applied = true;
      panel.close();
      goToWorkspace("dashboard");
      notify("Your Tracey layout was saved.");
    } catch (error) {
      feedback(error.message || "Your layout could not be saved. Try again.");
      saving = false;
      paint();
      apply.focus();
    }
  };
  panel.showModal();
  fileControl.focus();
  fetch("/api/tracey", { signal, cache: "no-store" })
    .then((response) => response.ok && response.json())
    .then((result) => {
      available = result?.available === true && !mockWorkspace;
      if (available && !signal.aborted)
        el("tracey-mode").textContent = "GPT draft · your typed preference and widget order are sent to OpenAI";
    })
    .catch(() => {});
}
