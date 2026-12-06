//APP_VERSION: HTML/CSS/JS·가이드·암송 데이터를 고쳤을 때 올린다(~250KB 앱 캐시만 교체).
//DATA_VERSION: 성경 본문(66권)·폰트·아이콘이 바뀔 때만 갱신한다(~8MB 데이터 캐시는 앱 업데이트 시 그대로 유지).
const APP_VERSION = 45;
const DATA_VERSION = 'ac930815-f2';
const IS_DEV_PATH = /(^|\/)dev(\/|$)/.test(self.location.pathname);
const CACHE_PREFIX = IS_DEV_PATH ? 'daily-bible-dev-' : 'daily-bible-';
const APP_CACHE = `${CACHE_PREFIX}app-v${APP_VERSION}`;
const DATA_CACHE = `${CACHE_PREFIX}data-${DATA_VERSION}`;
const BOOK_COUNT = 66;

//앱 실행에 필수인 핵심 파일(~250KB). 설치 시 빠르게 담아 즉시 skipWaiting() 전환한다.
const CORE_ASSETS = [
    './',
    './index.html',
    './assets/css/normalize.css',
    './assets/css/style.css',
    './assets/css/theme.css',
    './assets/js/migration.js',
    './assets/js/indexedDB.js',
    './assets/js/TTS.js',
    './assets/js/app-core.js',
    './assets/js/calendar.js',
    './assets/js/bible-browse.js',
    './assets/js/reader.js',
    './assets/js/settings.js',
    './assets/js/memorize.js',
    './data/bible/meta.json',
    './data/memorize.json',
    './data/guide/mccheyne.json',
    './data/guide/sequential.json',
    './data/guide/chronological.json',
];

//성경 본문·WOFF2 폰트·아이콘 등 용량이 크고 자주 변하지 않는 리소스(DATA_CACHE에 영구 보관).
//APP_VERSION만 올릴 때는 이미 DATA_CACHE에 있는 항목을 다시 다운로드하지 않는다.
const DATA_ASSETS = [
    './assets/imgs/logo1.svg',
    './assets/font/Pretendard-Regular.woff2',
    './assets/font/Pretendard-SemiBold.woff2',
    './assets/font/Pretendard-Bold.woff2',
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

//개역한글 66권은 오프라인 즉시 열람/검색용으로 DATA_CACHE에 채워두고,
//개역개정(앱 전용)은 실제로 열어본 권만 fetch 핸들러가 DATA_CACHE에 담는다.
for (let i = 1; i <= BOOK_COUNT; i++) {
    DATA_ASSETS.push(`./data/bible/han/${i}.json`);
}

const PRECACHE_CHUNK = 8;

async function ensureDataAssetsCached(cache) {
    let failed = 0;

    for (let i = 0; i < DATA_ASSETS.length; i += PRECACHE_CHUNK) {
        const chunk = DATA_ASSETS.slice(i, i + PRECACHE_CHUNK);

        await Promise.all(chunk.map(async url => {
            const existing = await cache.match(url);
            if (existing) return;   //이미 DATA_CACHE에 있으면 네트워크 재요청 생략
            try {
                await cache.add(url);
            } catch {
                failed++;
            }
        }));
    }

    if (failed) console.warn(`[SW] 미리 담지 못한 파일 ${failed}개. 나중에 사용할 때 다시 받는다.`);
}

function isDataRequestUrl(url) {
    return /\/data\/bible\/(han|gae)\//.test(url)
        || /\/assets\/(font|favicons|imgs)\//.test(url);
}

// 설치할 때 핵심 앱 파일(~250KB)만 빠르게 캐시하고 즉시 skipWaiting()으로 전환한다.
self.addEventListener('install', e => {
    e.waitUntil(
        caches.open(APP_CACHE).then(async cache => {
            await cache.addAll(CORE_ASSETS);
            await self.skipWaiting();
        })
    );
});

// 요청 올 때 캐시 먼저, 없으면 네트워크(성경/폰트/아이콘은 DATA_CACHE, 나머지는 APP_CACHE에 저장).
// 오프라인에서 쿼리 파라미터(?...)가 붙은 진입 URL도 index.html 캐시로 안전하게 폴백한다.
self.addEventListener('fetch', e => {
    if (e.request.method !== 'GET') return;

    e.respondWith(
        caches.match(e.request).then(cached => {
            if (cached) return cached;

            return fetch(e.request).then(res => {
                if (res && res.ok && res.type === 'basic') {
                    const targetCache = isDataRequestUrl(e.request.url) ? DATA_CACHE : APP_CACHE;
                    const resClone = res.clone();
                    caches.open(targetCache).then(cache => cache.put(e.request, resClone));
                }
                return res;
            }).catch(() => {
                if (e.request.mode === 'navigate') {
                    return caches.match('./index.html');
                }
                throw new Error('Offline and not cached');
            });
        })
    );
});

// 새 버전 활성화 시 구버전 캐시만 정리(DATA_CACHE는 DATA_VERSION이 같으면 유지!)
// 여기서 지우는 건 CacheStorage(받아둔 파일)뿐이다. IndexedDB의 읽기 기록/메모는 건드리지 않는다.
self.addEventListener('activate', e => {
    const keep = new Set([APP_CACHE, DATA_CACHE]);
    e.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(k => k.startsWith(CACHE_PREFIX) && !keep.has(k) && (IS_DEV_PATH || !k.startsWith('daily-bible-dev-')))
                    .map(k => caches.delete(k))
            ))
            .then(() => self.clients.claim())
            .then(() => caches.open(DATA_CACHE).then(cache => ensureDataAssetsCached(cache)))
    );
});