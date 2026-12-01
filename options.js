const $ = (sel) => document.querySelector(sel);

// Add every bookmark folder to the dropdown, indented by depth.
function addFolders(select, nodes, depth) {
  for (const node of nodes) {
    if (node.url) continue; // skip bookmarks, keep folders
    if (node.parentId) {    // skip the invisible root
      const opt = document.createElement("option");
      opt.value = node.id;
      opt.textContent = "  ".repeat(depth) + (node.title || "(untitled)");
      select.append(opt);
    }
    addFolders(select, node.children ?? [], node.parentId ? depth + 1 : depth);
  }
}

(async () => {
  const select = $("#folder");
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "— Choose a folder —";
  select.append(placeholder);
  addFolders(select, await chrome.bookmarks.getTree(), 0);

  const { folderId } = await chrome.storage.sync.get("folderId");
  if (folderId && select.querySelector(`option[value="${CSS.escape(folderId)}"]`)) {
    select.value = folderId;
  }
  renderFeedList();
})();

// ---------- bookmarks in the folder selected in the dropdown ----------

let renderId = 0; // only the latest call draws, so overlapping refreshes can't duplicate rows

async function renderFeedList() {
  const id = ++renderId;
  const folderId = $("#folder").value;
  const heading = $("#feeds-heading");
  const list = $("#feed-list");

  if (!folderId) {
    heading.textContent = "";
    list.replaceChildren();
    return;
  }

  let bookmarks = [];
  try {
    bookmarks = (await chrome.bookmarks.getChildren(folderId)).filter((b) => b.url);
  } catch {
    // folder was deleted while the page was open
  }
  const statuses = await chrome.storage.local.get(bookmarks.map((b) => "status:" + b.url));
  if (id !== renderId) return;

  // Check feeds that have never been checked (e.g. right after switching folders).
  // checkFeed marks them as checking straight away, so their rows say "Checking…".
  for (const b of bookmarks) {
    if (!statuses["status:" + b.url]) checkFeed(b.url);
  }

  list.replaceChildren();
  heading.textContent = `Bookmarks in this folder (${bookmarks.length})`;

  for (const b of bookmarks) {
    const li = document.createElement("li");

    // Name opens the feed in the reader's single-feed view.
    const name = document.createElement("a");
    name.href = "reader.html?feed=" + encodeURIComponent(b.url);
    name.target = "_blank";
    // Same rule as the reader: a name that's just the address is replaced by the feed's
    // own title, as recorded by the reader the last time it loaded the feed.
    const status = statuses["status:" + b.url];
    name.textContent = bookmarkName(b) || status?.title || b.url;
    name.title = b.url; // address on hover

    const info = document.createElement("div");
    info.className = "info";
    info.append(name, statusLine(status, checking.has(b.url)));
    li.append(info, unfollowButton(b));
    list.append(li);
  }

}

// Feeds being checked right now. fetchFeed records the result in storage, and the storage
// listener below redraws the list with it. The set stops overlapping redraws from
// starting the same check twice.
const checking = new Set();

async function checkFeed(url) {
  if (checking.has(url)) return;
  checking.add(url);
  try {
    await fetchFeed(url);
  } catch {
    // the error is recorded as the feed's status
  } finally {
    checking.delete(url);
  }
}

// Filled purple bookmark, like the reader's Unfollow button. Removes the bookmark;
// the bookmark listeners below then redraw the list.
function unfollowButton(b) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "unfollow";
  btn.title = "Unfollow";
  btn.setAttribute("aria-label", `Unfollow ${b.title || b.url}`);
  btn.innerHTML = `<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" stroke="currentColor"
    stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
  btn.addEventListener("click", () => chrome.bookmarks.remove(b.id).catch(() => {}));
  return btn;
}

// "Checked 5 min ago · 30 articles, latest 2 days ago", or the error from the last check.
function statusLine(status, isChecking) {
  const el = document.createElement("div");
  el.className = "status";
  if (!status) {
    el.textContent = isChecking ? "Checking…" : "Not checked yet";
  } else if (status.error) {
    el.classList.add("error");
    el.textContent = `Error: ${status.error} · checked ${ago(status.checkedAt)}`;
  } else {
    const latest = status.latest ? `, latest ${ago(status.latest)}` : "";
    const count = `${status.items} article${status.items === 1 ? "" : "s"}`;
    el.textContent = `Checked ${ago(status.checkedAt)} · ${count}${latest}`;
  }
  return el;
}

function ago(time) {
  const s = (Date.now() - time) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const days = Math.floor(s / 86400);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

// Refresh when the reader records a new check.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && Object.keys(changes).some((k) => k.startsWith("status:"))) renderFeedList();
});

// Save as soon as another folder is chosen, and show its bookmarks.
$("#folder").addEventListener("change", () => {
  renderFeedList();
  chrome.storage.sync.set({ folderId: $("#folder").value });
});
$("#options-form").addEventListener("submit", (e) => e.preventDefault());

// Keep the list current when bookmarks change.
for (const ev of ["onCreated", "onRemoved", "onChanged", "onMoved"]) {
  chrome.bookmarks[ev].addListener(renderFeedList);
}
