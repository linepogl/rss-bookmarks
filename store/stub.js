// Fake extension environment for rendering store images.
// make-images.sh injects this before theme.js in copies of reader.html and options.html,
// so the real pages run against made-up feeds instead of the chrome.* APIs.
(() => {
  const HOUR = 3600e3;
  const now = Date.now();

  // Fictional feeds. Each item: [title, hours ago].
  const FEEDS = [
    { url: "https://lowtide.example/feed.xml", site: "https://lowtide.example/", title: "Low Tide Notes", items: [
      ["What the rock pools taught me about patience", 5],
      ["A field guide to the October storms", 70],
      ["Notes from a week without a phone", 310],
      ["The quiet joy of mending things", 560],
      ["Why I still write letters by hand", 830],
    ] },
    { url: "https://compiler.example/atom.xml", site: "https://compiler.example/", title: "The Compiler Diaries", items: [
      ["Writing a tiny parser in an afternoon", 9],
      ["Tail calls, explained with a deck of cards", 120],
      ["What I got wrong about garbage collection", 400],
      ["Error messages are user interfaces", 690],
    ] },
    { url: "https://pixelpine.example/rss", site: "https://pixelpine.example/", title: "Pixel & Pine", items: [
      ["Designing for the second read", 30],
      ["A colour palette from a forest walk", 200],
      ["Grids are a promise, not a cage", 470],
    ] },
    { url: "https://weeklykernel.example/feed", site: "https://weeklykernel.example/", title: "Weekly Kernel", items: [
      ["Issue 212: smaller binaries, faster builds", 48],
      ["Issue 211: the year of the terminal", 216],
      ["Issue 210: on reading other people's code", 384],
      ["Issue 209: caching is a liar", 552],
    ] },
    { url: "https://slowcooking.example/feed.xml", site: "https://slowcooking.example/", title: "Slow Cooking Club", items: [
      ["Bread that takes three days (and is worth it)", 96],
      ["The only lentil soup you need this winter", 260],
      ["Preserving lemons, step by step", 640],
    ] },
    { url: "https://stargazer.example/rss.xml", site: "https://stargazer.example/", title: "Backyard Stargazer", items: [
      ["Catching the Geminids from a city balcony", 150],
      ["Choosing your first pair of binoculars", 520],
    ] },
  ];

  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  function xml(f) {
    const items = f.items.map(([t, h]) => `<item><title>${esc(t)}</title>
      <link>${f.site}${slug(t)}</link><pubDate>${new Date(now - h * HOUR).toUTCString()}</pubDate></item>`);
    return `<?xml version="1.0"?><rss version="2.0"><channel><title>${esc(f.title)}</title>
      <link>${f.site}</link>${items.join("")}</channel></rss>`;
  }

  // A few articles show as already read.
  const VISITED = new Set(["Tail calls, explained with a deck of cards", "A colour palette from a forest walk",
    "Issue 211: the year of the terminal", "Notes from a week without a phone"]
    .map((t) => FEEDS.find((f) => f.items.some(([x]) => x === t)).site + slug(t)));

  const realFetch = window.fetch.bind(window);
  window.fetch = (url, ...rest) => {
    const f = FEEDS.find((x) => x.url === String(url));
    return f ? Promise.resolve(new Response(xml(f), { status: 200 })) : realFetch(url, ...rest);
  };

  const bookmarks = FEEDS.map((f, i) => ({ id: "b" + i, parentId: "feeds", title: f.title, url: f.url }));
  const tree = [{ id: "0", children: [
    { id: "1", parentId: "0", title: "Bookmarks bar", children: [
      { id: "work", parentId: "1", title: "Work", children: [] },
      { id: "feeds", parentId: "1", title: "Feeds", children: bookmarks },
    ] },
    { id: "2", parentId: "0", title: "Other bookmarks", children: [] },
  ] }];

  const statuses = Object.fromEntries(FEEDS.map((f, i) => ["status:" + f.url, {
    checkedAt: now - (i + 2) * 60e3, title: f.title, items: f.items.length,
    latest: now - Math.min(...f.items.map(([, h]) => h)) * HOUR,
  }]));

  const event = { addListener() {} };
  const stub = {
    storage: {
      sync: { get: async () => ({ folderId: "feeds" }), set: async () => {} },
      local: { get: async () => statuses, set: async () => {} },
      onChanged: event,
    },
    bookmarks: {
      getChildren: async () => bookmarks,
      getTree: async () => tree,
      onCreated: event, onRemoved: event, onChanged: event, onMoved: event,
    },
    history: { getVisits: async ({ url }) => (VISITED.has(url) ? [{}] : []), onVisited: event },
    runtime: { sendMessage: async () => {} },
    tabs: { create() {} },
  };
  Object.defineProperty(window, "chrome", { value: stub, configurable: true, writable: true });

  // Theme from the URL hash (#dark / #light), set before theme.js reads it.
  const theme = location.hash.slice(1);
  try {
    if (theme === "dark" || theme === "light") localStorage.setItem("theme", theme);
    else localStorage.removeItem("theme");
  } catch {}
})();
