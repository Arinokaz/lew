const APP_CACHE = "lew-app-v1.40.0";
const DATA_CACHE = "lew-data-v1.3.1";
const AUDIO_CACHE = "lew-audio-v1.3.1";

const APP_SHELL = [
  "./",
  "./index.html",
  "./404.html",
  "./route.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/maskable-icon-512.png",
  "./icons/apple-touch-icon-180.png",
  "./styles/reset.css",
  "./styles/tokens.css",
  "./styles/base.css",
  "./styles/components.css",
  "./styles/companion.css",
  "./styles/visual-styles.css",
  "./src/vendor/dexie.min.mjs",
  "./src/app.js",
  "./src/router.js",
  "./src/quiz-selector.js",
  "./src/quiz-session.js",
  "./src/quiz-state.js",
  "./src/utils/html.js",
  "./src/utils/text.js",
  "./src/utils/audio-url.js",
  "./src/services/db.js",
  "./src/services/srs.js",
  "./src/services/import.js",
  "./src/services/learning-card.js",
  "./data/learning-cards.js",
  "./data/phrases.js",
  "./src/services/phrases.js",
  "./src/services/storage.js",
  "./src/services/storage-status.js",
  "./src/services/settings.js",
  "./src/services/i18n.js",
  "./src/services/date.js",
  "./src/services/random.js",
  "./src/services/stats.js",
  "./src/services/streak.js",
  "./src/services/audio.js",
  "./src/services/audio-cache.js",
  "./src/services/achievements.js",
  "./src/services/backup.js",
  "./src/services/quiz-factory.js",
  "./src/services/quiz-attempt.js",
  "./src/components/icon.js",
  "./src/components/companion.js",
  "./src/components/companion-actions.js",
  "./src/components/companion-album.js",
  "./src/components/companion-arcade.js",
  "./src/components/companion-repertoire.js",
  "./src/services/companion-memory.js",
  "./src/components/companion-layout.js",
  "./src/components/companion-gestures.js",
  "./src/components/dialog.js",
  "./src/components/app-shell.js",
  "./src/components/backup-action.js",
  "./src/components/session-result.js",
  "./src/components/study-progress.js",
  "./src/components/answer-review.js",
  "./src/components/phrase.js",
  "./src/components/toast.js",
  "./src/components/word-card.js",
  "./src/components/audio-player.js",
  "./src/components/quiz-choice.js",
  "./src/components/quiz-letters.js",
  "./src/components/quiz-input.js",
  "./src/components/base-quiz-element.js",
  "./src/components/quiz-preview.js",
  "./src/components/quiz-cloze.js",
  "./src/components/progress-bar.js",
  "./src/components/streak-badge.js",
  "./src/components/stat-tile.js",
  "./src/components/toggle.js",
  "./src/components/slider.js",
  "./src/components/level-meter.js",
  "./src/pages/dashboard.js",
  "./src/pages/onboarding.js",
  "./src/pages/learn.js",
  "./src/pages/repeat.js",
  "./src/pages/quiz.js",
  "./src/pages/dictionary.js",
  "./src/pages/stats.js",
  "./src/pages/settings.js",
];

const DATA_URLS = ["./data/words.json"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const [appCache, dataCache] = await Promise.all([
        caches.open(APP_CACHE),
        caches.open(DATA_CACHE),
      ]);
      await Promise.all([
        appCache.addAll(APP_SHELL.map(url => new Request(url, { cache: "reload" }))),
        Promise.all(DATA_URLS.map(async url => {
          if (!(await dataCache.match(url))) await dataCache.add(url);
        })),
      ]);
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("lew-app-") && k !== APP_CACHE)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  if (isOxfordAudio(url)) {
    event.respondWith(audioStrategy(req));
    return;
  }

  if (url.origin === self.location.origin && url.pathname.endsWith("/words.json")) {
    event.respondWith(cacheFirst(req, DATA_CACHE));
    return;
  }

  if (req.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(navigationStrategy(req));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(cacheFirst(req, APP_CACHE));
    return;
  }
});

function isOxfordAudio(url) {
  return (
    url.origin === "https://www.oxfordlearnersdictionaries.com" &&
    url.pathname.startsWith("/media/english/") &&
    (url.pathname.endsWith(".mp3") || url.pathname.endsWith(".ogg"))
  );
}

async function audioStrategy(req) {
  const cache = await caches.open(AUDIO_CACHE);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(new Request(req.url, { mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer" }));
    if (res && (res.ok || res.type === "opaque")) {
      try { await cache.put(req, res.clone()); } catch (e) {}
    }
    return res;
  } catch (e) {
    return new Response("Audio unavailable offline", { status: 503 });
  }
}

async function navigationStrategy(req) {
  const cache = await caches.open(APP_CACHE);
  try {
    const res = await fetch(req);
    if (res.status === 404 || res.status === 0 || res.status >= 500) {
      const cached = await cache.match("./index.html");
      if (cached) return cached;
    }
    return res;
  } catch (e) {
    const cached = await cache.match("./index.html");
    if (cached) return cached;
    return new Response("Offline", { status: 503 });
  }
}

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res.ok) {
      try { await cache.put(req, res.clone()); } catch {}
    }
    return res;
  } catch (e) {
    return cached || new Response("Offline", { status: 503 });
  }
}
