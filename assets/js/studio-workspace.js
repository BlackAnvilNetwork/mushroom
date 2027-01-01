// The same navigation and keyboard order serve the desktop inspector and
// mobile bottom bar. Switching tools never recreates the media elements.
const icons = {
  Setup: "M4 7h5m4 0h7M4 17h9m4 0h3M9 5h4v4H9zM13 15h4v4h-4z",
  Script: "M5 3h14v18H5zM9 8h6M9 12h6M9 16h3",
  Queue: "M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10",
  Edit: "M4 6h16M4 18h16M8 3v18M16 3v18",
};

export function workspace(el, { tools, settings, actions, advanced, editor }) {
  const nav = el("div", { class: "msh-studio-nav", role: "tablist", "aria-label": "Studio tools" });
  const body = el("div", { class: "msh-studio-pane" });
  const pages = new Map();
  let current;
  function select(name, focus = false) {
    current = name;
    for (const [key, { tab, page }] of pages) {
      const selected = name === key;
      page.hidden = !selected;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute("aria-selected", String(selected));
      if (selected && focus) tab.focus();
    }
    body.scrollTop = 0;
  }
  function add(name, children) {
    const id = "msh-tool-" + name;
    const icon = el("span", { "aria-hidden": "true", html:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + icons[name] + '"/></svg>' });
    const tab = el("button", {
      type: "button", role: "tab", id, "aria-controls": id + "-view", "aria-label": name,
      onClick: () => select(name),
      onKeydown: e => {
        const keys = [...pages.keys()].filter(k => !pages.get(k).tab.hidden);
        const index = keys.indexOf(name);
        const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: keys.length - 1 }[e.key];
        if (target == null) return;
        e.preventDefault();
        select(keys[(target + keys.length) % keys.length], true);
      },
    }, [icon, name, name === "Queue" ? tools.badge : null]);
    const page = el("section", { id: id + "-view", role: "tabpanel", "aria-labelledby": id }, children);
    pages.set(name, { tab, page });
    nav.append(tab);
    body.append(page);
  }
  add("Setup", [settings, actions, advanced,
    el("small", { class: "msh-privacy" }, "Your camera controls the presenter. Only the mushroom appears on video.")]);
  add("Script", [tools.prompt, tools.notes]);
  add("Edit", [editor]);
  add("Queue", [tools.queuePanel]);
  select("Setup");
  function update(name, dirty, canEdit, keepView = false) {
    const busy = ["recording", "saving"].includes(name);
    pages.get("Queue").tab.hidden = busy;
    pages.get("Edit").tab.hidden = name !== "done" || dirty;
    pages.get("Script").tab.hidden = name === "done" || name === "saving";
    pages.get("Setup").tab.hidden = name === "done" && !canEdit;
    if (name === "done" && !dirty && !keepView) select("Edit");
    else if (name === "loading" || pages.get(current).tab.hidden) select("Setup");
    return current;
  }
  return { nav, body, update };
}
