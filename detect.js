// Runs on every page.
// - If the page is a raw RSS/Atom feed, show it in the reader instead.
// - Otherwise, report the feeds the page advertises with <link rel="alternate"> so the
//   toolbar button turns yellow on this tab.
(() => {
  const type = document.contentType;
  let isFeed = false;

  if (/xml/.test(type)) {
    // Chrome's built-in XML viewer replaces the document with an HTML tree view
    // and keeps the original XML in this hidden element.
    const source = document.getElementById("webkit-xml-viewer-source-xml");
    const root = (source ? source.firstElementChild : document.documentElement)?.localName;
    isFeed = root === "rss" || root === "feed" || root === "RDF";
  } else if (type === "text/plain") {
    // Some servers send feeds as plain text; sniff the start of the content.
    const head = (document.body?.textContent ?? "").trimStart().slice(0, 1000);
    isFeed = /^(<\?xml[^>]*>\s*)?<(rss|feed|rdf:RDF)[\s>]/.test(head);
  }

  if (isFeed) {
    // replace() so the Back button doesn't land on the raw feed and bounce back here.
    location.replace(chrome.runtime.getURL("reader.html") + "?feed=" + encodeURIComponent(location.href));
    return;
  }

  // Feeds advertised by the page, e.g.
  // <link rel="alternate" type="application/rss+xml" title="Blog" href="/feed.xml">
  const FEED_TYPES = ["application/rss+xml", "application/atom+xml", "application/rdf+xml"];
  const seen = new Set();
  const feeds = [];
  for (const link of document.querySelectorAll('link[rel~="alternate" i][type][href]')) {
    const linkType = link.type.trim().toLowerCase();
    const url = link.href; // already resolved against the page URL
    if (FEED_TYPES.includes(linkType) && /^https?:/.test(url) && !seen.has(url)) {
      seen.add(url);
      feeds.push({ url, title: link.title.trim() });
    }
  }
  // Always report, even an empty list, so the icon from the previous page is reset.
  chrome.runtime.sendMessage({ type: "page-feeds", pageUrl: location.href, feeds }).catch(() => {});
})();
