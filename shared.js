// Helpers used by both the reader and the Settings page.

// The bookmark's name, unless it's just the feed's address (Chrome names bookmarks of
// raw feed pages that way, e.g. "gilesthomas.com/feed/rss.xml"). Returning "" makes
// the reader use the feed's own title instead.
function bookmarkName(b) {
  const title = b.title.trim();
  const bare = b.url.replace(/^https?:\/\/(www\.)?/, "");
  const looksLikeUrl = !title || (/^\S+\.\S+$/.test(title) && (b.url.includes(title) || title.includes(bare)));
  return looksLikeUrl ? "" : title;
}

// The icon Chrome has stored for a page (the one the bookmarks bar shows), as an image
// URL. Chrome returns a grey globe when it has none. Needs the "favicon" permission.
function faviconUrl(pageUrl, size = 16) {
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", pageUrl);
  url.searchParams.set("size", String(size));
  return url.href;
}

// ---------- fetching and parsing feeds (with status recording) ----------

const text = (node, sel) => node.querySelector(sel)?.textContent.trim() ?? "";

function safeLink(href, base) {
  try {
    const u = new URL(href, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

// The feed's own website, e.g. <link>https://news.ycombinator.com/</link> in an RSS
// <channel>, or <link rel="alternate" href="..."> in an Atom <feed>. Only direct children
// are checked, so item links and RSS feeds' <atom:link rel="self"> are ignored.
function siteLink(container, feedUrl) {
  for (const el of container?.children ?? []) {
    if (el.localName !== "link") continue;
    if (container.localName === "feed") {
      const rel = el.getAttribute("rel");
      if (!rel || rel === "alternate") return safeLink(el.getAttribute("href") ?? "", feedUrl);
    } else if (!el.prefix && el.textContent.trim()) {
      return safeLink(el.textContent.trim(), feedUrl);
    }
  }
  return null;
}

// URL of the item's discussion page: RSS 2.0 <comments>, or an Atom
// <link rel="replies"> (RFC 4685) that points to a web page rather than a feed.
// Only un-namespaced <comments> counts: <slash:comments> holds a count, not a URL.
// Returns null when it's the article itself (e.g. "Ask HN" posts on Hacker News).
function commentsLink(item, link, feedUrl) {
  let href = "";
  if (item.localName === "entry") {
    const el = [...item.children].find((c) => c.localName === "link" && c.getAttribute("rel") === "replies"
      && (c.getAttribute("type") ?? "text/html") === "text/html");
    href = el?.getAttribute("href") ?? "";
  } else {
    const el = [...item.children].find((c) => c.localName === "comments" && !c.prefix);
    href = el?.textContent.trim() ?? "";
  }
  const url = href && safeLink(href, feedUrl);
  return url && url !== link ? url : null;
}

function parseFeed(xmlText, feedUrl) {
  const xml = new DOMParser().parseFromString(xmlText, "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Not valid XML");

  // RSS 2.0 / RSS 1.0 (RDF)
  if (xml.querySelector("rss, RDF, channel")) {
    return {
      title: text(xml, "channel > title") || feedUrl,
      site: siteLink(xml.querySelector("channel"), feedUrl),
      items: [...xml.querySelectorAll("item")].map((it) => {
        const link = safeLink(text(it, "link"), feedUrl);
        return {
          title: text(it, "title") || "(untitled)",
          link,
          comments: commentsLink(it, link, feedUrl),
          date: new Date(text(it, "pubDate") || it.getElementsByTagName("dc:date")[0]?.textContent || NaN),
        };
      }),
    };
  }

  // Atom
  if (xml.querySelector("feed")) {
    return {
      title: text(xml, "feed > title") || feedUrl,
      site: siteLink(xml.querySelector("feed"), feedUrl),
      items: [...xml.querySelectorAll("entry")].map((e) => {
        const linkEl = e.querySelector('link[rel="alternate"]') || e.querySelector("link:not([rel])") || e.querySelector("link");
        const link = safeLink(linkEl?.getAttribute("href") ?? "", feedUrl);
        return {
          title: text(e, "title") || "(untitled)",
          link,
          comments: commentsLink(e, link, feedUrl),
          date: new Date(text(e, "updated") || text(e, "published") || NaN),
        };
      }),
    };
  }

  throw new Error("Unrecognized feed format");
}

async function fetchFeed(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const feed = parseFeed(await res.text(), url);
    recordStatus(url, { title: feed.title, items: feed.items.length, latest: latestDate(feed.items) });
    return feed;
  } catch (err) {
    recordStatus(url, { error: err.message });
    throw err;
  }
}

function latestDate(items) {
  const times = items.map((it) => it.date.getTime()).filter((t) => !isNaN(t));
  return times.length ? Math.max(...times) : null;
}

// Remember when each feed was last checked and how it went; the Settings page shows it.
// Kept in local storage (per computer) under "status:<feed url>". The feed's title from the
// last successful check is kept even if a later check fails.
async function recordStatus(url, status) {
  try {
    const k = "status:" + url;
    const { [k]: previous } = await chrome.storage.local.get(k);
    const title = status.title ?? previous?.title;
    await chrome.storage.local.set({ [k]: { checkedAt: Date.now(), ...status, ...(title ? { title } : {}) } });
  } catch {
    // storage unavailable: the status just isn't shown
  }
}
