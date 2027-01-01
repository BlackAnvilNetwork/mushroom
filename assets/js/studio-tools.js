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
  persist();
  document.querySelectorAll(".msh-queue-toggle").forEach(paint);
}

function persist() {
  try { sessionStorage.setItem(key, JSON.stringify(queue)); } catch { /* Keep in memory. */ }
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
  const list = el("ol", { class: "msh-lineup" });
  const count = el("span", { class: "msh-lineup-count" });
  const badge = el("span", { class: "msh-queue-count" });
  const current = queueButton(el, story, true);
  const announcement = el("span", { class: "msh-queue-announcement", "aria-live": "polite" });
  const empty = el("p", { class: "msh-lineup-empty" }, "Tap + beside a story in your feed to add it here.");
  const queuePanel = el("div", { class: "msh-queue-view" }, [
    el("div", { class: "msh-lineup-head" }, [count, current]), list, empty, announcement,
  ]);
  current.addEventListener("click", populate);
  const next = button("Next story →", () => move(other()[0]));
  function move(target) {
    if (!target || !go(target)) return;
    if (completed && queued(storyKey(story))) toggle(story);
  }
  let completed = false;
  function shift(item, neighbor, index) {
    const a = queue.indexOf(item), b = queue.indexOf(neighbor);
    if (a < 0 || b < 0) return;
    [queue[a], queue[b]] = [queue[b], queue[a]];
    persist();
    populate();
    const row = list.children[index];
    const control = row.querySelector(a < b ? ".msh-down" : ".msh-up");
    (control.disabled ? row.querySelector(".msh-open-story") : control).focus();
    announcement.textContent = item.title + " moved to position " + (index + 1);
  }
  function action(label, item, path, name, handler) {
    return el("button", {
      type: "button", class: "msh-story-action " + name, title: label,
      "aria-label": label + " · " + item.title, onClick: handler,
      html: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + path + '"/></svg>',
    });
  }
  function populate() {
    const upcoming = other();
    count.textContent = upcoming.length ? "Up next · " + upcoming.length : "No upcoming stories";
    badge.textContent = queue.length;
    badge.hidden = !queue.length;
    current.textContent = queued(storyKey(story)) ? "✓ This story queued" : "+ Add this story";
    empty.hidden = !!upcoming.length;
    next.hidden = !completed || !upcoming.length;
    list.replaceChildren();
    for (const [index, item] of upcoming.entries()) {
      const up = action("Move up", item, "M6 15l6-6 6 6", "msh-up", () => shift(item, upcoming[index - 1], index - 1));
      const down = action("Move down", item, "M6 9l6 6 6-6", "msh-down", () => shift(item, upcoming[index + 1], index + 1));
      up.disabled = index === 0;
      down.disabled = index === upcoming.length - 1;
      const remove = action("Remove from recording queue", item, "M6 6l12 12M6 18L18 6", "msh-remove", () => {
        toggle(item);
        populate();
        const row = list.children[index] || list.lastElementChild;
        (row?.querySelector(".msh-open-story") || current).focus();
        announcement.textContent = item.title + " removed";
      });
      const open = el("button", { type: "button", class: "msh-open-story", onClick: () => move(item), title: item.title }, [
        el("span", { class: "msh-position", "aria-hidden": "true" }, String(index + 1).padStart(2, "0")),
        el("span", {}, item.title),
      ]);
      list.append(el("li", {}, [open, up, down, remove]));
    }
  }
  populate();

  const summary = [story.soundByte, story.summary, story.why_it_matters]
    .find(s => typeof s === "string" && s.trim() && s.trim() !== story.title);
  const script = el("textarea", { "aria-label": "Teleprompter script", rows: 4, maxlength: 4000 });
  script.value = [story.title, summary].filter(Boolean).join("\n\n");
  const timing = el("small", { class: "msh-script-time" });
  const pace = el("select", { "aria-label": "Reading speed" },
    [110, 140, 170].map(n => el("option", { value: n }, n + " wpm")));
  pace.value = "140";
  function estimate() {
    const words = script.value.match(/\S+/g)?.length || 0;
    const seconds = Math.ceil(60 * words / Number(pace.value));
    timing.textContent = words + (words === 1 ? " word" : " words") + " · ~" + seconds + "s" +
      (seconds > 60 ? " · over 60s" : "");
    timing.classList.toggle("is-long", seconds > 60);
    return seconds;
  }
  script.oninput = pace.onchange = estimate;
  estimate();
  const pause = button("Pause scrolling", () => running ? stop() : play());
  const restart = button("Restart script", () => {
    script.scrollTop = 0;
    play();
  });
  const transport = el("div", { class: "msh-script-actions" }, [pause, restart]);
  const setup = el("div", { class: "msh-script-setup" }, [pace, timing]);
  const help = el("small", {}, "Leave Script open to scroll automatically when you record.");
  const prompt = el("details", { class: "msh-studio-section msh-prompt", open: true }, [
    el("summary", {}, "Teleprompter"),
    transport, script, setup, help,
  ]);
  const notes = el("details", { class: "msh-studio-section" }, [
    el("summary", {}, "Talking points"),
    el("ul", {}, [el("li", {}, summary || story.title),
      el("li", {}, "Who is affected, and why does this matter?"),
      el("li", {}, "What’s your take? What should viewers watch next?")]),
  ]);
  let frame, running = false;
  function stop() {
    cancelAnimationFrame(frame);
    running = false;
    pause.textContent = "Resume scrolling";
  }
  function play() {
    stop();
    if (!script.readOnly || !prompt.open) return;
    const range = script.scrollHeight - script.clientHeight;
    if (range <= 0) return;
    if (script.scrollTop >= range - 1) script.scrollTop = 0;
    const offset = script.scrollTop / range;
    const start = performance.now(), duration = Math.max(1, estimate() * 1000);
    running = true;
    pause.textContent = "Pause scrolling";
    const scroll = now => {
      if (!prompt.open || !script.getClientRects().length) return stop();
      const fraction = Math.min(1, offset + (now - start) / duration);
      script.scrollTop = (script.scrollHeight - script.clientHeight) * fraction;
      if (fraction < 1) frame = requestAnimationFrame(scroll);
      else {
        stop();
        pause.textContent = "Play again";
      }
    };
    frame = requestAnimationFrame(scroll);
  }
  // An intentional drag or wheel scroll hands control back to the reader.
  script.onpointerdown = script.onwheel = () => { if (running) stop(); };
  function showControls() {
    transport.hidden = !script.readOnly || script.scrollHeight <= script.clientHeight;
  }
  const observer = new ResizeObserver(showControls);
  observer.observe(script);
  function state(name, reading) {
    stop();
    completed = name === "done";
    next.hidden = !completed || !other().length;
    queuePanel.hidden = ["recording", "saving"].includes(name);

    const recording = name === "recording";
    script.readOnly = pace.disabled = recording;
    setup.hidden = help.hidden = recording;
    showControls();
    if (!recording || !reading || !prompt.open) return;
    script.scrollTop = 0;
    play();
  }
  return { notes, prompt, queuePanel, badge, next, state, dispose() {
    stop();
    observer.disconnect();
  } };
}
