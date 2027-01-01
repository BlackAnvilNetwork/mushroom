// Only story metadata survives a reload in the same tab. Scripts and takes
// live in the open studio alone.
const key = "mushroom:studio-queue:v1";
const storyKey = story => String(story.id || story.url || story.title);
let queue = [];
try {
  const saved = JSON.parse(sessionStorage.getItem(key));
  if (Array.isArray(saved)) queue = saved.filter(s => typeof s?.title === "string");
} catch { /* Storage is optional. */ }

function queued(id) {
  return queue.some(s => storyKey(s) === id);
}

function paint(button) {
  const active = queued(button.dataset.story);
  const label = active ? "Remove from recording queue" : "Add to recording queue";
  button.title = label;
  button.setAttribute("aria-label", label + " · " + button.dataset.headline);
  button.setAttribute("aria-pressed", String(active));
  button.textContent = button.dataset.full ? (active ? "✓ Queued" : "+ Queue") : (active ? "✓" : "+");
}

function toggle(story) {
  const id = storyKey(story);
  if (queued(id)) queue = queue.filter(s => storyKey(s) !== id);
  else {
    const copy = {};
    for (const field of ["id", "title", "url", "source", "sourceId", "category", "categoryId",
      "timestamp", "summary", "soundByte", "why_it_matters", "kind", "score"]) {
      if (["string", "number"].includes(typeof story[field])) copy[field] = story[field];
    }
    queue.push(copy);
  }
  try { sessionStorage.setItem(key, JSON.stringify(queue)); } catch { /* Keep in memory. */ }
  document.querySelectorAll(".msh-queue-toggle").forEach(paint);
}

export function queueButton(el, story, full = false) {
  const button = el("button", {
    type: "button", class: "msh-queue-toggle", "data-story": storyKey(story),
    "data-headline": story.title, "data-full": full ? "yes" : null,
    onClick: event => {
      event.stopPropagation();
      event.preventDefault();
      toggle(story);
    },
    onKeydown: e => { if ([" ", "Enter"].includes(e.key)) e.stopPropagation(); },
  });
  paint(button);
  return button;
}

export function studioTools(el, story, go) {
  const button = (text, onClick) => el("button", { type: "button", class: "msh-btn", onClick }, text);
  const other = () => queue.filter(s => storyKey(s) !== storyKey(story));
  const list = el("div", { class: "msh-queue-list" });
  const count = el("summary");
  const queuePanel = el("details", { class: "msh-studio-section" }, [count, list]);
  const next = button("Next story →", () => move(other()[0]));
  function move(target) {
    if (!target || !go(target)) return;
    if (completed && queued(storyKey(story))) toggle(story);
  }
  let completed = false;
  function populate() {
    count.textContent = "Recording queue · " + queue.length;
    next.hidden = !completed || !other().length;
    const current = queueButton(el, story, true);
    current.addEventListener("click", populate);
    list.replaceChildren(el("div", {}, [el("span", {}, "This story"), current]));
    for (const item of other()) {
      const remove = queueButton(el, item);
      remove.addEventListener("click", populate);
      list.append(el("div", {}, [button(item.title, () => move(item)), remove]));
    }
    if (!other().length) list.append(el("small", {}, "Use + beside a story’s camera to line up your next recording."));
  }
  populate();

  const summary = [story.soundByte, story.summary, story.why_it_matters]
    .find(s => typeof s === "string" && s.trim() && s.trim() !== story.title);
  const script = el("textarea", { "aria-label": "Teleprompter script", rows: 4, maxlength: 4000 });
  script.value = [story.title, summary].filter(Boolean).join("\n\n");
  const timing = el("small");
  const pace = el("select", { "aria-label": "Reading speed" },
    [110, 140, 170].map(n => el("option", { value: n }, n + " wpm")));
  pace.value = "140";
  function estimate() {
    const words = script.value.match(/\S+/g)?.length || 0;
    const seconds = Math.ceil(60 * words / Number(pace.value));
    timing.textContent = "About " + seconds + "s" + (seconds > 60 ? " · over the 60s limit" : "");
    return seconds;
  }
  script.oninput = pace.onchange = estimate;
  estimate();
  const prompt = el("details", { class: "msh-studio-section msh-prompt" }, [
    el("summary", {}, "Teleprompter"),
    script, el("div", { class: "msh-video-row" }, [pace, timing]),
    el("small", {}, "Edit your script and leave this open to scroll when you record. Only you see it."),
  ]);
  const notes = el("details", { class: "msh-studio-section" }, [
    el("summary", {}, "Talking points"),
    el("ul", {}, [el("li", {}, summary || story.title),
      el("li", {}, "Who is affected, and why does this matter?"),
      el("li", {}, "What’s your take? What should viewers watch next?")]),
  ]);
  let frame;
  function state(name) {
    cancelAnimationFrame(frame);
    completed = name === "done";
    next.hidden = !completed || !other().length;
    queuePanel.hidden = ["recording", "saving"].includes(name);
    if (queuePanel.hidden) queuePanel.open = false;
    const recording = name === "recording";
    script.readOnly = pace.disabled = recording;
    if (!recording || !prompt.open) return;
    script.scrollTop = 0;
    const start = performance.now(), duration = Math.max(1, estimate() * 1000);
    const scroll = now => {
      const fraction = Math.min(1, (now - start) / duration);
      script.scrollTop = (script.scrollHeight - script.clientHeight) * fraction;
      if (fraction < 1 && prompt.open) frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(scroll);
  }
  return { notes, prompt, queuePanel, next, state, dispose: () => cancelAnimationFrame(frame) };
}
