const $ = (sel) => document.querySelector(sel);

// ---------- rendering ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "1 Dec 2026", or "1 Dec" within the last 4 months
// (built by hand: Intl's en-GB gives "Sept" for September).
function formatDate(d) {
  if (isNaN(d)) return "";
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 4);
  const dayMonth = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d >= cutoff ? dayMonth : `${dayMonth} ${d.getFullYear()}`;
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"];

// Heading for an item's month group, e.g. "December 2026".
function monthLabel(d) {
  return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

// Items arrive sorted newest first, so each month is one consecutive run.
function renderItems(items) {
  const container = $("#items");
  container.replaceChildren();
  let list = null;
  let currentMonth = null;
  for (const it of items) {
    const month = monthLabel(it.date);
    if (month !== currentMonth) {
      currentMonth = month;
      const heading = document.createElement("h2");
      heading.className = "month";
      heading.textContent = month;
      list = document.createElement("ul");
      container.append(heading, list);
    }

    const li = document.createElement("li");

    const a = document.createElement(it.link ? "a" : "span");
    a.className = "article";
    a.textContent = it.title;
    if (it.link) {
      a.href = it.link;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }

    const meta = document.createElement("div");
    meta.className = "meta";
    // In RSS Bookmarks, the feed name links to that feed's single-feed view.
    // In the single-feed view it would just repeat the page title, so only the date is shown.
    const date = formatDate(it.date);
    if (singleFeed) {
      meta.textContent = date;
    } else {
      const feedLink = document.createElement("a");
      feedLink.className = "feed";
      feedLink.textContent = it.feedName;
      feedLink.href = "reader.html?feed=" + encodeURIComponent(it.feedUrl);
      meta.append(feedLink);
      if (date) meta.append(" · " + date);
    }

    li.append(a, meta);
    list.append(li);
  }
  markVisited();
}

// ---------- dim links that are in the browsing history ----------

// chrome.history is missing until the extension is reloaded with the "history" permission.
async function markVisited() {
  if (!chrome.history) return;
  const links = [...document.querySelectorAll("#items a.article")];
  await Promise.all(links.map(async (a) => {
    const visits = await chrome.history.getVisits({ url: a.href });
    a.classList.toggle("visited", visits.length > 0);
  }));
}

// Dim a link as soon as it's visited (from here or anywhere else).
chrome.history?.onVisited.addListener(({ url }) => {
  for (const a of document.querySelectorAll("#items a.article")) {
    if (a.href === url) a.classList.add("visited");
  }
});

// ---------- loading all feeds from the configured bookmarks folder ----------

let loadId = 0; // ignore results from an older load if a newer one started

// Fetch the given feeds ([{ url, name }]) and show their items in one list, newest first.
async function showFeeds(feeds) {
  const id = ++loadId;
  const status = $("#status");
  status.textContent = "Loading…";
  const results = await Promise.allSettled(feeds.map((f) => fetchFeed(f.url)));
  if (id !== loadId) return [];

  // Show only articles with a date in the last 6 months (undated ones are hidden).
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 6);
  const recent = (it) => !isNaN(it.date) && it.date >= cutoff;

  const items = [];
  const failed = [];
  results.forEach((r, i) => {
    const f = feeds[i];
    if (r.status === "fulfilled") {
      const feedName = f.name || r.value.title;
      r.value.items.filter(recent).forEach((it) => items.push({ ...it, feedName, feedUrl: f.url }));
    } else {
      failed.push(`${f.name || f.url} (${r.reason.message})`);
    }
  });

  items.sort((a, b) => (isNaN(b.date) ? 0 : b.date) - (isNaN(a.date) ? 0 : a.date));
  renderItems(items);
  status.textContent = failed.length
    ? `Could not load: ${failed.join(", ")}`
    : items.length ? "" : "No articles from the last 6 months.";
  return results;
}


async function loadAll() {
  ++loadId;
  const status = $("#status");
  $("#items").replaceChildren();

  const { folderId } = await chrome.storage.sync.get("folderId");
  if (!folderId) {
    status.textContent = "No bookmarks folder chosen. Click the gear icon to pick one.";
    return;
  }

  let children;
  try {
    children = await chrome.bookmarks.getChildren(folderId);
  } catch {
    status.textContent = "The chosen bookmarks folder no longer exists. Click the gear icon to pick another.";
    return;
  }

  const bookmarks = children.filter((b) => b.url);
  if (!bookmarks.length) {
    status.textContent = "The chosen folder has no bookmarks. Bookmark some feed URLs into it.";
    return;
  }

  await showFeeds(bookmarks.map((b) => ({ url: b.url, name: bookmarkName(b) })));
}

// reader.html?feed=<url> shows one feed (opened from a raw feed page);
// otherwise show every feed in the configured bookmarks folder.
const singleFeed = new URLSearchParams(location.search).get("feed");

// ---------- follow / unfollow (single feed view) ----------

let feedTitle = "";

// Bookmarks for this feed inside the configured folder, or null if no usable folder.
async function followState() {
  const { folderId } = await chrome.storage.sync.get("folderId");
  if (!folderId) return null;
  try {
    const children = await chrome.bookmarks.getChildren(folderId);
    return { folderId, matches: children.filter((b) => b.url === singleFeed) };
  } catch {
    return null; // folder was deleted
  }
}

async function updateFollowButton() {
  const btn = $("#follow");
  const state = await followState();
  if (!state) {
    btn.hidden = true; // nowhere to add it until a folder is chosen in Settings
    return;
  }
  const following = state.matches.length > 0;
  btn.hidden = false;
  btn.classList.toggle("following", following);
  btn.title = following ? "Unfollow" : "Follow";
  btn.setAttribute("aria-label", btn.title);
}

async function toggleFollow() {
  const state = await followState();
  if (!state) return;
  if (state.matches.length) {
    await Promise.all(state.matches.map((b) => chrome.bookmarks.remove(b.id)));
  } else {
    await chrome.bookmarks.create({ parentId: state.folderId, title: feedTitle || singleFeed, url: singleFeed });
  }
  // The bookmark listeners below refresh the button.
}

if (singleFeed) {
  $("#settings").remove();
  showFeeds([{ url: singleFeed, name: "" }]).then(([r]) => {
    if (r?.status === "fulfilled") {
      feedTitle = r.value.title;
      document.title = feedTitle;
      // The title links to the feed's website when the feed names one.
      const site = r.value.site;
      if (site) {
        const a = document.createElement("a");
        a.href = site;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.title = site;
        a.textContent = feedTitle;
        $("#feed-title").replaceChildren(a);
      } else {
        $("#feed-title").textContent = feedTitle;
      }
    }
  });

  $("#follow").addEventListener("click", toggleFollow);
  // Raw XML: a plain link to the feed would be redirected back here by detect.js,
  // so open Chrome's view-source page for it instead.
  $("#source").addEventListener("click", () => chrome.tabs.create({ url: "view-source:" + singleFeed }));
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.folderId) updateFollowButton();
  });
  for (const ev of ["onCreated", "onRemoved", "onChanged", "onMoved"]) {
    chrome.bookmarks[ev].addListener(updateFollowButton);
  }
  updateFollowButton();

  // Tell the background script which feed this tab shows, so the toolbar icon turns
  // yellow (not followed) or purple (followed), as on web pages that offer a feed.
  chrome.runtime.sendMessage({
    type: "page-feeds",
    pageUrl: location.href,
    feeds: [{ url: singleFeed, title: "" }],
  }).catch(() => {});
} else {
  // Not a single feed: clear any feed remembered for this tab (normal toolbar icon).
  chrome.runtime.sendMessage({ type: "page-feeds", pageUrl: location.href, feeds: [] }).catch(() => {});
  $("#follow").remove();
  $("#source").remove();
  $("#all-feeds").remove();
  $("#feed-title").textContent = "RSS Bookmarks";
  // Reload when the setting or the bookmarks change.
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.folderId) loadAll();
  });
  for (const ev of ["onCreated", "onRemoved", "onChanged", "onMoved"]) {
    chrome.bookmarks[ev].addListener(loadAll);
  }
  loadAll();
}
