//APP_VERSION: HTML/CSS/JS를 고쳤을 때 직접 올린다.
//DATA_VERSION: data/bible 내용의 해시. `node tools/split-bible.js`가 자동으로 갱신한다.
//둘 중 하나만 바뀌어도 캐시 이름이 달라져 구버전이 통째로 버려진다.
const APP_VERSION = 30;
const DATA_VERSION = 'ac930815';
const IS_DEV_PATH = /(^|\/)dev(\/|$)/.test(self.location.pathname);
const CACHE_PREFIX = IS_DEV_PATH ? 'daily-bible-dev-' : 'daily-bible-';
const CACHE_NAME = `${CACHE_PREFIX}v${APP_VERSION}-${DATA_VERSION}`;
const BOOK_COUNT = 66;

//없으면 앱이 아예 못 도는 것들. 하나라도 실패하면 설치를 실패시킨다.
const CORE_ASSETS = [
    './',
    './index.html',
    './assets/css/normalize.css',
    './assets/css/style.css',
    './assets/css/theme.css',
    './assets/js/migration.js',
    './assets/js/indexedDB.js',
    './assets/js/TTS.js',
    './assets/js/script.js',
    './data/bible/meta.json',
    './data/memorize.json',
    './data/guide/mccheyne.json',
    './data/guide/sequential.json',
    './data/guide/chronological.json',
];

//없어도 앱은 돈다(그림/폰트/아이콘/성경 본문).
//실패해도 설치를 막지 않고, 못 받은 건 fetch 핸들러가 쓸 때 담는다.
//실제로 화면에서 쓰는 폰트/이미지만 미리 담아 초기 설치 용량을 줄인다(미포함 파일은 사용 시 fetch에서 캐시됨).
const OPTIONAL_ASSETS = [
    './assets/imgs/logo1.svg',
    './assets/font/Pretendard-Regular.woff',
    './assets/font/Pretendard-SemiBold.woff',
    './assets/font/Pretendard-Bold.woff',
    './assets/favicons/manifest.json',
    './assets/favicons/favicon.ico',
    './assets/favicons/favicon-16x16.png',
    './assets/favicons/favicon-32x32.png',
    './assets/favicons/favicon-96x96.png',
    './assets/favicons/android-icon-192x192.png',
    './assets/favicons/android-icon-512x512.png',
    './assets/favicons/android-icon-144x144.png',
    './assets/favicons/apple-icon-57x57.png',
    './assets/favicons/apple-icon-60x60.png',
    './assets/favicons/apple-icon-72x72.png',
    './assets/favicons/apple-icon-76x76.png',
    './assets/favicons/apple-icon-114x114.png',
    './assets/favicons/apple-icon-120x120.png',
    './assets/favicons/apple-icon-144x144.png',
    './assets/favicons/apple-icon-152x152.png',
    './assets/favicons/apple-icon-180x180.png',
    './assets/favicons/ms-icon-144x144.png',
];

//성경 본문은 권 단위로 쪼개져 있다. 개역한글만 미리 받아두고,
//개역개정(앱 전용)은 실제로 열어본 권만 fetch 핸들러가 캐시에 담는다.
for (let i = 1; i <= BOOK_COUNT; i++) {
    OPTIONAL_ASSETS.push(`./data/bible/han/${i}.json`);
}

//한 번에 너무 많이 요청하지 않도록 나눠서 담는다.
const PRECACHE_CHUNK = 8;

async function cacheOptional(cache) {
    let failed = 0;

    for (let i = 0; i < OPTIONAL_ASSETS.length; i += PRECACHE_CHUNK) {
        const chunk = OPTIONAL_ASSETS.slice(i, i + PRECACHE_CHUNK);

        await Promise.all(chunk.map(url =>
            cache.add(url).catch(() => { failed++; })   //실패해도 넘어간다
        ));
    }

    if (failed) console.warn(`[SW] 미리 담지 못한 파일 ${failed}개. 나중에 사용할 때 다시 받는다.`);
}

// 설치할 때 핵심 파일만 빠르게 캐시하고 즉시 skipWaiting()으로 전환한다.
self.addEventListener('install', e => {
    e.waitUntil(
        caches.open(CACHE_NAME).then(async cache => {
            await cache.addAll(CORE_ASSETS);   //하나라도 실패하면 설치 실패
            await self.skipWaiting();
        })
    );
});

// 요청 올 때 캐시 먼저, 없으면 네트워크(받은 건 캐시에 담아둔다)
self.addEventListener('fetch', e => {
    if (e.request.method !== 'GET') return;

    e.respondWith(
        caches.match(e.request).then(cached => {
            if (cached) return cached;

            return fetch(e.request).then(res => {
                //미리 받아두지 않은 파일(개역개정 본문 등)도 한 번 받으면 오프라인에서 쓸 수 있게 한다
                if (res && res.ok && res.type === 'basic') {
                    const resClone = res.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(e.request, resClone));
                }

                return res;
            });
        })
    );
});

// 새 버전 활성화 시 구버전 캐시 삭제 후, 백그라운드에서 선택 리소스(성경 본문/폰트/아이콘)를 채운다.
// 여기서 지우는 건 CacheStorage(받아둔 파일)뿐이다. IndexedDB의 읽기 기록/메모는 건드리지 않는다.
self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME && (IS_DEV_PATH || !k.startsWith('daily-bible-dev-')))
                    .map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())   //이미 열려 있는 화면도 새 워커가 넘겨받는다
            .then(() => caches.open(CACHE_NAME).then(cache => cacheOptional(cache)))
    );
});