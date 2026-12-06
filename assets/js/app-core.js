// /dev/ 하위 경로 프리뷰로 열었을 때는 main과 DB/설정(localStorage)이 섞이지 않도록 자동 분리한다
const IS_DEV_PREVIEW_PATH = /(^|\/)dev(\/|$)/.test(window.location.pathname);
const DB_NAME = IS_DEV_PREVIEW_PATH ? 'MyDatabase_dev' : 'MyDatabase';
const STORAGE_PREFIX = IS_DEV_PREVIEW_PATH ? 'dev:' : '';
const getStored = (key) => window.localStorage.getItem(STORAGE_PREFIX + key);
const setStored = (key, val) => window.localStorage.setItem(STORAGE_PREFIX + key, val);

let dailyData;
let dailyData2;
let bibleMap = {};
let bible2Map = {};

//읽기표를 '월_일'로 바로 찾기 위한 색인(매 클릭마다 365건을 훑지 않도록)
let dailyDataMap = new Map();
//날짜별 가이드를 범위까지 미리 펼쳐둔 색인('월_일' -> ['1b1', ...]). 달력 렌더마다 재계산하지 않는다.
let guideChkedMap = new Map();
//성경 장('1b1') -> 해당 장이 포함된 맥체인 날짜('1_1' 등) 역색인. 일반 성경에서도 맥체인 동행 기록을 연결해 보여준다.
let chapterToMccheyneDays = new Map();

//현재 표시 중인 달의 IndexedDB 읽기/메모 기록 캐시(날짜 클릭마다 DB를 다시 읽지 않도록)
let monthHistoryKey = '';
let monthHistoryCache = new Map();
let monthHistoryPromise = null;

//전체 동행 기록 캐시(일반 성경에서 연결된 맥체인 동행 메모를 조회할 때 사용)
let allJournalCache = null;
let allJournalPromise = null;

//현재 활성 탭('calendar' | 'bible') 및 성경 리더 상태
let activeTab = 'calendar';
let readerState = {
    mode: 'mccheyne',   //'mccheyne' | 'bible'
    bookId: 1,
    chapter: 1,
    verseFrom: null,
    verseTo: null,
};

//성경 본문 열기 비동기 경합 방지용 요청 ID
let currentBibleRequestId = 0;

//동행(일별 메모) 버튼 단일 인스턴스 재사용
let memoBtnEl = null;

//눈 효과 제어기(탭 숨김 시 pause/resume용)
let snowController = null;

//토스트 타이머
let toastTimer = null;

//연/월 선택 팝업의 선택 상태.
//목록을 잘라내도 선택이 사라지지 않도록 DOM(li.active)이 아니라 여기서 들고 있는다.
let selectedYear = null;
let selectedMonth = null;

const YEAR_INIT_RANGE = 50;    //팝업을 열 때 현재 연도 기준 앞뒤로 만드는 범위
const YEAR_PAGE = 30;          //끝에 가까워질 때마다 더 만드는 연도 수
const YEAR_KEEP_MAX = 150;     //목록에 유지하는 최대 개수(넘으면 반대쪽 끝을 잘라낸다)
const YEAR_PREFETCH = 8;       //끝에서 이만큼(칸 수) 남았을 때 미리 채운다

//이미 받아둔 권. `${version}_${bookId}` -> 로딩 Promise
const loadedBooks = new Map();

const bibleMeta = [];

let indexeddb;
let versedb;
let orgTxt = '';

//현재 달력이 그리고 있는 달(예: '2026_9'). 렌더 시점에 갱신되고,
//비동기로 돌아온 DB 결과는 이 값과 같을 때만 DOM에 반영한다.
let currentCalendarKey = '';

const isApp = typeof window !== 'undefined' && !!window.Capacitor;

const DOM = {};

const THEME_COLORS = {
    light: '#FAF6EE',
    sepia: '#EFE5CE',
    forest: '#13211A',
    dark: '#171513',
};

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function showToast(msg) {
    const el = DOM.toast || document.getElementById('toast');
    if (!el) return;

    el.textContent = msg;
    el.classList.add('show');

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        el.classList.remove('show');
    }, 2200);
}

const bookName = [
    '창세기', '출애굽기', '레위기',
    '민수기', '신명기', '여호수아',
    '사사기', '룻기', '사무엘상', '사무엘하',
    '열왕기상', '열왕기하', '역대상', '역대하', '에스라',
    '느헤미야', '에스더', '욥기',
    '시편', '잠언', '전도서',
    '아가', '이사야', '예레미야',
    '애가', '에스겔', '다니엘',
    '호세아', '요엘', '아모스',
    '오바댜', '요나', '미가',
    '나훔', '하박국', '스바냐',
    '학개', '스가랴', '말라기',

    '마태복음', '마가복음', '누가복음',
    '요한복음', '사도행전', '로마서',
    '고린도전서', '고린도후서', '갈라디아서', '에베소서',
    '빌립보서', '골로새서', '데살로니가전서', '데살로니가후서',
    '디모데전서', '디모데후서', '디도서', '빌레몬서',
    '히브리서', '야고보서', '베드로전서', '베드로후서',
    '요한일서', '요한이서', '요한삼서', '유다서', '요한계시록'
];

const bookMnName = [
    '창', '출', '레',
    '민', '신', '수',
    '삿', '룻', '삼상', '삼하',
    '왕상', '왕하', '대상', '대하', '스',
    '느', '에', '욥',
    '시', '잠', '전',
    '아', '사', '렘',
    '애', '겔', '단',
    '호', '욜', '암',
    '옵', '욘', '미',
    '나', '합', '습',
    '학', '슥', '말',

    '마', '막', '눅',
    '요', '행', '롬',
    '고전', '고후', '갈', '엡',
    '빌', '골', '살전', '살후',
    '딤전', '딤후', '딛', '몬',
    '히', '약', '벧전', '벧후',
    '요일', '요이', '요삼', '유', '계'
];

let raf;

const tts = new TTS();

function getChapterUnit(bookId) {
    return bookId === 19 ? '편' : '장';
}

function formatChapterLabel(bookId, chapter) {
    return `${bookName[bookId - 1]} ${chapter}${getChapterUnit(bookId)}`;
}

const DEFAULT_THEME = 'sepia';

function syncThemeColorMeta() {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (!metaTheme) return;
    const biblePage = document.getElementById('biblePage');
    const isReaderOpen = biblePage && !biblePage.classList.contains('hidden');
    const activeTheme = isReaderOpen ? (biblePage.dataset.theme || DEFAULT_THEME) : DEFAULT_THEME;
    metaTheme.setAttribute('content', THEME_COLORS[activeTheme] || THEME_COLORS[DEFAULT_THEME]);
}

let themeSwitchTimer = null;
let activeThemeTransition = null;

function commitThemeState(biblePage, safeTheme) {
    if (biblePage) biblePage.dataset.theme = safeTheme;
    syncThemeColorMeta();
    document.querySelectorAll('[data-id="setThemeBtn"]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === safeTheme);
    });
}

function applyThemeUI(themeVal, animate = false, triggerEl = null) {
    const safeTheme = THEME_COLORS[themeVal] ? themeVal : DEFAULT_THEME;
    const biblePage = document.getElementById('biblePage');
    const prevTheme = biblePage ? biblePage.dataset.theme : null;

    if (animate && biblePage && prevTheme === safeTheme) {
        return;
    }

    const reducedMotion = typeof window !== 'undefined'
        && window.matchMedia
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const shouldAnimate = animate
        && !reducedMotion
        && biblePage
        && !biblePage.classList.contains('hidden')
        && prevTheme
        && prevTheme !== safeTheme;

    if (!shouldAnimate) {
        if (activeThemeTransition) {
            try { activeThemeTransition.skipTransition(); } catch (e) {}
            activeThemeTransition = null;
        }
        document.documentElement.classList.remove('is-theme-ripple');
        commitThemeState(biblePage, safeTheme);
        return;
    }

    // View Transitions API: DOM 복제 없이 GPU 스냅샷 2장으로 누른 버튼에서 원형 리플 합성
    if (typeof document.startViewTransition === 'function') {
        if (activeThemeTransition) {
            try { activeThemeTransition.skipTransition(); } catch (e) {}
        }

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        let cx = Math.round(vw / 2);
        let cy = Math.round(vh - 42);
        if (triggerEl && typeof triggerEl.getBoundingClientRect === 'function') {
            const rect = triggerEl.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                cx = Math.round(rect.left + rect.width / 2);
                cy = Math.round(rect.top + rect.height / 2);
            }
        }
        const maxR = Math.ceil(Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy)));

        const root = document.documentElement;
        root.classList.add('is-theme-ripple');

        const transition = document.startViewTransition(() => {
            commitThemeState(biblePage, safeTheme);
        });
        activeThemeTransition = transition;

        transition.ready.then(() => {
            if (activeThemeTransition !== transition) return;
            root.animate(
                {
                    clipPath: [
                        `circle(0px at ${cx}px ${cy}px)`,
                        `circle(${maxR}px at ${cx}px ${cy}px)`,
                    ],
                },
                {
                    duration: 820,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                    fill: 'both',
                    pseudoElement: '::view-transition-new(root)',
                }
            );
        }).catch(() => {});

        transition.finished.finally(() => {
            if (activeThemeTransition === transition) {
                activeThemeTransition = null;
                root.classList.remove('is-theme-ripple');
            }
        });
        return;
    }

    // View Transitions 미지원 브라우저용 경량 CSS 전환 폴백
    clearTimeout(themeSwitchTimer);
    biblePage.classList.add('is-theme-switching');
    void biblePage.offsetWidth;
    commitThemeState(biblePage, safeTheme);
    themeSwitchTimer = setTimeout(() => {
        biblePage.classList.remove('is-theme-switching');
    }, 440);
}

const READING_GUIDES = [
    {
        id: 'mccheyne',
        name: '맥체인 성경읽기',
        shortName: '맥체인',
        desc: '구약 1독 · 신약/시편 2독 (하루 4장)',
        file: 'data/guide/mccheyne.json',
    },
    {
        id: 'sequential',
        name: '순서대로 1년 1독',
        shortName: '순서대로 1독',
        desc: '창세기부터 요한계시록까지 순서대로 완독 (하루 3~4장)',
        file: 'data/guide/sequential.json',
    },
    {
        id: 'chronological',
        name: '시대순(연대기) 1년 1독',
        shortName: '시대순 1독',
        desc: '성경 66권 전체를 역사 흐름대로 통독 (하루 3~4장)',
        file: 'data/guide/chronological.json',
    },
];

const guideDataCache = new Map();
let currentGuideId = 'mccheyne';

function getGuideInfo(guideId) {
    return READING_GUIDES.find(g => g.id === guideId) || READING_GUIDES[0];
}

//가이드별 체크 배열 조회(맥체인은 기존 dailyChked 필드를 그대로 써 하위 호환 100% 유지)
function getCheckedForGuide(record, guideId = currentGuideId) {
    if (!record) return [];
    if (guideId === 'mccheyne') {
        return Array.isArray(record.dailyChked) ? record.dailyChked : [];
    }
    return (record.guideChked && Array.isArray(record.guideChked[guideId]))
        ? record.guideChked[guideId]
        : [];
}

function saveCheckedForCurrentGuide(thisDate, chkedData) {
    const prev = monthHistoryCache.get(thisDate) || { id: thisDate };
    let patch;

    if (currentGuideId === 'mccheyne') {
        patch = { id: thisDate, dailyChked: chkedData, guideId: 'mccheyne' };
    } else {
        const nextGuideChked = {
            ...(prev.guideChked && typeof prev.guideChked === 'object' ? prev.guideChked : {}),
            [currentGuideId]: chkedData,
        };
        patch = { id: thisDate, guideChked: nextGuideChked };
    }

    if (thisDate.startsWith(`${monthHistoryKey}_`)) {
        monthHistoryCache.set(thisDate, { ...prev, ...patch });
    }

    indexeddb.query('u', patch, { upsert: true });
}

//가이드별 동행(일별 메모) 조회(맥체인은 기존 memo 필드를 그대로 써 하위 호환 100% 유지)
function getMemoForGuide(record, guideId = currentGuideId) {
    if (!record) return '';
    if (guideId === 'mccheyne') {
        return typeof record.memo === 'string' ? record.memo : '';
    }
    return (record.guideMemos && typeof record.guideMemos[guideId] === 'string')
        ? record.guideMemos[guideId]
        : '';
}

function hasAnyGuideMemo(record) {
    if (!record) return false;
    if (typeof record.memo === 'string' && record.memo.trim() !== '') return true;
    if (record.guideMemos && typeof record.guideMemos === 'object') {
        return Object.values(record.guideMemos).some(v => typeof v === 'string' && v.trim() !== '');
    }
    return false;
}

function saveMemoForCurrentGuide(thisDate, memoVal, onSuccess) {
    const commitPatch = (prevRecord) => {
        const prev = prevRecord || { id: thisDate };
        let patch;
        if (currentGuideId === 'mccheyne') {
            patch = { id: thisDate, memo: memoVal };
        } else {
            const nextGuideMemos = {
                ...(prev.guideMemos && typeof prev.guideMemos === 'object' ? prev.guideMemos : {}),
                [currentGuideId]: memoVal,
            };
            patch = { id: thisDate, guideMemos: nextGuideMemos };
        }

        indexeddb.query('u', patch, {
            upsert: true,
            success: () => {
                if (thisDate.startsWith(`${monthHistoryKey}_`)) {
                    monthHistoryCache.set(thisDate, { ...prev, ...patch });
                }
                allJournalCache = null;
                allJournalPromise = null;
                if (typeof onSuccess === 'function') onSuccess();
            }
        });
    };

    if (thisDate && thisDate.startsWith(`${monthHistoryKey}_`)) {
        commitPatch(monthHistoryCache.get(thisDate));
        return;
    }

    indexeddb.query('r', thisDate, {
        success: commitPatch,
        error: () => commitPatch(null),
    });
}

function updateGuideBadges() {
    const info = getGuideInfo(currentGuideId);
    const chip = document.getElementById('currentGuideChip');
    const badge = document.getElementById('menuGuideBadge');
    if (chip) chip.textContent = info.shortName;
    if (badge) badge.textContent = info.shortName;

    const radio = document.querySelector(`input[name="readingGuide"][value="${currentGuideId}"]`);
    if (radio) radio.checked = true;
}

function renderGuideOptionList() {
    const ul = document.getElementById('guideOptionList');
    if (!ul) return;

    ul.innerHTML = READING_GUIDES.map(g => `
        <li>
            <label class="checkbox1 option-card">
                <input type="radio" name="readingGuide" value="${g.id}" ${g.id === currentGuideId ? 'checked' : ''} />
                <span></span>
                <div class="option-card-body">
                    <strong>${escapeHtml(g.name)}</strong>
                    <p>${escapeHtml(g.desc)}</p>
                </div>
            </label>
        </li>
    `).join('');
}

async function fetchGuideData(guideId) {
    const info = getGuideInfo(guideId);
    if (guideDataCache.has(info.id)) return guideDataCache.get(info.id);

    const res = await fetch(info.file);
    if (!res.ok) throw new Error(`${info.name} 읽기표 로드 실패`);
    const json = await res.json();
    guideDataCache.set(info.id, json.data);
    return json.data;
}

function applyGuideData(guideRows) {
    dailyData = guideRows;
    dailyData2 = dailyData.map(d => ({ id: `${d.month}_${d.day}`, dailyChked: d.readings.split('/') }));
    dailyDataMap = new Map(dailyData.map(d => [`${d.month}_${d.day}`, d]));
    guideChkedMap = new Map(dailyData2.map(d => [d.id, d.dailyChked.flatMap(expandRange)]));
    buildChapterToMccheyneIndex();
}

async function selectReadingGuide(guideId) {
    const info = getGuideInfo(guideId);
    if (info.id === currentGuideId) return;

    DOM.loadingLayer.classList.add('active');
    try {
        const rows = await fetchGuideData(info.id);
        currentGuideId = info.id;
        setStored('readingGuide', currentGuideId);
        applyGuideData(rows);
        updateGuideBadges();

        //현재 달력에서 보고 있는 연/월과 선택된 날짜를 유지한 채 새 읽기표로 다시 그린다
        const yearInput = DOM.yearInput || document.getElementById('yearInput');
        const curY = +yearInput.querySelector('span')?.textContent;
        const curM = +yearInput.querySelector('strong')?.textContent;
        const activeTd = document.querySelector('#calendar td.on');
        const curD = activeTd ? +activeTd.dataset.date : null;

        if (curY && curM) {
            getCalendar('#calendar', { y: curY, m: curM, d: 1 });
            if (curD) {
                const targetTd = document.querySelector(`#calendar td[data-date="${curD}"]`);
                if (targetTd) selectCalendarDay(DOM.calendar || document.getElementById('calendar'), targetTd);
            }
        } else {
            getCalendar('#calendar');
        }

        showToast(`${info.name}로 변경했습니다.`);
    } catch (err) {
        console.error('읽기표 변경 실패', err);
        alert('읽기표를 불러오지 못했습니다.\n네트워크 상태를 확인해주세요.');
    } finally {
        DOM.loadingLayer.classList.remove('active');
    }
}

window.addEventListener('DOMContentLoaded', () => {
    //자주 쓰는 DOM 요소 캐시
    DOM.loadingLayer = document.getElementById('loadingLayer');
    DOM.dimLayer = document.getElementById('dimLayer');
    DOM.voiceBtn = document.getElementById('voiceBtn');
    DOM.yearInput = document.getElementById('yearInput');
    DOM.allChker = document.getElementById('allChker');
    DOM.calendar = document.getElementById('calendar');
    DOM.calendarPageMain = document.getElementById('calendarPageMain');
    DOM.bibleSection = document.getElementById('bibleSection');
    DOM.selectedDateLabel = document.getElementById('selectedDateLabel');
    DOM.toast = document.getElementById('toast');
    DOM.appShell = document.getElementById('appShell');
    DOM.appHeaderSubtitle = document.getElementById('appHeaderSubtitle');
    DOM.biblePageMain = document.getElementById('biblePageMain');
    DOM.bibleNameBtn = document.getElementById('bibleNameBtn');
    DOM.readToggleWrapper = document.getElementById('readToggleWrapper');
    DOM.chapterNavWrapper = document.getElementById('chapterNavWrapper');
    DOM.linkedJournalSection = document.getElementById('linkedJournalSection');
    DOM.linkedJournalList = document.getElementById('linkedJournalList');
    DOM.linkedJournalCount = document.getElementById('linkedJournalCount');
    DOM.fontSizeIndicator = document.getElementById('fontSizeIndicator');

    history.replaceState(null, '');

    if (!tts.isSupported) DOM.voiceBtn.classList.add('hidden');

    //폰트사이즈 적용
    const savedFontSize = getStored('fontSize');
    setFontUI(savedFontSize ? +savedFontSize : 20);

    //테마 적용
    const savedTheme = getStored('theme') || DEFAULT_THEME;
    applyThemeUI(savedTheme);

    //읽기표 가이드 적용(기본: 맥체인)
    const savedGuideId = getStored('readingGuide') || 'mccheyne';
    currentGuideId = getGuideInfo(savedGuideId).id;
    renderGuideOptionList();
    updateGuideBadges();

    //성경버전 적용
    const savedBibleVersion = getStored('bibleVersion');
    if (savedBibleVersion) {
        const savedInput = document.querySelector(`input[name="bibleVersion"][value="${savedBibleVersion}"]`);
        if (savedInput) savedInput.checked = true;
    }

    setupAndroidAppSafeArea();

    //이미지·폰트 완료(window.onload)를 기다리지 않고 즉시 DB 연결과 데이터 로드를 시작한다
    initApp();
});

function setupAndroidAppSafeArea() {
    if (!isApp || !/Android/i.test(navigator.userAgent)) return;

    const rootStyle = document.documentElement.style;
    const syncTopInset = () => {
        const capTop = parseFloat(rootStyle.getPropertyValue('--safe-area-inset-top')) || 0;
        if (capTop > 0) {
            if ((parseFloat(rootStyle.getPropertyValue('--sat-fallback')) || 0) > 0) {
                rootStyle.setProperty('--sat-fallback', '0px');
            }
            return;
        }
        const header = document.querySelector('.app-header');
        const computedPad = header ? parseFloat(getComputedStyle(header).paddingTop) || 0 : 0;
        if (computedPad === 0) {
            rootStyle.setProperty('--sat-fallback', '36px');
        }
    };

    if (typeof MutationObserver !== 'undefined') {
        const observer = new MutationObserver(syncTopInset);
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    }

    syncTopInset();
    setTimeout(syncTopInset, 150);
    window.addEventListener('load', syncTopInset);
    window.addEventListener('resize', syncTopInset);
}

function buildChapterToMccheyneIndex() {
    chapterToMccheyneDays = new Map();

    dailyData.forEach(d => {
        const mdKey = `${d.month}_${d.day}`;
        d.readings.split('/').forEach(raw => {
            expandRange(raw).forEach(code => {
                //절 범위 표기('42b1:1~38')에서 표준 장 키('42b1')만 추출
                const chapterKey = code.split(':')[0];
                let list = chapterToMccheyneDays.get(chapterKey);
                if (!list) {
                    list = [];
                    chapterToMccheyneDays.set(chapterKey, list);
                }
                if (!list.includes(mdKey)) list.push(mdKey);
            });
        });
    });
}

const UPDATE_NOTICE_VERSION = '2.0';

//기존 사용자에게만 1회성 업데이트 안내 팝업을 표시한다(신규 사용자는 조용히 확인 처리해 이후에도 뜨지 않음)
function maybeShowUpdateNotice() {
    if (getStored('seenUpdateNotice') === UPDATE_NOTICE_VERSION) return;

    const upgradedFromLegacy = typeof window.__dbUpgradedFromVersion === 'number'
        && window.__dbUpgradedFromVersion >= 1
        && window.__dbUpgradedFromVersion < 4;
    const hasLegacySettings = Boolean(
        getStored('fontSize') || getStored('theme') || getStored('bibleVersion')
    );

    const countStore = (dbWrapper) => new Promise(resolve => {
        if (!dbWrapper) return resolve(0);
        dbWrapper.query('r', null, {
            count: true,
            success: (cnt) => resolve(typeof cnt === 'number' ? cnt : 0),
            error: () => resolve(0),
        });
    });

    Promise.all([countStore(indexeddb), countStore(versedb)]).then(([historyCount, verseCount]) => {
        const isExistingUser = upgradedFromLegacy || hasLegacySettings || historyCount > 0 || verseCount > 0;
        if (!isExistingUser) {
            //신규 사용자는 바로 확인 처리해 다음 방문에서 기록이 쌓여도 구버전 업데이트 안내가 뜨지 않도록 함
            setStored('seenUpdateNotice', UPDATE_NOTICE_VERSION);
            return;
        }
        openPopup('updateNoticePopup');
    });
}

function initApp() {
    indexeddb = new IndexedDB({
        dbNm: DB_NAME,
        dbVersion: dbVersionHistory.length + 1,
        tableNm: 'MyDailyBible',
        key: 'id'
    });
    versedb = new IndexedDB({
        dbNm: DB_NAME,
        dbVersion: dbVersionHistory.length + 1,
        tableNm: 'BibleVerses',
        key: 'id'
    });

    //성경 데이터 + DB 연결이 모두 끝난 뒤에 달력과 전체 성경 목록을 초기화한다
    Promise.all([getData(), indexeddb.ready, versedb.ready]).then(() => {
        applyGuideData(dailyData);

        getCalendar('#calendar');
        initBibleBrowser();

        DOM.loadingLayer.classList.remove('active');
        maybeShowUpdateNotice();
    }).catch(err => {
        console.error('초기 데이터 로드 실패', err);
        DOM.loadingLayer.classList.remove('active');
        alert('데이터를 불러오지 못했습니다.\n네트워크 상태를 확인한 뒤 다시 실행해주세요.');
    });
}

//시작할 때는 선택된 읽기표와 성경 메타 정보만 받는다.
//본문(권당 30~300KB)은 [읽기]를 누른 권과 선택한 번역본만 loadBook으로 받는다.
async function getData() {
    const [guideRows, metaRes] = await Promise.all([
        fetchGuideData(currentGuideId),
        fetch('data/bible/meta.json'),
    ]);

    if (!metaRes.ok) throw new Error('메타 데이터 로드 실패');

    const meta = await metaRes.json();

    dailyData = guideRows;

    bibleMeta.length = 0;
    meta.forEach(m => bibleMeta.push(m));
}

//권·번역본 단위 본문 로딩. 같은 권/번역본을 두 번 누르면 이미 받은 Promise를 그대로 돌려준다.
function loadBook(bookId, version = 'han') {
    const safeVersion = version === 'gae' && isApp ? 'gae' : 'han';
    const cacheKey = `${safeVersion}_${bookId}`;

    if (loadedBooks.has(cacheKey)) return loadedBooks.get(cacheKey);

    const task = fetch(`data/bible/${safeVersion}/${bookId}.json`)
        .then(res => {
            if (!res.ok) throw new Error(`${bookId}번 권(${safeVersion}) 본문 로드 실패`);
            return res.json();
        })
        .then(bookData => {
            const targetMap = safeVersion === 'han' ? bibleMap : bible2Map;
            //기존 조회 형태(`${bookId}_${chapter}`)를 그대로 유지한다
            for (const chapter in bookData) targetMap[`${bookId}_${chapter}`] = bookData[chapter];
        })
        .catch(err => {
            loadedBooks.delete(cacheKey);   //실패한 권은 다음에 다시 시도할 수 있게 캐시에서 뺀다
            throw err;
        });

    loadedBooks.set(cacheKey, task);

    return task;
}

function getRandomInt(mn, mx) {
    return Math.floor(Math.random() * (mx - mn + 1)) + mn;
}

/* ==========================================================================
   하단 탭 전환 (매일성경 ↔ 전체 성경 ↔ 말씀 암송) & 페이지/팝업 히스토리 제어
   ========================================================================== */
function switchTab(tab) {
    activeTab = (tab === 'bible' || tab === 'memorize') ? tab : 'calendar';

    const calendarView = document.getElementById('calendarPage');
    const bibleView = document.getElementById('bibleBrowsePage');
    const memorizeView = document.getElementById('memorizePage');

    calendarView.classList.toggle('hidden', activeTab !== 'calendar');
    bibleView.classList.toggle('hidden', activeTab !== 'bible');
    if (memorizeView) memorizeView.classList.toggle('hidden', activeTab !== 'memorize');

    if (DOM.appHeaderSubtitle) {
        const titles = { calendar: '매일성경', bible: '성경 66권', memorize: '말씀 암송' };
        DOM.appHeaderSubtitle.textContent = titles[activeTab];
    }

    document.querySelectorAll('#bottomNav .bottom-nav-btn').forEach(btn => {
        const isCurrent = btn.dataset.tab === activeTab;
        btn.classList.toggle('active', isCurrent);
        if (isCurrent) btn.setAttribute('aria-current', 'page');
        else btn.removeAttribute('aria-current');
    });

    if (activeTab === 'bible') {
        stopSnowEffect();
        updateContinueReadingCard();
    } else if (activeTab === 'memorize') {
        stopSnowEffect();
        ensureMemorizeLoaded();
    }

    const appMain = document.querySelector('.app-main');
    if (appMain) appMain.scrollTop = 0;
}

document.getElementById('bottomNav').addEventListener('click', e => {
    const btn = e.target.closest('.bottom-nav-btn');
    if (!btn) return;
    switchTab(btn.dataset.tab);
});

function openPage(pageId, cb, isReplace = false) {
    closePopup();
    closePage();

    if (isReplace) {
        history.replaceState({ type: 'page', id: pageId }, '');
    } else {
        history.pushState({ type: 'page', id: pageId }, '');
    }

    (DOM.dimLayer || document.getElementById('dimLayer')).classList.remove('active');
    document.getElementById(pageId).classList.remove('hidden');
    syncThemeColorMeta();

    if (cb && typeof cb === 'function') cb();
}

function closePage(cb) {
    tts.stopTTS();

    document.querySelectorAll('[data-role="page"]').forEach(p => {
        p.classList.add('hidden');
    });

    closePopup();

    (DOM.dimLayer || document.getElementById('dimLayer')).classList.remove('active');
    syncThemeColorMeta();

    if (cb && typeof cb === 'function') cb();
}

function openPopup(popupId, cb, isReplace = false) {
    closePopup(undefined, { keepSelected: popupId === 'quickJumpPopup' });

    if (isReplace) {
        history.replaceState({ type: 'popup', id: popupId }, '');
    } else {
        history.pushState({ type: 'popup', id: popupId }, '');
    }

    (DOM.dimLayer || document.getElementById('dimLayer')).classList.add('active');
    document.getElementById(popupId).classList.add('active');

    if (cb && typeof cb === 'function') cb();
}

function closePopup(cb, opts = {}) {
    if (!opts.keepTTS) {
        tts.stopTTS();
        if (tts.preparedUtterances.length) {
            (DOM.voiceBtn || document.getElementById('voiceBtn')).dataset.status = 'normal';
        }
    }

    if (!opts.keepSelected && typeof bibleScriptTag !== 'undefined' && bibleScriptTag) {
        bibleScriptTag.querySelectorAll('[data-selected="true"]').forEach((v) => {
            v.removeAttribute('data-selected');
        });
    }

    const dimLayer = DOM.dimLayer || document.getElementById('dimLayer');
    const updateNoticeEl = document.getElementById('updateNoticePopup');
    if (updateNoticeEl && updateNoticeEl.classList.contains('active')) {
        setStored('seenUpdateNotice', UPDATE_NOTICE_VERSION);
    }
    dimLayer.classList.remove('active');
    dimLayer.querySelectorAll(':scope > div.active').forEach((p) => {
        p.classList.remove('active');
    });

    if (cb && typeof cb === 'function') cb();
}

function closeOverlayViaHistory(onClosed) {
    if (history.state && (history.state.type === 'popup' || history.state.type === 'subsheet')) {
        window.addEventListener('popstate', () => {
            if (typeof onClosed === 'function') onClosed();
        }, { once: true });
        history.back();
    } else if (typeof onClosed === 'function') {
        onClosed();
    }
}

document.querySelectorAll('[data-id="closePageBtn"]').forEach(btn => {
    btn.addEventListener('click', () => {
        history.back();
    });
});

document.getElementById('dimLayer').addEventListener('click', e => {
    if (e.target === e.currentTarget) history.back();
});

document.querySelectorAll('[data-id="closePopupBtn"]').forEach(btn => {
    btn.addEventListener('click', () => {
        history.back();
    });
});

document.getElementById('todayBtn').addEventListener('click', () => {
    getCalendar('#calendar');
});
