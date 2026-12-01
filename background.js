const READER = chrome.runtime.getURL("reader.html");
const DEFAULT_TITLE = "Open RSS Bookmarks";
const DEFAULT_ICON = { 16: "icons/icon16.png", 32: "icons/icon32.png" };
const FEED_ICON = { 16: "icons/icon-feed16.png", 32: "icons/icon-feed32.png" };
const FOLLOWED_ICON = { 16: "icons/icon-followed16.png", 32: "icons/icon-followed32.png" };

// ---------- RSS Bookmarks tab ----------

// Open the RSS Bookmarks tab, or switch to it if it's already open.
async function openAllFeeds() {
  const [existing] = await chrome.tabs.query({ url: READER });
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    await chrome.windows.update(existing.windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url: READER });
  }
}

// ---------- feeds advertised by the page in each tab ----------
// Kept in session storage because the service worker can be stopped at any time.

const key = (tabId) => `tab:${tabId}`;
const withoutHash = (url) => url.split("#")[0];

async function getTabFeeds(tabId) {
  const data = await chrome.storage.session.get(key(tabId));
  return data[key(tabId)] ?? null; // { pageUrl, feeds: [{ url, title }] }
}

// URLs of the feeds you follow: the bookmarks directly inside the configured folder
// (the same rule the reader and its Follow button use).
async function followedUrls() {
  const { folderId } = await chrome.storage.sync.get("folderId");
  if (!folderId) return new Set();
  try {
    const children = await chrome.bookmarks.getChildren(folderId);
    return new Set(children.filter((b) => b.url).map((b) => b.url));
  } catch {
    return new Set(); // folder was deleted
  }
}

// Icon for a tab: purple if the page offers a feed you already follow, yellow if it offers
// a feed you don't follow yet, the normal icon otherwise.
async function updateIcon(tabId, feeds, followed) {
  followed ??= await followedUrls();
  const isFollowed = feeds.some((f) => followed.has(f.url));
  await chrome.action.setIcon({
    tabId,
    path: !feeds.length ? DEFAULT_ICON : isFollowed ? FOLLOWED_ICON : FEED_ICON,
  });
  await chrome.action.setTitle({
    tabId,
    title: !feeds.length ? DEFAULT_TITLE : isFollowed ? "RSS feed detected (bookmarked)" : "RSS feed detected",
  });
}

async function setTabFeeds(tabId, pageUrl, feeds) {
  if (feeds.length) {
    await chrome.storage.session.set({ [key(tabId)]: { pageUrl, feeds } });
  } else {
    await chrome.storage.session.remove(key(tabId));
  }
  await updateIcon(tabId, feeds);
}

// Recolor every tab that offers a feed, e.g. after following/unfollowing or changing the folder.
async function refreshAllIcons() {
  const all = await chrome.storage.session.get(null);
  const followed = await followedUrls();
  for (const [k, state] of Object.entries(all)) {
    if (!k.startsWith("tab:")) continue;
    await updateIcon(Number(k.slice(4)), state.feeds, followed).catch(() => {}); // tab may be gone
  }
}

for (const ev of ["onCreated", "onRemoved", "onChanged", "onMoved"]) {
  chrome.bookmarks[ev].addListener(refreshAllIcons);
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "sync" && changes.folderId) refreshAllIcons();
});

// detect.js reports the feeds of every page it runs on (an empty list restores the normal icon).
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === "page-feeds" && sender.tab?.id !== undefined && sender.frameId === 0) {
    setTabFeeds(sender.tab.id, msg.pageUrl, msg.feeds);
  }
});

// Clear a tab's feeds when it moves to another page. This covers pages where detect.js
// can't run (chrome:// pages, the Web Store) and so never reports an empty list.
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (!changeInfo.url) return;
  const state = await getTabFeeds(tabId);
  if (state && withoutHash(state.pageUrl) !== withoutHash(changeInfo.url)) {
    await setTabFeeds(tabId, changeInfo.url, []);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove(key(tabId)));

// ---------- toolbar button and shortcut ----------

// On a page that offers a feed: open that feed in a new tab next to the page (if it offers
// several, the one you follow, otherwise the first). Anywhere else: open RSS Bookmarks.
async function onActionClicked(tab) {
  // Already in the reader (e.g. the single-feed view): go to the main page rather than
  // opening the same feed again in another tab.
  if (tab.url?.startsWith(READER)) return openAllFeeds();

  const state = await getTabFeeds(tab.id);
  // Only trust the stored feeds if they belong to the page that's in the tab now.
  // (On pages like chrome:// the extension isn't told about navigation, so state can be stale.)
  const current = state && tab.url && withoutHash(state.pageUrl) === withoutHash(tab.url);
  if (current && state.feeds.length) {
    const followed = await followedUrls();
    const feed = state.feeds.find((f) => followed.has(f.url)) ?? state.feeds[0];
    await chrome.tabs.create({
      url: `${READER}?feed=${encodeURIComponent(feed.url)}`,
      index: tab.index + 1,
      openerTabId: tab.id,
    });
  } else {
    await openAllFeeds();
  }
}
chrome.action.onClicked.addListener(onActionClicked);

// Alt+N always opens RSS Bookmarks.
chrome.commands.onCommand.addListener((command) => {
  if (command === "open-all-feeds") openAllFeeds();
});
