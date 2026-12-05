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

function applyThemeUI(themeVal) {
    const safeTheme = THEME_COLORS[themeVal] ? themeVal : DEFAULT_THEME;
    document.body.dataset.theme = safeTheme;

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', THEME_COLORS[safeTheme]);

    document.querySelectorAll('[data-id="setThemeBtn"]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.value === safeTheme);
    });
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

    if (cb && typeof cb === 'function') cb();
}

function closePage(cb) {
    tts.stopTTS();

    document.querySelectorAll('[data-role="page"]').forEach(p => {
        p.classList.add('hidden');
    });

    closePopup();

    (DOM.dimLayer || document.getElementById('dimLayer')).classList.remove('active');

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

/* ==========================================================================
   연/월 선택 팝업 (무한 스크롤 윈도잉)
   ========================================================================== */
function getListItemHeight(list) {
    const first = list.querySelector('li');
    return (first && first.offsetHeight) || 32;
}

function centerListItem(list, idx) {
    const itemHeight = getListItemHeight(list);
    const viewHeight = list.clientHeight || itemHeight * 5;

    list.scrollTop = (idx * itemHeight) - ((viewHeight - itemHeight) / 2);
}

function addListItemClick(li, onSelect) {
    li.addEventListener('click', e => {
        const targetLi = e.currentTarget;
        const list = targetLi.closest('ul');

        const prevActive = list.querySelector('li.active');
        if (prevActive) prevActive.classList.remove('active');

        targetLi.classList.add('active');

        centerListItem(list, [...list.children].indexOf(targetLi));

        if (typeof onSelect === 'function') onSelect(+targetLi.textContent);
    });
}

function createYearLi(year) {
    const li = document.createElement('li');

    li.textContent = year;
    if (year === selectedYear) li.classList.add('active');

    addListItemClick(li, v => selectedYear = v);

    return li;
}

function trimYearList(list, side) {
    const lis = list.querySelectorAll('li');
    const over = lis.length - YEAR_KEEP_MAX;

    if (over <= 0) return;

    for (let i = 0; i < over; i++) {
        (side === 'top' ? lis[i] : lis[lis.length - 1 - i]).remove();
    }
}

document.getElementById('yearInput').addEventListener('click', (e) => {
    openPopup('datePopup');

    const yearInput = e.currentTarget;

    selectedYear = +yearInput.querySelector('span').textContent;
    selectedMonth = +yearInput.querySelector('strong').textContent;

    const yearList = document.getElementById('yearList');
    yearList.innerHTML = '';

    const startYear = Math.max(0, selectedYear - YEAR_INIT_RANGE);

    const fragment = document.createDocumentFragment();
    for (let y = startYear; y <= selectedYear + YEAR_INIT_RANGE; y++) {
        fragment.appendChild(createYearLi(y));
    }
    yearList.appendChild(fragment);

    centerListItem(yearList, selectedYear - startYear);

    const monthList = document.getElementById('monthList');

    monthList.querySelectorAll('li').forEach((li, idx) => {
        const isActive = +li.textContent === selectedMonth;

        li.classList.toggle('active', isActive);
        if (isActive) centerListItem(monthList, idx);
    });
});

let isGrowingYearList = false;

document.getElementById('yearList').addEventListener('scroll', e => {
    if (isGrowingYearList) return;

    const yearList = e.currentTarget;

    const threshold = getListItemHeight(yearList) * YEAR_PREFETCH;
    const atTop = yearList.scrollTop < threshold;
    const atBottom = yearList.scrollTop + yearList.clientHeight > yearList.scrollHeight - threshold;

    if (!atTop && !atBottom) return;

    const lis = yearList.querySelectorAll('li');
    const fragment = document.createDocumentFragment();

    isGrowingYearList = true;

    try {
        if (atTop) {
            const mnYear = +lis[0].textContent;
            const from = Math.max(0, mnYear - YEAR_PAGE);

            if (from >= mnYear) return;

            for (let y = from; y < mnYear; y++) fragment.appendChild(createYearLi(y));

            const before = yearList.scrollHeight;
            yearList.prepend(fragment);
            yearList.scrollTop += yearList.scrollHeight - before;

            trimYearList(yearList, 'bottom');
        } else {
            const mxYear = +lis[lis.length - 1].textContent;

            for (let y = mxYear + 1; y <= mxYear + YEAR_PAGE; y++) fragment.appendChild(createYearLi(y));

            yearList.appendChild(fragment);

            const before = yearList.scrollHeight;
            trimYearList(yearList, 'top');
            yearList.scrollTop -= before - yearList.scrollHeight;
        }
    } finally {
        isGrowingYearList = false;
    }
});

document.querySelectorAll('#monthList li').forEach(li => {
    addListItemClick(li, v => selectedMonth = v);
});

document.getElementById('applyDateBtn').addEventListener('click', () => {
    if (selectedYear === null) {
        showToast('연도를 선택해주세요.');
        return;
    }
    if (selectedMonth === null) {
        showToast('월을 선택해주세요.');
        return;
    }

    const targetYear = selectedYear;
    const targetMonth = selectedMonth;
    closeOverlayViaHistory(() => {
        getCalendar('#calendar', { y: targetYear, m: targetMonth, d: 1 });
    });
});

document.getElementById('prevMonthBtn').addEventListener('click', () => {
    const yearInput = DOM.yearInput || document.getElementById('yearInput');
    const thisYear = yearInput.querySelector('span').textContent;
    const thisMonth = yearInput.querySelector('strong').textContent;

    const thisDate = new Date(+thisYear, (+thisMonth - 1), 1);
    getCalendar('#calendar', { y: thisDate.getFullYear(), m: (+thisMonth - 1), d: 1 });
});

document.getElementById('nextMonthBtn').addEventListener('click', () => {
    const yearInput = DOM.yearInput || document.getElementById('yearInput');
    const thisYear = yearInput.querySelector('span').textContent;
    const thisMonth = yearInput.querySelector('strong').textContent;
    const thisDate = new Date(+thisYear, (+thisMonth - 1), 1);

    getCalendar('#calendar', { y: thisDate.getFullYear(), m: (+thisMonth + 1), d: 1 });
});

document.getElementById('hamburger').addEventListener('click', () => {
    openPopup('menuPopup');
});

/* ==========================================================================
   동행(일별 메모) 팝업 제어
   ========================================================================== */
const textarea = document.querySelector('#memoPopup textarea');
const regMemoBtn = document.getElementById('regMemoBtn');
const regSection = document.getElementById('regSection');
const modOnBtn = document.getElementById('modOnBtn');
const bibleScriptTag = document.getElementById('bibleScript');
const bibleName = document.getElementById('bibleName');

modOnBtn.addEventListener('click', () => {
    regSection.classList.remove('hidden');
    modOnBtn.classList.add('hidden');
    textarea.removeAttribute('disabled');
    setTimeout(() => {
        textarea.focus();
    }, 150);
});

document.getElementById('initMemoBtn').addEventListener('click', () => {
    history.back();
});

regMemoBtn.addEventListener('click', () => {
    const thisDate2 = document.getElementById('bibleList').dataset.date;
    const hasContent = textarea.value.trim() !== '';
    const memoVal = hasContent ? textarea.value : '';
    indexeddb.query('u', { id: thisDate2, memo: memoVal }, {
        upsert: true,
        success: () => {
            if (thisDate2.startsWith(`${monthHistoryKey}_`)) {
                const prev = monthHistoryCache.get(thisDate2) || { id: thisDate2 };
                monthHistoryCache.set(thisDate2, { ...prev, memo: memoVal });
            }
            //전체 동행 캐시 무효화(일반 성경 연동 시 최신 메모 반영)
            allJournalCache = null;

            const targetTd = getCalendarCell(thisDate2);
            const memoBtn = memoBtnEl || document.querySelector('[data-id="memoBtn"]');

            if (hasContent) {
                if (memoBtn) memoBtn.classList.add('has-memo');
                if (targetTd) targetTd.classList.add('has-memo');
            } else {
                if (memoBtn) memoBtn.classList.remove('has-memo');
                if (targetTd) targetTd.classList.remove('has-memo');
            }

            closeOverlayViaHistory(() => {
                showToast(hasContent ? '동행 기록을 저장했습니다.' : '동행 기록을 비웠습니다.');
            });
        }
    });
});

function parseBook(txt) {
    const bookArr1 = txt.split('/');
    const bookArr2 = [];
    let finalTxt = '';

    bookArr1.forEach(el => {
        finalTxt = '';
        const book = el.split('b');
        finalTxt += bookName[+book[0] - 1] + ' ';

        if (book[1].indexOf('-') > -1) {
            finalTxt += book[1].split('-')[0] + '~' + book[1].split('-')[1] + (+book[0] === 19 ? '편' : '장');
        } else {
            if (book[1].indexOf(':') > -1) {
                finalTxt += book[1].split(':')[0] + (+book[0] === 19 ? '편' : '장');
                if (book[1].indexOf('~') > -1) {
                    const verses = book[1].split('~');
                    if (verses[0].split(':')[1] === verses[1]) {
                        finalTxt += ' ' + verses[1] + '절';
                    } else {
                        finalTxt += ' ' + verses[0].split(':')[1] + '~' + verses[1] + '절';
                    }
                }
            } else {
                finalTxt += book[1] + (+book[0] === 19 ? '편' : '장');
            }
        }
        bookArr2.push(finalTxt);
    });

    return bookArr2;
}

//'19b3-7' -> ['19b3','19b4','19b5','19b6','19b7']. 범위 표기가 아니면 그대로 한 건만 돌려준다.
function expandRange(code) {
    const [book, range] = code.split('b');

    if (!range || range.indexOf('-') < 0) return [code];

    const [from, to] = range.split('-');
    const list = [];

    for (let i = +from; i <= +to; i++) list.push(`${book}b${i}`);

    return list;
}

//'2026_9_24' 또는 '9_24' 형태에서 달력의 해당 날짜 칸을 찾는다
function getCalendarCell(dateId) {
    return document.querySelector(`#calendar td[data-date="${dateId.split('_').pop()}"]`);
}

function isEqualArr(a, b) {
    const setA = new Set(a);
    const setB = new Set(b);

    if (setA.size !== setB.size) return false;
    for (let item of setA) {
        if (!setB.has(item)) return false;
    }
    return true;
}

/* ==========================================================================
   탭 1: 365일 매일성경 (달력 & 읽기표)
   ========================================================================== */
function getMemoBtn() {
    if (memoBtnEl) return memoBtnEl;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.classList.add('memo-btn');
    btn.dataset.id = 'memoBtn';
    btn.textContent = '동행';

    const applyMemoPopupData = (d) => {
        if (d && typeof d.memo === 'string' && d.memo.trim() !== '') {
            orgTxt = d.memo;
            textarea.value = d.memo;
            textarea.disabled = true;
            regSection.classList.add('hidden');
        } else {
            regSection.classList.remove('hidden');
            modOnBtn.classList.add('hidden');
            setTimeout(() => {
                textarea.focus();
            }, 150);
        }
    };

    btn.addEventListener('click', () => {
        openPopup('memoPopup', () => {
            const thisDate = document.getElementById('bibleList').dataset.date;
            textarea.value = '';
            textarea.removeAttribute('disabled');
            modOnBtn.classList.remove('hidden');
            regSection.classList.remove('hidden');
            document.querySelector('#memoPopup header').innerHTML = `동행<span>${thisDate.replaceAll('_', '.')}</span>`;

            orgTxt = '';

            if (thisDate && thisDate.startsWith(`${monthHistoryKey}_`)) {
                applyMemoPopupData(monthHistoryCache.get(thisDate));
                return;
            }

            indexeddb.query('r', thisDate, {
                success: applyMemoPopupData
            });
        });
    });

    memoBtnEl = btn;
    return memoBtnEl;
}

function applyDayHistoryUI(bibleListTag, combiDate, d) {
    if (bibleListTag.dataset.date !== combiDate) return;

    const allChker = DOM.allChker || document.getElementById('allChker');
    const memoBtn = memoBtnEl || document.querySelector('[data-id="memoBtn"]');
    if (memoBtn) memoBtn.classList.remove('has-memo');
    allChker.checked = false;

    if (!d) return;

    if (typeof d.memo === 'string' && d.memo.trim() !== '' && memoBtn) {
        memoBtn.classList.add('has-memo');
    }

    const checkedList = getCheckedForGuide(d);
    if (checkedList.length) {
        const chkedSet = new Set(checkedList);
        const inputs = bibleListTag.querySelectorAll('input');
        let isAllChked = inputs.length > 0;

        inputs.forEach(input => {
            if (chkedSet.has(input.value)) {
                input.checked = true;
            } else {
                isAllChked = false;
            }
        });

        if (isAllChked) allChker.checked = true;
    }
}

function selectCalendarDay(calendarTarget, blockTarget) {
    stopSnowEffect();

    const prevOn = calendarTarget.querySelector('td.on');
    if (prevOn) prevOn.classList.remove('on');
    blockTarget.classList.add('on');

    const yearInput = DOM.yearInput || document.getElementById('yearInput');
    const thisYear = +yearInput.querySelector('span').textContent;
    const thisMonth = +yearInput.querySelector('strong').textContent;
    const thisDate = +blockTarget.dataset.date;
    const combiDate = `${thisYear}_${thisMonth}_${thisDate}`;

    if (DOM.selectedDateLabel) {
        DOM.selectedDateLabel.textContent = `${thisMonth}월 ${thisDate}일 말씀`;
    }

    const nowData = dailyDataMap.get(`${thisMonth}_${thisDate}`);

    let bibleListTag = document.getElementById('bibleList');
    if (!bibleListTag) {
        bibleListTag = document.createElement('ul');
        bibleListTag.id = 'bibleList';
        bibleListTag.classList.add('bible-list');
        (DOM.bibleSection || document.getElementById('bibleSection')).appendChild(bibleListTag);
    }

    bibleListTag.dataset.date = combiDate;

    const listFragment = document.createDocumentFragment();
    if (nowData) {
        nowData.readings.split('/').forEach(d => {
            const expanded = expandRange(d);
            const org = expanded.length > 1 ? d : undefined;

            expanded.forEach(code => listFragment.appendChild(bibleTemplate(code, org)));
        });
    } else {
        const emptyLi = document.createElement('li');
        emptyLi.className = 'bible-empty-item';
        emptyLi.textContent = `${thisMonth}월 ${thisDate}일은 지정된 읽기표가 없는 윤일입니다. 성경 탭에서 자유롭게 읽거나 동행 기록을 남겨보세요.`;
        listFragment.appendChild(emptyLi);
    }
    bibleListTag.replaceChildren(listFragment);

    const memoBtn = getMemoBtn();
    memoBtn.classList.remove('has-memo');
    const calendarPageMain = DOM.calendarPageMain || document.getElementById('calendarPageMain');
    if (memoBtn.parentElement !== calendarPageMain) {
        calendarPageMain.appendChild(memoBtn);
    }

    (DOM.allChker || document.getElementById('allChker')).checked = false;
    const targetMonthKey = `${thisYear}_${thisMonth}`;

    if (monthHistoryKey === targetMonthKey) {
        applyDayHistoryUI(bibleListTag, combiDate, monthHistoryCache.get(combiDate));
    } else if (monthHistoryPromise) {
        monthHistoryPromise.then(() => {
            if (monthHistoryKey === targetMonthKey) {
                applyDayHistoryUI(bibleListTag, combiDate, monthHistoryCache.get(combiDate));
            }
        });
    } else {
        indexeddb.query('r', combiDate, {
            success: (d) => applyDayHistoryUI(bibleListTag, combiDate, d)
        });
    }

    if (thisMonth === 12 && thisDate === 25) {
        snowEffect();
    }
}

function getCalendar(target, setDate) {
    const calendarTarget = typeof target == 'object' ? target : document.querySelector(target);

    if (!calendarTarget.dataset.delegated) {
        calendarTarget.dataset.delegated = 'true';
        calendarTarget.addEventListener('click', e => {
            const td = e.target.closest('td[data-date]');
            if (!td || !calendarTarget.contains(td)) return;
            selectCalendarDay(calendarTarget, td);
        });
    }

    if (memoBtnEl) memoBtnEl.remove();
    stopSnowEffect();

    const dateKr = ['일', '월', '화', '수', '목', '금', '토'];
    const date = setDate ? new Date(setDate.y, setDate.m - 1, setDate.d) : new Date();
    const nowD = date.getDate();
    const tmpDate = new Date(date.getFullYear(), date.getMonth() + 1, 0);
    const lastDay = tmpDate.getDate();

    const renderKey = `${date.getFullYear()}_${date.getMonth() + 1}`;
    currentCalendarKey = renderKey;

    tmpDate.setDate(1);
    const dayFirst = tmpDate.getDay();
    const rowCnt = calcBlockCnt(dayFirst, lastDay);

    (DOM.yearInput || document.getElementById('yearInput')).innerHTML = `
        <span>${date.getFullYear()}</span>
        <strong>${date.getMonth() + 1}</strong>
    `;

    //DOM에 붙이기 전에 메모리에서 테이블 전체를 조립한 뒤 마지막에 한 번만 마운트한다
    const tableTag = document.createElement('table');

    const tHeadTag = document.createElement('thead');
    const headTrTag1 = document.createElement('tr');
    for (let i = 0; i < 7; i++) {
        const week = document.createElement('th');
        week.textContent = dateKr[i];
        if (i === 0) week.classList.add('sun');
        if (i === 6) week.classList.add('sat');
        headTrTag1.appendChild(week);
    }
    tHeadTag.appendChild(headTrTag1);
    tableTag.appendChild(tHeadTag);

    const allCells = [];
    const dayCells = [];

    const tBodyTag = document.createElement('tbody');
    for (let i = 0; i < rowCnt; i++) {
        const trTag = document.createElement('tr');

        for (let j = 0; j < 7; j++) {
            const td = document.createElement('td');
            td.setAttribute('data-block-idx', (i * 7) + (j + 1));
            trTag.appendChild(td);
            allCells.push(td);
        }
        tBodyTag.appendChild(trTag);
    }

    const nowD2 = new Date();
    const isCurrentMonth = nowD2.getFullYear() === date.getFullYear()
        && (nowD2.getMonth() + 1) === (date.getMonth() + 1);
    const todayDateNum = isCurrentMonth ? nowD2.getDate() : -1;

    for (let i = 0; i < lastDay; i++) {
        const dayNum = i + 1;
        const cellIdx = i + dayFirst;
        const colIdx = cellIdx % 7;
        const blockTarget = allCells[cellIdx];
        dayCells[dayNum] = blockTarget;

        const strongClasses = [];
        if (colIdx === 0) strongClasses.push('sun');
        else if (colIdx === 6) strongClasses.push('sat');
        if (dayNum === todayDateNum) strongClasses.push('today');
        const clsAttr = strongClasses.length ? ` class="${strongClasses.join(' ')}"` : '';

        blockTarget.innerHTML = `<div><strong${clsAttr}>${dayNum}</strong><span></span></div>`;
        blockTarget.setAttribute('data-date', dayNum);
    }

    tableTag.appendChild(tBodyTag);
    calendarTarget.replaceChildren(tableTag);

    const oldBibleList = document.getElementById('bibleList');
    if (oldBibleList) {
        oldBibleList.innerHTML = '';
        delete oldBibleList.dataset.date;
    }

    if (DOM.selectedDateLabel) {
        DOM.selectedDateLabel.textContent = `${date.getMonth() + 1}월 날짜를 선택하세요`;
    }

    (DOM.allChker || document.getElementById('allChker')).checked = false;

    monthHistoryKey = '';
    monthHistoryCache = new Map();
    monthHistoryPromise = new Promise(resolve => {
        indexeddb.query('r', undefined, {
            like: `${renderKey}_`,
            success: (data) => {
                if (renderKey !== currentCalendarKey) {
                    resolve();
                    return;
                }

                const nextCache = new Map();

                data.forEach(d => {
                    nextCache.set(d.id, d);

                    const parts = d.id.split('_');
                    const monthDayId = `${parts[1]}_${parts[2]}`;
                    const targetTd = dayCells[+parts[2]];
                    if (!targetTd) return;

                    const checkedList = getCheckedForGuide(d);
                    if (checkedList.length > 0) {
                        const guideChked = guideChkedMap.get(monthDayId);
                        let clsNm = 'ing';
                        if (guideChked && isEqualArr(checkedList, guideChked)) clsNm = 'clear';
                        targetTd.classList.add(clsNm);
                    }

                    if (typeof d.memo === 'string' && d.memo.trim() !== '') targetTd.classList.add('has-memo');
                });

                monthHistoryCache = nextCache;
                monthHistoryKey = renderKey;
                resolve();
            },
            error: () => resolve()
        });
    });

    if (!setDate && dayCells[nowD]) {
        selectCalendarDay(calendarTarget, dayCells[nowD]);
    }
}

/* ==========================================================================
   탭 2: 전체 66권 성경 탐색 & 빠른 이동(Quick Jump)
   ========================================================================== */
const browseState = {
    mode: 'book',         //'book' | 'search'
    testament: 'all',     //'all' | 'old' | 'new'
    filter: '',
    selectedBookId: null,
    selectedChapter: null,
    pickVerseMode: false,
};

const CHOSUNG_LIST = [
    'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
    'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'
];

function getKoreanChosung(str) {
    let out = '';
    for (let i = 0; i < str.length; i++) {
        const code = str.charCodeAt(i);
        if (code >= 0xAC00 && code <= 0xD7A3) {
            out += CHOSUNG_LIST[Math.floor((code - 0xAC00) / 588)];
        } else {
            out += str[i];
        }
    }
    return out;
}

//완성형·초성(예: 'ㅅㅍ', 'ㅊㅅㄱ')·혼합 입력(예: '시ㅍ') 모두 지원
function matchKoreanBook(target, query) {
    if (!query) return true;
    const t = target.toLowerCase();
    const q = query.replace(/\s+/g, '').toLowerCase();
    if (!q) return true;
    if (t.includes(q)) return true;

    const tLen = t.length;
    const qLen = q.length;
    if (qLen > tLen) return false;

    for (let start = 0; start <= tLen - qLen; start++) {
        let ok = true;
        for (let j = 0; j < qLen; j++) {
            const qc = q[j];
            const tc = t[start + j];
            const qCode = qc.charCodeAt(0);
            if (qCode >= 0x3131 && qCode <= 0x314E) {
                if (getKoreanChosung(tc) !== qc) {
                    ok = false;
                    break;
                }
            } else if (tc !== qc) {
                ok = false;
                break;
            }
        }
        if (ok) return true;
    }
    return false;
}

const VERSE_SEARCH_PAGE_SIZE = 50;
const VERSE_SEARCH_SAMPLES = ['목자', '사랑은 오래', '두려워하지', '항상 기뻐하라'];
const verseSearchState = {
    query: '',
    tokens: [],
    version: 'han',
    results: [],
    renderedCount: 0,
    requestId: 0,
};

function getActiveBibleVersion() {
    return isApp ? (getStored('bibleVersion') || 'han') : 'han';
}

async function ensureAllBooksLoaded(version, onProgress) {
    const safeVersion = version === 'gae' && isApp ? 'gae' : 'han';
    const missing = [];
    for (let bookId = 1; bookId <= 66; bookId++) {
        if (!loadedBooks.has(`${safeVersion}_${bookId}`)) {
            missing.push(bookId);
        }
    }
    if (missing.length === 0) return;

    let done = 66 - missing.length;
    const CHUNK = 11;
    for (let i = 0; i < missing.length; i += CHUNK) {
        const batch = missing.slice(i, i + CHUNK);
        await Promise.all(batch.map(id => loadBook(id, safeVersion)));
        done += batch.length;
        if (typeof onProgress === 'function') onProgress(done, 66);
    }
}

function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function highlightVerseText(text, tokens) {
    const safe = escapeHtml(text);
    if (!tokens.length) return safe;
    const pattern = tokens
        .slice()
        .sort((a, b) => b.length - a.length)
        .map(t => escapeRegExp(escapeHtml(t)))
        .join('|');
    if (!pattern) return safe;
    return safe.replace(new RegExp(pattern, 'gi'), m => `<mark class="search-hit">${m}</mark>`);
}

function renderVerseSearchIdle() {
    const statusEl = document.getElementById('verseSearchStatus');
    const listEl = document.getElementById('verseSearchResults');
    const moreBtn = document.getElementById('verseSearchMoreBtn');
    if (!statusEl || !listEl || !moreBtn) return;

    const verLabel = getActiveBibleVersion() === 'gae' ? '개역개정' : '개역한글';
    statusEl.innerHTML = `<span>전체 66권 본문 검색</span><span>${verLabel}</span>`;
    listEl.innerHTML = `
        <div class="verse-search-guide">
            찾고 싶은 말씀의 단어나 구절을 입력해 보세요.<br/>띄어쓰기로 여러 단어를 함께 찾을 수도 있어요.
            <div class="verse-search-chips">
                ${VERSE_SEARCH_SAMPLES.map(s => `<button type="button" class="verse-search-chip" data-sample-query="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}
            </div>
        </div>
    `;
    moreBtn.classList.add('hidden');
}

function renderVerseSearchChunk(reset = false) {
    const listEl = document.getElementById('verseSearchResults');
    const moreBtn = document.getElementById('verseSearchMoreBtn');
    if (!listEl || !moreBtn) return;

    if (reset) {
        listEl.innerHTML = '';
        verseSearchState.renderedCount = 0;
    }

    const total = verseSearchState.results.length;
    if (total === 0) {
        listEl.innerHTML = '<div class="book-empty">일치하는 성경 구절이 없습니다.</div>';
        moreBtn.classList.add('hidden');
        return;
    }

    const start = verseSearchState.renderedCount;
    const end = Math.min(total, start + VERSE_SEARCH_PAGE_SIZE);
    const parts = [];

    for (let i = start; i < end; i++) {
        const hit = verseSearchState.results[i];
        const refLabel = `${formatChapterLabel(hit.bookId, hit.chapter)} ${hit.verseNo}절`;
        parts.push(
            `<button type="button" class="verse-search-item" data-book-id="${hit.bookId}" data-chapter="${hit.chapter}" data-verse="${hit.verseNo}">` +
            `<span class="verse-search-ref"><span>${escapeHtml(refLabel)}</span><span aria-hidden="true">›</span></span>` +
            `<span class="verse-search-text">${highlightVerseText(hit.text, verseSearchState.tokens)}</span>` +
            `</button>`
        );
    }

    listEl.insertAdjacentHTML('beforeend', parts.join(''));
    verseSearchState.renderedCount = end;

    if (end < total) {
        moreBtn.textContent = `더 보기 (${end.toLocaleString()} / ${total.toLocaleString()})`;
        moreBtn.classList.remove('hidden');
    } else {
        moreBtn.classList.add('hidden');
    }
}

async function runVerseSearch(rawQuery) {
    const query = (rawQuery ?? verseSearchState.query ?? '').trim();
    verseSearchState.query = query;

    const statusEl = document.getElementById('verseSearchStatus');
    const listEl = document.getElementById('verseSearchResults');
    const moreBtn = document.getElementById('verseSearchMoreBtn');
    if (!statusEl || !listEl || !moreBtn) return;

    if (!query) {
        verseSearchState.results = [];
        verseSearchState.tokens = [];
        renderVerseSearchIdle();
        return;
    }

    const tokens = [...new Set(query.split(/\s+/).filter(Boolean))];
    const lowerTokens = tokens.map(t => t.toLowerCase());
    const version = getActiveBibleVersion();
    const verLabel = version === 'gae' ? '개역개정' : '개역한글';
    const scopeLabel = browseState.testament === 'old' ? '구약 · ' : browseState.testament === 'new' ? '신약 · ' : '';

    const reqId = ++verseSearchState.requestId;
    verseSearchState.tokens = tokens;
    verseSearchState.version = version;

    moreBtn.classList.add('hidden');

    try {
        await ensureAllBooksLoaded(version, (done, total) => {
            if (reqId !== verseSearchState.requestId) return;
            statusEl.innerHTML = `<span>성경 본문 불러오는 중... <strong>${done}/${total}권</strong></span><span>${verLabel}</span>`;
        });
    } catch (err) {
        if (reqId !== verseSearchState.requestId) return;
        console.error('성경 본문 검색 로드 실패', err);
        statusEl.textContent = '본문을 불러오지 못했습니다.';
        listEl.innerHTML = '<div class="book-empty">네트워크 연결을 확인한 뒤 다시 시도해 주세요.</div>';
        return;
    }

    if (reqId !== verseSearchState.requestId) return;

    const targetMap = version === 'gae' ? bible2Map : bibleMap;
    const startBook = browseState.testament === 'new' ? 40 : 1;
    const endBook = browseState.testament === 'old' ? 39 : 66;
    const results = [];

    for (let bookId = startBook; bookId <= endBook; bookId++) {
        const meta = bibleMeta[bookId - 1];
        if (!meta) continue;
        const chCount = meta.chapters.length;
        for (let ch = 1; ch <= chCount; ch++) {
            const verses = targetMap[`${bookId}_${ch}`];
            if (!verses) continue;
            for (let vi = 0; vi < verses.length; vi++) {
                const v = verses[vi];
                const scriptText = v && v.BibleScript ? v.BibleScript : '';
                if (!scriptText) continue;
                const lowerText = scriptText.toLowerCase();
                let allMatch = true;
                for (let ti = 0; ti < lowerTokens.length; ti++) {
                    if (!lowerText.includes(lowerTokens[ti])) {
                        allMatch = false;
                        break;
                    }
                }
                if (allMatch) {
                    results.push({
                        bookId,
                        chapter: ch,
                        verseNo: v.VerseNo,
                        text: scriptText,
                    });
                }
            }
        }
    }

    verseSearchState.results = results;
    statusEl.innerHTML = `<span>${scopeLabel}<strong>${results.length.toLocaleString()}건</strong> 찾음</span><span>${verLabel}</span>`;
    renderVerseSearchChunk(true);
}

function setBrowseMode(mode) {
    browseState.mode = mode === 'search' ? 'search' : 'book';
    const isSearch = browseState.mode === 'search';

    document.querySelectorAll('.browse-mode-tab').forEach(btn => {
        const active = btn.dataset.browseMode === browseState.mode;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', String(active));
    });

    document.getElementById('bookSearchBox').classList.toggle('hidden', isSearch);
    document.getElementById('bibleBookList').classList.toggle('hidden', isSearch);
    document.getElementById('verseSearchForm').classList.toggle('hidden', !isSearch);
    document.getElementById('bibleSearchPanel').classList.toggle('hidden', !isSearch);

    if (isSearch) {
        if (!verseSearchState.query) {
            renderVerseSearchIdle();
        }
    } else {
        renderBibleBookList();
    }
}

const qjState = {
    step: 'book',         //'book' | 'chapter' | 'verse'
    bookId: 1,
    chapter: 1,
};

function getLastReadBible() {
    try {
        const raw = getStored('lastReadBible');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !parsed.bookId || !parsed.chapter) return null;
        return parsed;
    } catch {
        return null;
    }
}

function saveLastReadBible(bookId, chapter) {
    try {
        setStored('lastReadBible', JSON.stringify({ bookId, chapter }));
    } catch { }
    updateContinueReadingCard();
    if (bibleMeta.length) renderBibleBookList();
}

function updateContinueReadingCard() {
    const card = document.getElementById('continueReadingCard');
    const title = document.getElementById('continueReadingTitle');
    if (!card || !title) return;

    const last = getLastReadBible();
    if (!last || !bookName[last.bookId - 1]) {
        card.classList.add('hidden');
        return;
    }

    title.textContent = formatChapterLabel(last.bookId, last.chapter);
    card.dataset.bookId = last.bookId;
    card.dataset.chapter = last.chapter;
    card.classList.remove('hidden');
}

function renderBibleBookList() {
    const container = document.getElementById('bibleBookList');
    if (!container) return;

    const lastRead = getLastReadBible();
    const recentBookId = lastRead ? lastRead.bookId : -1;
    const keyword = browseState.filter.trim();

    const parts = [];
    const showDividers = browseState.testament === 'all' && !keyword;
    let addedOldDivider = false;
    let addedNewDivider = false;
    let count = 0;

    for (let i = 0; i < bibleMeta.length; i++) {
        const bookId = i + 1;
        const isOld = bookId <= 39;

        if (browseState.testament === 'old' && !isOld) continue;
        if (browseState.testament === 'new' && isOld) continue;

        const name = bookName[i];
        const shortName = bookMnName[i];

        if (keyword && !matchKoreanBook(name, keyword) && !matchKoreanBook(shortName, keyword)) {
            continue;
        }

        if (showDividers) {
            if (isOld && !addedOldDivider) {
                parts.push('<div class="book-section-divider">구약 성경 · 39권</div>');
                addedOldDivider = true;
            } else if (!isOld && !addedNewDivider) {
                parts.push('<div class="book-section-divider">신약 성경 · 27권</div>');
                addedNewDivider = true;
            }
        }

        const chapterCount = bibleMeta[i].chapters.length;
        const unit = getChapterUnit(bookId);
        const recentCls = bookId === recentBookId ? ' is-recent' : '';

        parts.push(
            `<button type="button" class="book-card${recentCls}" data-book-id="${bookId}">` +
            `<span class="book-card-name">${escapeHtml(name)}</span>` +
            `<span class="book-card-meta">${chapterCount}${unit}</span>` +
            `</button>`
        );
        count++;
    }

    if (!count) {
        container.innerHTML = '<div class="book-empty">일치하는 성경 권이 없습니다.</div>';
        return;
    }

    container.innerHTML = parts.join('');
}

function openBookChapterPanel(bookId) {
    browseState.selectedBookId = bookId;
    browseState.selectedChapter = null;

    const meta = bibleMeta[bookId - 1];
    if (!meta) return;

    const unit = getChapterUnit(bookId);
    document.getElementById('selectedBookTitle').textContent = bookName[bookId - 1];
    document.getElementById('selectedBookMeta').textContent = `${meta.chapters.length}${unit}`;

    const chapterStepBtn = document.getElementById('chapterStepBtn');
    const verseStepBtn = document.getElementById('verseStepBtn');
    chapterStepBtn.classList.toggle('active', !browseState.pickVerseMode);
    verseStepBtn.classList.remove('hidden');
    verseStepBtn.classList.toggle('active', browseState.pickVerseMode);

    document.getElementById('bibleVerseSection').classList.add('hidden');
    const chapterGrid = document.getElementById('bibleChapterGrid');
    chapterGrid.classList.remove('hidden');

    const lastRead = getLastReadBible();
    const activeChapter = (lastRead && lastRead.bookId === bookId) ? lastRead.chapter : -1;

    const tiles = [];
    for (let ch = 1; ch <= meta.chapters.length; ch++) {
        const cls = ch === activeChapter ? ' active' : '';
        tiles.push(`<button type="button" class="num-tile${cls}" data-chapter="${ch}">${ch}</button>`);
    }
    chapterGrid.innerHTML = tiles.join('');

    document.getElementById('bibleBookPanel').classList.add('hidden');
    document.getElementById('bibleChapterPanel').classList.remove('hidden');
}

function renderBrowseVerseGrid(bookId, chapter) {
    const meta = bibleMeta[bookId - 1];
    const verseCount = (meta && meta.chapters[chapter - 1]) || 0;
    browseState.selectedChapter = chapter;

    const unit = getChapterUnit(bookId);
    document.getElementById('selectedChapterLabel').textContent = `${bookName[bookId - 1]} ${chapter}${unit}`;

    const verseGrid = document.getElementById('bibleVerseGrid');
    const tiles = [];
    for (let v = 1; v <= verseCount; v++) {
        tiles.push(`<button type="button" class="num-tile" data-verse="${v}">${v}</button>`);
    }
    verseGrid.innerHTML = tiles.join('');

    document.getElementById('bibleChapterGrid').classList.add('hidden');
    document.getElementById('bibleVerseSection').classList.remove('hidden');
}

function initBibleBrowser() {
    updateContinueReadingCard();
    renderBibleBookList();

    document.getElementById('continueReadingCard').addEventListener('click', e => {
        const card = e.currentTarget;
        const bookId = +card.dataset.bookId;
        const chapter = +card.dataset.chapter;
        if (!bookId || !chapter) return;

        openBibleChapter({ mode: 'bible', bookId, chapter });
    });

    document.querySelector('.browse-mode-tabs').addEventListener('click', e => {
        const tab = e.target.closest('.browse-mode-tab');
        if (!tab) return;
        setBrowseMode(tab.dataset.browseMode);
        if (browseState.mode === 'search') {
            document.getElementById('verseSearchInput').focus();
        }
    });

    document.querySelector('.testament-tabs').addEventListener('click', e => {
        const tab = e.target.closest('.testament-tab');
        if (!tab) return;

        browseState.testament = tab.dataset.testament;
        document.querySelectorAll('.testament-tab').forEach(btn => {
            const active = btn === tab;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-selected', String(active));
        });
        if (browseState.mode === 'search') {
            if (verseSearchState.query) runVerseSearch(verseSearchState.query);
            else renderVerseSearchIdle();
        } else {
            renderBibleBookList();
        }
    });

    document.getElementById('bookFilterInput').addEventListener('input', e => {
        browseState.filter = e.target.value;
        renderBibleBookList();
    });

    const verseSearchInput = document.getElementById('verseSearchInput');
    const verseSearchClearBtn = document.getElementById('verseSearchClearBtn');

    verseSearchInput.addEventListener('input', e => {
        const hasVal = e.target.value.length > 0;
        verseSearchClearBtn.classList.toggle('hidden', !hasVal);
        if (!e.target.value.trim() && verseSearchState.query) {
            runVerseSearch('');
        }
    });

    verseSearchClearBtn.addEventListener('click', () => {
        verseSearchInput.value = '';
        verseSearchClearBtn.classList.add('hidden');
        runVerseSearch('');
        verseSearchInput.focus();
    });

    document.getElementById('verseSearchForm').addEventListener('submit', e => {
        e.preventDefault();
        const q = verseSearchInput.value.trim();
        if (!q) {
            showToast('검색할 단어나 구절을 입력해 주세요.');
            verseSearchInput.focus();
            return;
        }
        verseSearchInput.blur();
        runVerseSearch(q);
    });

    document.getElementById('verseSearchResults').addEventListener('click', e => {
        const chip = e.target.closest('[data-sample-query]');
        if (chip) {
            const sample = chip.dataset.sampleQuery;
            verseSearchInput.value = sample;
            verseSearchClearBtn.classList.remove('hidden');
            runVerseSearch(sample);
            return;
        }

        const item = e.target.closest('.verse-search-item');
        if (!item) return;
        openBibleChapter({
            mode: 'bible',
            bookId: +item.dataset.bookId,
            chapter: +item.dataset.chapter,
            focusVerse: +item.dataset.verse
        });
    });

    document.getElementById('verseSearchMoreBtn').addEventListener('click', () => {
        renderVerseSearchChunk(false);
    });

    document.getElementById('bibleBookList').addEventListener('click', e => {
        const btn = e.target.closest('[data-book-id]');
        if (!btn) return;
        openBookChapterPanel(+btn.dataset.bookId);
    });

    document.getElementById('backToBookListBtn').addEventListener('click', () => {
        document.getElementById('bibleChapterPanel').classList.add('hidden');
        document.getElementById('bibleBookPanel').classList.remove('hidden');
    });

    document.getElementById('chapterStepBtn').addEventListener('click', () => {
        browseState.pickVerseMode = false;
        document.getElementById('chapterStepBtn').classList.add('active');
        document.getElementById('verseStepBtn').classList.remove('active');
        document.getElementById('bibleVerseSection').classList.add('hidden');
        document.getElementById('bibleChapterGrid').classList.remove('hidden');
    });

    document.getElementById('verseStepBtn').addEventListener('click', () => {
        browseState.pickVerseMode = true;
        document.getElementById('verseStepBtn').classList.add('active');
        document.getElementById('chapterStepBtn').classList.remove('active');
        document.getElementById('bibleVerseSection').classList.add('hidden');
        document.getElementById('bibleChapterGrid').classList.remove('hidden');
        showToast('장을 고르면 바로 이동할 절을 선택할 수 있어요.');
    });

    document.getElementById('bibleChapterGrid').addEventListener('click', e => {
        const tile = e.target.closest('[data-chapter]');
        if (!tile || !browseState.selectedBookId) return;

        const chapter = +tile.dataset.chapter;
        if (browseState.pickVerseMode) {
            renderBrowseVerseGrid(browseState.selectedBookId, chapter);
        } else {
            openBibleChapter({
                mode: 'bible',
                bookId: browseState.selectedBookId,
                chapter
            });
        }
    });

    document.getElementById('openFullChapterBtn').addEventListener('click', () => {
        if (!browseState.selectedBookId || !browseState.selectedChapter) return;
        openBibleChapter({
            mode: 'bible',
            bookId: browseState.selectedBookId,
            chapter: browseState.selectedChapter
        });
    });

    document.getElementById('bibleVerseGrid').addEventListener('click', e => {
        const tile = e.target.closest('[data-verse]');
        if (!tile || !browseState.selectedBookId || !browseState.selectedChapter) return;

        openBibleChapter({
            mode: 'bible',
            bookId: browseState.selectedBookId,
            chapter: browseState.selectedChapter,
            focusVerse: +tile.dataset.verse
        });
    });

    //본문 화면 상단 제목 클릭 -> 빠른 권/장/절 이동 시트
    DOM.bibleNameBtn.addEventListener('click', () => {
        if (readerState.mode !== 'bible') return;
        openQuickJump(readerState.bookId, readerState.chapter);
    });

    //이전 장 / 다음 장 이동 (일반 성경 + 매일성경 중간 끝 장 하단 공용)
    document.getElementById('prevChapterBtn').addEventListener('click', () => {
        if (readerState.mode !== 'bible') {
            navigateDailyChapter(-1);
            return;
        }
        const prev = getAdjacentChapter(readerState.bookId, readerState.chapter, -1);
        if (!prev) return;
        openBibleChapter({
            mode: 'bible',
            bookId: prev.bookId,
            chapter: prev.chapter,
            replaceHistory: true
        });
    });

    document.getElementById('nextChapterBtn').addEventListener('click', () => {
        if (readerState.mode !== 'bible') {
            navigateDailyChapter(1);
            return;
        }
        const next = getAdjacentChapter(readerState.bookId, readerState.chapter, 1);
        if (!next) return;
        openBibleChapter({
            mode: 'bible',
            bookId: next.bookId,
            chapter: next.chapter,
            replaceHistory: true
        });
    });

    initQuickJumpSheet();
}

function getAdjacentChapter(bookId, chapter, delta) {
    if (!bibleMeta.length) return null;

    if (delta < 0) {
        if (chapter > 1) return { bookId, chapter: chapter - 1 };
        if (bookId > 1) {
            const prevBookId = bookId - 1;
            return { bookId: prevBookId, chapter: bibleMeta[prevBookId - 1].chapters.length };
        }
        return null;
    } else {
        const maxCh = bibleMeta[bookId - 1].chapters.length;
        if (chapter < maxCh) return { bookId, chapter: chapter + 1 };
        if (bookId < bibleMeta.length) {
            return { bookId: bookId + 1, chapter: 1 };
        }
        return null;
    }
}

function updateChapterNavUI(bookId, chapter) {
    const prevBtn = document.getElementById('prevChapterBtn');
    const nextBtn = document.getElementById('nextChapterBtn');
    const prevLabel = document.getElementById('prevChapterLabel');
    const nextLabel = document.getElementById('nextChapterLabel');

    const prev = getAdjacentChapter(bookId, chapter, -1);
    const next = getAdjacentChapter(bookId, chapter, 1);

    prevBtn.disabled = !prev;
    prevLabel.textContent = prev ? formatChapterLabel(prev.bookId, prev.chapter) : '처음 장';

    nextBtn.disabled = !next;
    nextLabel.textContent = next ? formatChapterLabel(next.bookId, next.chapter) : '마지막 장';
}

/* 빠른 이동(Quick Jump) 시트 */
function renderQuickJumpStep(step) {
    qjState.step = step;

    document.querySelectorAll('.qj-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.qjStep === step);
    });

    const bookGrid = document.getElementById('qjBookGrid');
    const chapterGrid = document.getElementById('qjChapterGrid');
    const verseGrid = document.getElementById('qjVerseGrid');

    bookGrid.classList.toggle('hidden', step !== 'book');
    chapterGrid.classList.toggle('hidden', step !== 'chapter');
    verseGrid.classList.toggle('hidden', step !== 'verse');

    document.getElementById('quickJumpTitle').textContent =
        step === 'book'
            ? '성경 이동'
            : step === 'chapter'
                ? `${bookName[qjState.bookId - 1]} · 장 선택`
                : `${formatChapterLabel(qjState.bookId, qjState.chapter)} · 절 이동`;

    if (step === 'book') {
        const parts = [];
        for (let i = 0; i < bibleMeta.length; i++) {
            const id = i + 1;
            const cls = id === qjState.bookId ? ' active' : '';
            parts.push(`<button type="button" class="qj-book-btn${cls}" data-qj-book="${id}">${escapeHtml(bookName[i])}</button>`);
        }
        bookGrid.innerHTML = parts.join('');
    } else if (step === 'chapter') {
        const maxCh = bibleMeta[qjState.bookId - 1].chapters.length;
        const parts = [];
        for (let ch = 1; ch <= maxCh; ch++) {
            const cls = ch === qjState.chapter ? ' active' : '';
            parts.push(`<button type="button" class="num-tile${cls}" data-qj-chapter="${ch}">${ch}</button>`);
        }
        chapterGrid.innerHTML = parts.join('');
    } else {
        const maxV = bibleMeta[qjState.bookId - 1].chapters[qjState.chapter - 1] || 0;
        const parts = [];
        for (let v = 1; v <= maxV; v++) {
            parts.push(`<button type="button" class="num-tile" data-qj-verse="${v}">${v}</button>`);
        }
        verseGrid.innerHTML = parts.join('');
    }
}

function openQuickJump(bookId, chapter) {
    qjState.bookId = bookId;
    qjState.chapter = chapter;
    openPopup('quickJumpPopup', () => {
        renderQuickJumpStep('chapter');
    });
}

function initQuickJumpSheet() {
    document.querySelector('.quick-jump-tabs').addEventListener('click', e => {
        const tab = e.target.closest('.qj-tab');
        if (!tab) return;
        renderQuickJumpStep(tab.dataset.qjStep);
    });

    document.getElementById('qjBookGrid').addEventListener('click', e => {
        const btn = e.target.closest('[data-qj-book]');
        if (!btn) return;
        qjState.bookId = +btn.dataset.qjBook;
        qjState.chapter = 1;
        renderQuickJumpStep('chapter');
    });

    document.getElementById('qjChapterGrid').addEventListener('click', e => {
        const btn = e.target.closest('[data-qj-chapter]');
        if (!btn) return;
        qjState.chapter = +btn.dataset.qjChapter;
        const targetBookId = qjState.bookId;
        const targetChapter = qjState.chapter;
        closeOverlayViaHistory(() => {
            openBibleChapter({
                mode: 'bible',
                bookId: targetBookId,
                chapter: targetChapter,
                replaceHistory: true
            });
        });
    });

    document.getElementById('qjVerseGrid').addEventListener('click', e => {
        const btn = e.target.closest('[data-qj-verse]');
        if (!btn) return;
        const verse = +btn.dataset.qjVerse;
        const targetBookId = qjState.bookId;
        const targetChapter = qjState.chapter;
        closeOverlayViaHistory(() => {
            openBibleChapter({
                mode: 'bible',
                bookId: targetBookId,
                chapter: targetChapter,
                focusVerse: verse,
                replaceHistory: true
            });
        });
    });
}

/* ==========================================================================
   공용 성경 본문 열기 (매일성경 & 전체 성경 공용 — 형광펜·구절메모·동행 완벽 연동)
   ========================================================================== */
function getAllJournalMemos() {
    if (allJournalCache) return Promise.resolve(allJournalCache);

    return new Promise(resolve => {
        indexeddb.query('r', null, {
            all: true,
            success: (records) => {
                const withMemo = (records || []).filter(r => r && r.memo && r.memo.trim() !== '');
                allJournalCache = withMemo;
                resolve(withMemo);
            },
            error: () => resolve([])
        });
    });
}

function loadLinkedJournals(chapterKey, requestId) {
    const section = DOM.linkedJournalSection;
    const listEl = DOM.linkedJournalList;
    const countEl = DOM.linkedJournalCount;

    section.classList.add('hidden');
    listEl.innerHTML = '';

    const mdList = chapterToMccheyneDays.get(chapterKey);
    if (!mdList || !mdList.length) return;

    const mdSet = new Set(mdList);

    getAllJournalMemos().then(records => {
        if (requestId !== currentBibleRequestId) return;

        const matched = records
            .filter(r => {
                const parts = String(r.id).split('_');
                if (parts.length !== 3) return false;
                return mdSet.has(`${parts[1]}_${parts[2]}`);
            })
            .sort((a, b) => {
                const [ay, am, ad] = a.id.split('_').map(Number);
                const [by, bm, bd] = b.id.split('_').map(Number);
                return (by - ay) || (bm - am) || (bd - ad);
            });

        if (!matched.length) return;

        const frag = document.createDocumentFragment();
        matched.forEach(item => {
            const li = document.createElement('li');
            const dateDiv = document.createElement('div');
            dateDiv.className = 'linked-journal-date';
            dateDiv.textContent = `${item.id.replaceAll('_', '.')} 동행 기록`;

            const textP = document.createElement('p');
            textP.className = 'linked-journal-text';
            textP.textContent = item.memo;

            li.appendChild(dateDiv);
            li.appendChild(textP);
            frag.appendChild(li);
        });

        listEl.replaceChildren(frag);
        countEl.textContent = `${matched.length}건`;
        section.classList.remove('hidden');
    });
}

async function openBibleChapter({
    mode = 'bible',
    bookId,
    chapter,
    verseFrom = null,
    verseTo = null,
    focusVerse = null,
    targetInput = null,
    readingCode = null,
    replaceHistory = false,
}) {
    const bibleVersion = isApp ? (getStored('bibleVersion') || 'han') : 'han';
    const bookCacheKey = `${bibleVersion}_${bookId}`;
    const requestId = ++currentBibleRequestId;

    if (!loadedBooks.has(bookCacheKey)) DOM.loadingLayer.classList.add('active');

    try {
        await loadBook(bookId, bibleVersion);
    } catch (err) {
        console.error(err);
        alert('본문을 불러오지 못했습니다.\n네트워크 상태를 확인한 뒤 다시 시도해주세요.');
        return;
    } finally {
        DOM.loadingLayer.classList.remove('active');
    }

    if (requestId !== currentBibleRequestId) return;

    readerState = { mode, bookId, chapter, verseFrom, verseTo };

    const isAlreadyOnBiblePage = !document.getElementById('biblePage').classList.contains('hidden');
    if (isAlreadyOnBiblePage && replaceHistory) {
        tts.stopTTS();
        selectControl.closeAllPopup();
        bibleScriptTag.querySelectorAll('[data-selected="true"]').forEach(el => el.removeAttribute('data-selected'));
    } else {
        openPage('biblePage', undefined, replaceHistory);
    }

    //bibleScriptTag.innerHTML 교체 전에 readToggleWrapper를 항상 기본 위치로 복원해 유실 방지
    if (DOM.readToggleWrapper && DOM.chapterNavWrapper && DOM.readToggleWrapper.parentElement !== DOM.chapterNavWrapper.parentElement) {
        DOM.chapterNavWrapper.parentElement.insertBefore(DOM.readToggleWrapper, DOM.chapterNavWrapper);
    }
    DOM.readToggleWrapper.classList.remove('is-inline-range-end');

    //모드별 UI 분기
    const isBibleMode = mode === 'bible';
    DOM.bibleNameBtn.classList.toggle('static-title', !isBibleMode);
    DOM.readToggleWrapper.classList.toggle('hidden', isBibleMode);
    DOM.chapterNavWrapper.classList.toggle('hidden', !isBibleMode);

    const biblePageChk = document.querySelector('#readToggleWrapper input');
    const readToggleCard = document.getElementById('readToggleCard');
    const dailyOriginBtn = document.getElementById('dailyOriginBtn');

    if (!isBibleMode) {
        updateDailyChapterNavUI(bookId, chapter);
        if (targetInput) {
            readToggleCard.classList.remove('hidden');
            dailyOriginBtn.classList.add('hidden');
            biblePageChk.checked = targetInput.checked;
            biblePageChk.onchange = e => {
                targetInput.checked = e.currentTarget.checked;
                targetInput.dispatchEvent(new Event('change'));
            };
        } else {
            readToggleCard.classList.add('hidden');
            biblePageChk.onchange = null;
            if (dailyOriginReading) {
                dailyOriginBtn.textContent = `${bookMnName[dailyOriginReading.bookId - 1]} ${dailyOriginReading.chapter}${getChapterUnit(dailyOriginReading.bookId)}으로`;
                dailyOriginBtn.classList.remove('hidden');
            } else {
                dailyOriginBtn.classList.add('hidden');
            }
        }
    } else {
        biblePageChk.onchange = null;
    }

    if (isBibleMode) {
        saveLastReadBible(bookId, chapter);
        updateChapterNavUI(bookId, chapter);
    }

    const activeBibleMap = bibleVersion === 'han' ? bibleMap : bible2Map;
    const chapterVerses = activeBibleMap[`${bookId}_${chapter}`] || [];
    const isAssignedDaily = !isBibleMode && Boolean(targetInput);
    const isPartialRange = (
        isAssignedDaily &&
        verseFrom !== null &&
        verseTo !== null &&
        chapterVerses.some(bs => bs.VerseNo < verseFrom || bs.VerseNo > verseTo)
    );

    bibleName.textContent = readingCode ? parseBook(readingCode)[0] : formatChapterLabel(bookId, chapter);
    bibleName.dataset.mnName = `${bookMnName[bookId - 1]}${chapter}`;

    if (DOM.biblePageMain) DOM.biblePageMain.scrollTop = 0;

    tts.initData();

    //맥체인과 전체 성경이 항상 동일한 표준 키(`${bookId}b${chapter}:${VerseNo}`)를 공유한다.
    //따라서 맥체인에서 칠한 형광펜과 구절 메모가 전체 성경에서도 100% 동일하게 표시된다.
    const chapterKey = `${bookId}b${chapter}`;
    const htmlParts = [];
    let firstRangeVerseNo = null;
    let lastRangeVerseNo = null;

    if (isAssignedDaily && chapterVerses.length) {
        if (isPartialRange) {
            for (let i = 0; i < chapterVerses.length; i++) {
                const vNo = chapterVerses[i].VerseNo;
                if (verseFrom <= vNo && vNo <= verseTo) {
                    if (firstRangeVerseNo === null) firstRangeVerseNo = vNo;
                    lastRangeVerseNo = vNo;
                }
            }
        } else {
            firstRangeVerseNo = chapterVerses[0].VerseNo;
            lastRangeVerseNo = chapterVerses[chapterVerses.length - 1].VerseNo;
        }
    }

    const rangeLabel = (firstRangeVerseNo !== null && lastRangeVerseNo !== null)
        ? (firstRangeVerseNo === lastRangeVerseNo ? `${firstRangeVerseNo}절` : `${firstRangeVerseNo}~${lastRangeVerseNo}절`)
        : '';

    for (let idx = 0; idx < chapterVerses.length; idx++) {
        const dd = chapterVerses[idx];
        const bibleCode = `${chapterKey}:${dd.VerseNo}`;
        const omittedAttr = dd.Omitted ? ' data-omitted="true"' : '';
        const sameAsAttr = dd.SameAs ? ` data-same-as="${dd.SameAs}"` : '';
        const verseLabel = dd.VerseLabel || dd.VerseNo;
        const isInRange = isPartialRange ? (verseFrom <= dd.VerseNo && dd.VerseNo <= verseTo) : true;
        const rangeCls = isAssignedDaily ? (isInRange ? ' class="verse-in-range"' : ' class="verse-out-of-range"') : '';

        if (isAssignedDaily && dd.VerseNo === firstRangeVerseNo) {
            htmlParts.push(
                `<div class="reading-range-banner start" data-range-start="true">오늘 말씀 · ${rangeLabel}</div>`
            );
        }

        htmlParts.push(
            `<div${rangeCls} data-verse-no="${dd.VerseNo}" data-idx="${idx}" data-bible-code="${bibleCode}"${omittedAttr}${sameAsAttr}>` +
            `<div class="verse-wrapper" data-id="verseWrapper">` +
            `<div class="verse-top-wrapper" data-id="verseTopWrapper">` +
            `<div class="verse-no">${escapeHtml(verseLabel)}</div>` +
            `</div>` +
            `<div data-id="bibleScript"><span>${escapeHtml(dd.BibleScript)}</span></div>` +
            `</div>` +
            `</div>`
        );

        if (isAssignedDaily && dd.VerseNo === lastRangeVerseNo) {
            htmlParts.push(
                `<div class="reading-range-banner end" data-range-end="true">여기까지 오늘 말씀</div>`
            );
        }

        if (!dd.Omitted && isInRange) tts.addVerse(dd.VerseNo, dd.BibleScript);
    }

    bibleScriptTag.innerHTML = htmlParts.join('');

    //중간에서 끝나는 부분 절 분량(뒤에 남은 절이 있음):
    //끝절 바로 아래에는 [읽음 완료]만 배치하고, 이전 장·다음 장 버튼은 장의 가장 아래(#chapterNavWrapper)에 표시한다.
    const hasTrailingVerses = isPartialRange && chapterVerses.some(bs => bs.VerseNo > verseTo);
    if (hasTrailingVerses && !isBibleMode) {
        const rangeEndEl = bibleScriptTag.querySelector('[data-range-end="true"]');
        if (rangeEndEl) {
            rangeEndEl.insertAdjacentElement('afterend', DOM.readToggleWrapper);
            DOM.readToggleWrapper.classList.add('is-inline-range-end');
            updateChapterNavUI(bookId, chapter);
            DOM.chapterNavWrapper.classList.remove('hidden');
        }
    }

    selectControl.scripts = bibleScriptTag.querySelectorAll('[data-verse-no]');
    selectControl.init();

    if (tts.preparedUtterances.length) {
        (DOM.voiceBtn || document.getElementById('voiceBtn')).dataset.status = 'normal';
    }

    //특정 절로 바로 이동한 경우 해당 절로 스크롤하고 부드럽게 강조한다
    if (focusVerse !== null) {
        const targetVerseEl = bibleScriptTag.querySelector(`[data-verse-no="${focusVerse}"]`);
        if (targetVerseEl) {
            requestAnimationFrame(() => {
                targetVerseEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
                targetVerseEl.classList.add('verse-focus-flash');
                setTimeout(() => targetVerseEl.classList.remove('verse-focus-flash'), 1900);
            });
        }
    } else if (isPartialRange && firstRangeVerseNo !== null && firstRangeVerseNo > 1) {
        const rangeStartEl = bibleScriptTag.querySelector('[data-range-start="true"]');
        if (rangeStartEl) {
            requestAnimationFrame(() => {
                rangeStartEl.scrollIntoView({ behavior: 'auto', block: 'start' });
            });
        }
    }

    //방금 그린 절을 표준 키로 색인해 DB 조회 결과를 O(1)로 반영
    const verseElMap = new Map();
    selectControl.scripts.forEach(el => verseElMap.set(el.dataset.bibleCode, el));

    versedb.query('r', undefined, {
        like: `${chapterKey}:`,
        success: (verseData) => {
            if (requestId !== currentBibleRequestId) return;

            verseData.forEach((dd) => {
                const canonicalId = typeof normalizeVerseId === 'function' ? normalizeVerseId(dd.id) : dd.id;
                const verseEl = verseElMap.get(canonicalId);
                if (!verseEl) return;

                if (dd.color && dd.color !== 'none') {
                    const target = verseEl.querySelector('[data-id="bibleScript"] > span');
                    if (target) target.dataset.color = dd.color;
                }

                if (dd.memos && dd.memos.length) {
                    const wrapper = verseEl.querySelector('[data-id="verseWrapper"]');
                    let targetUl = wrapper.querySelector('ul');
                    if (!targetUl) {
                        targetUl = document.createElement('ul');
                        targetUl.classList.add('hidden');
                        wrapper.append(targetUl);
                    } else {
                        targetUl.innerHTML = '';
                    }

                    createMemoToggleBtn(wrapper.querySelector('[data-id="verseTopWrapper"]'), dd.memos.length);
                    for (let i = dd.memos.length - 1; i >= 0; i--) {
                        createMemo(targetUl, dd.memos[i]);
                    }
                }
            });
        }
    });

    //해당 장이 포함된 맥체인 날짜에 남긴 '동행' 기록이 있으면 본문 하단에 함께 연결해 보여준다
    loadLinkedJournals(chapterKey, requestId);
}

const selectControl = new SelectControl();

function copyTextToClipboard(txt) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(txt).catch(() => fallbackCopyText(txt));
    }
    return fallbackCopyText(txt);
}

function fallbackCopyText(txt) {
    return new Promise((resolve, reject) => {
        const ta = document.createElement('textarea');
        ta.value = txt;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        let ok = false;
        try {
            ok = document.execCommand('copy');
        } catch {
            ok = false;
        }
        ta.remove();
        if (ok) resolve();
        else reject(new Error('copy failed'));
    });
}

function bibleTemplate(d, org) {
    const li = document.createElement('li');
    const orgAttr = org !== undefined ? ` data-org="${escapeHtml(org)}"` : '';
    li.innerHTML = `
        <div>
            <label class="checkbox1">
                <input type="checkbox" name="chkRead" value="${escapeHtml(d)}" data-id="chkRead"${orgAttr} />
                <span></span>
                <strong class="bible-range">${escapeHtml(parseBook(d)[0] || '')}</strong>
            </label>
            <button type="button" class="flex-center" data-read-code="${escapeHtml(d)}">읽기</button>
        </div>
    `;
    return li;
}

// #bibleList 체크박스/읽기 버튼 이벤트 위임(날짜 전환마다 개별 리스너 생성 방지)
document.getElementById('bibleSection').addEventListener('change', e => {
    const input = e.target.closest('#bibleList input[data-id="chkRead"]');
    if (!input) return;

    const bibleList = document.getElementById('bibleList');
    const thisDate = bibleList.dataset.date;
    if (!thisDate) return;

    let isAllChked = true;
    let chkedCnt = 0;

    const inputs = bibleList.querySelectorAll('input[data-id="chkRead"]');
    const chkedData = [];

    inputs.forEach(inp => {
        if (!inp.checked) {
            isAllChked = false;
        } else {
            chkedData.push(inp.value);
            chkedCnt++;
        }
    });

    const targetTd = getCalendarCell(thisDate);
    if (targetTd) {
        targetTd.classList.remove('clear', 'ing');
        if (chkedCnt === inputs.length) {
            targetTd.classList.add('clear');
        } else if (chkedCnt > 0) {
            targetTd.classList.add('ing');
        }
    }

    (DOM.allChker || document.getElementById('allChker')).checked = isAllChked;
    saveCheckedForCurrentGuide(thisDate, chkedData);
});

let dailyOriginReading = null;

function parseDailyReadBtn(btn) {
    const d = btn.dataset.readCode;
    const targetInput = btn.closest('li').querySelector('input[data-id="chkRead"]');
    const parseData = d.split('b');
    const bookId = +parseData[0];
    const ranged2 = parseData[1].split(':');

    let chapter;
    let verseFrom = null;
    let verseTo = null;

    if (ranged2.length === 2) {
        chapter = +ranged2[0];
        const verseRange = ranged2[1].split('~');
        verseFrom = +verseRange[0];
        verseTo = +verseRange[1];
    } else {
        chapter = +parseData[1];
    }

    return { bookId, chapter, verseFrom, verseTo, targetInput, readingCode: d };
}

function findDailyReadingForChapter(bookId, chapter) {
    const btns = document.querySelectorAll('#bibleList button[data-read-code]');
    for (let i = 0; i < btns.length; i++) {
        const parsed = parseDailyReadBtn(btns[i]);
        if (parsed.bookId === bookId && parsed.chapter === chapter) {
            return parsed;
        }
    }
    return null;
}

function formatShortChapterLabel(bookId, chapter) {
    return `${bookMnName[bookId - 1]} ${chapter}${getChapterUnit(bookId)}`;
}

function updateDailyChapterNavUI(bookId, chapter) {
    const prevBtn = document.getElementById('dailyPrevBtn');
    const nextBtn = document.getElementById('dailyNextBtn');
    const prevLabel = document.getElementById('dailyPrevLabel');
    const nextLabel = document.getElementById('dailyNextLabel');
    if (!prevBtn || !nextBtn) return;

    const prev = getAdjacentChapter(bookId, chapter, -1);
    const next = getAdjacentChapter(bookId, chapter, 1);
    prevBtn.disabled = !prev;
    nextBtn.disabled = !next;

    if (prevLabel) prevLabel.textContent = prev ? formatShortChapterLabel(prev.bookId, prev.chapter) : '처음 장';
    if (nextLabel) nextLabel.textContent = next ? formatShortChapterLabel(next.bookId, next.chapter) : '마지막 장';

    prevBtn.title = prev ? `이전 장: ${formatChapterLabel(prev.bookId, prev.chapter)}` : '성경의 첫 장입니다';
    nextBtn.title = next ? `다음 장: ${formatChapterLabel(next.bookId, next.chapter)}` : '성경의 마지막 장입니다';
}

function navigateDailyChapter(delta) {
    const adj = getAdjacentChapter(readerState.bookId, readerState.chapter, delta);
    if (!adj) return;

    //이동한 장이 오늘 읽기 목록에도 포함되어 있으면 해당 체크박스·절 범위를 자동 연동한다
    const matchedDaily = findDailyReadingForChapter(adj.bookId, adj.chapter);
    if (matchedDaily) {
        openBibleChapter({
            mode: 'mccheyne',
            ...matchedDaily,
            replaceHistory: true,
        });
    } else {
        openBibleChapter({
            mode: 'mccheyne',
            bookId: adj.bookId,
            chapter: adj.chapter,
            verseFrom: null,
            verseTo: null,
            targetInput: null,
            readingCode: null,
            replaceHistory: true,
        });
    }
}

document.getElementById('bibleSection').addEventListener('click', e => {
    const btn = e.target.closest('#bibleList button[data-read-code]');
    if (!btn) return;
    const item = parseDailyReadBtn(btn);
    dailyOriginReading = item;
    openBibleChapter({
        mode: 'mccheyne',
        ...item,
        replaceHistory: false,
    });
});

document.getElementById('dailyPrevBtn').addEventListener('click', () => {
    navigateDailyChapter(-1);
});

document.getElementById('dailyNextBtn').addEventListener('click', () => {
    navigateDailyChapter(1);
});

document.getElementById('dailyOriginBtn').addEventListener('click', () => {
    if (!dailyOriginReading) return;
    openBibleChapter({
        mode: 'mccheyne',
        ...dailyOriginReading,
        replaceHistory: true,
    });
});

/* ==========================================================================
   구절 선택 · 형광펜 · 구절 메모 · 복사 컨트롤러
   ========================================================================== */
function SelectControl() {
    const $t = this;
    $t.currDir = 0;   //0: 앞, 1: 뒤
    $t.scripts = null;
    $t.selectedPopup = document.getElementById('selectedPopup');
    $t.configWrapper = document.getElementById('configWrapper');
    $t.colorPopup = document.getElementById('colorPopup');
    $t.verseMemoPopup = document.getElementById('verseMemoPopup');
    $t.memoTextarea = $t.verseMemoPopup.querySelector('textarea');

    $t.handle = (idx) => {
        if (idx === undefined) {
            bibleScriptTag.querySelectorAll('[data-selected="true"]').forEach(el => {
                el.removeAttribute('data-selected');
            });

            $t.toggleSelectPopup(false);
            return;
        }

        const oldSelected = bibleScriptTag.querySelectorAll('[data-selected="true"]');
        const newSelect = $t.scripts[idx];
        const newIdx = +newSelect.dataset.idx;

        if (!oldSelected.length) {
            newSelect.dataset.selected = true;
            $t.toggleSelectPopup(true);
            return;
        }

        const oldIdx1 = +oldSelected[0].dataset.idx;

        if (oldSelected.length === 1) {
            if (oldIdx1 === newIdx) {
                oldSelected[0].removeAttribute('data-selected');
                $t.currDir = 0;

                $t.toggleSelectPopup(false);
                return;
            }

            const from = Math.min(oldIdx1, newIdx);
            const to = Math.max(oldIdx1, newIdx);

            for (let i = from; i <= to; i++) {
                $t.scripts[i].dataset.selected = true;
            }
            $t.currDir = oldIdx1 < newIdx ? 1 : 0;
            $t.toggleSelectPopup(true);

        } else {
            const oldIdx2 = +oldSelected[oldSelected.length - 1].dataset.idx;

            if (newIdx < oldIdx1) {
                for (let i = newIdx; i <= oldIdx1; i++) {
                    $t.scripts[i].dataset.selected = true;
                }
                $t.currDir = 0;

            } else if (oldIdx2 < newIdx) {
                for (let i = oldIdx2; i <= newIdx; i++) {
                    $t.scripts[i].dataset.selected = true;
                }
                $t.currDir = 1;

            } else {
                const start = $t.currDir ? newIdx : oldIdx1;
                const end = $t.currDir ? oldIdx2 : newIdx;
                for (let i = start; i <= end; i++) {
                    $t.scripts[i].removeAttribute('data-selected');
                }

                if (!bibleScriptTag.querySelector('[data-selected="true"]')) {
                    $t.toggleSelectPopup(false);
                    return;
                }
            }

            $t.toggleSelectPopup(true);
        }
    };

    $t.init = () => {
        $t.toggleSelectPopup(false);
    };

    $t.toggleSelectPopup = (bool, cb) => {
        $t.selectedPopup.classList.toggle('active', bool);
        $t.configWrapper.classList.toggle('hidden', bool);

        if (typeof cb === 'function') cb();
    };

    $t.togglePopup = (target, bool) => {
        const targetPopup = $t[target];
        if (!targetPopup) return;
        targetPopup.classList.toggle('active', bool);
    };

    $t.openSubSheet = (target, cb) => {
        const targetPopup = $t[target];
        if (!targetPopup) return;
        if (!targetPopup.classList.contains('active')) {
            history.pushState({ type: 'subsheet', id: target }, '');
        }
        targetPopup.classList.add('active');
        if (typeof cb === 'function') cb();
    };

    $t.clearColorPreview = () => {
        bibleScriptTag.querySelectorAll('[data-new-color]').forEach(el => {
            el.removeAttribute('data-new-color');
        });
    };

    $t.handleBackFromSubSheet = () => {
        if ($t.verseMemoPopup.classList.contains('active')) {
            if ($t.memoTextarea.value.length) {
                if (!confirm('작성 중인 메모가 있습니다.\n그래도 취소하시겠습니까?')) {
                    history.pushState({ type: 'subsheet', id: 'verseMemoPopup' }, '');
                    return true;
                }
            }
            $t.verseMemoPopup.classList.remove('active');
            $t.memoTextarea.value = '';
            return true;
        }
        if ($t.colorPopup.classList.contains('active')) {
            $t.clearColorPreview();
            $t.colorPopup.classList.remove('active');
            return true;
        }
        return false;
    };

    $t.closeAllPopup = () => {
        $t.clearColorPreview();
        $t.togglePopup('selectedPopup', false);
        $t.togglePopup('colorPopup', false);
        $t.togglePopup('verseMemoPopup', false);
        $t.configWrapper.classList.remove('hidden');

        $t.memoTextarea.value = '';
    };

    const btnFnc = {
        verseMemoBtn: () => {
            $t.openSubSheet('verseMemoPopup', () => {
                setTimeout(() => {
                    $t.memoTextarea.focus();
                });
            });
        },
        colorPenBtn: () => {
            $t.openSubSheet('colorPopup');
        },
        copyVerseBtn: () => {
            const selectedScript = bibleScriptTag.querySelectorAll('[data-selected="true"]');
            if (!selectedScript.length) return;
            const len = selectedScript.length;
            const bibleInfo = bibleName.dataset.mnName;
            const verseInfo = selectedScript[0].dataset.verseNo + (len > 1 ? `-${String(selectedScript[len - 1].dataset.verseNo)}` : '');
            let txt = `[${bibleInfo}:${verseInfo}]`;

            if (len > 1) {
                selectedScript.forEach((el) => {
                    txt += '\n' + el.dataset.verseNo + ' ' + el.querySelector('[data-id="bibleScript"]').textContent.trim();
                });
            } else {
                txt += '\n' + selectedScript[0].querySelector('[data-id="bibleScript"]').textContent.trim();
            }

            copyTextToClipboard(txt)
                .then(() => {
                    showToast('클립보드에 복사했습니다.');
                    $t.handle();
                })
                .catch(err => {
                    console.error(err);
                    showToast('클립보드 복사에 실패했습니다.');
                });
        },
        cancelSelecteBtn: () => {
            $t.handle();
        }
    };

    (function constructor() {
        $t.init();

        $t.selectedPopup.addEventListener('click', e => {
            const btn = e.target.closest('button');
            if (!btn) return;

            const fnc = btnFnc[btn.id];
            if (typeof fnc === 'function') fnc();
        });

        $t.verseMemoPopup.addEventListener('click', e => {
            const regVerseMemoBtn = e.target.closest('#regVerseMemoBtn');
            const closeVerseMemoPopupBtn = e.target.closest('#closeVerseMemoPopupBtn');
            const textarea = $t.memoTextarea;

            if (regVerseMemoBtn) {
                if (!textarea.value.trim().length) {
                    showToast('메모 내용을 입력해주세요.');
                    textarea.focus();
                    return;
                }

                const selectedScript = bibleScriptTag.querySelectorAll('[data-selected="true"]');
                if (!selectedScript.length) return;

                const len = selectedScript.length;
                const bibleInfo = bibleName.dataset.mnName;
                const verseInfo = selectedScript[0].dataset.verseNo + (len > 1 ? `-${String(selectedScript[len - 1].dataset.verseNo)}` : '');
                const verseInfo2 = `[${bibleInfo}:${verseInfo}]`;

                const now = new Date();
                const targetIds = [...selectedScript].map((el) => el.dataset.bibleCode);
                const memoText = textarea.value;

                versedb.query('r', targetIds, {
                    success: (data) => {
                        const existingMap = new Map(data.map(item => [item.id, item]));
                        const newMemo = {
                            memoId: now.getTime(),
                            verseInfo: verseInfo2,
                            text: memoText
                        };

                        const recordsToSave = targetIds.map(targetId => {
                            const oldData = existingMap.get(targetId) || { id: targetId };
                            const oldMemos = Array.isArray(oldData.memos) ? [...oldData.memos] : [];
                            oldMemos.push(newMemo);

                            return {
                                ...oldData,
                                memos: oldMemos,
                            };
                        });

                        versedb.query('m', recordsToSave, {
                            overwrite: true,
                            success: () => {
                                recordsToSave.forEach(record => {
                                    const wrapper = bibleScriptTag.querySelector(`[data-bible-code="${record.id}"] [data-id="verseWrapper"]`);
                                    if (!wrapper) return;

                                    let targetUl = wrapper.querySelector('ul');
                                    if (targetUl) {
                                        targetUl.innerHTML = '';
                                    } else {
                                        targetUl = document.createElement('ul');
                                        wrapper.append(targetUl);
                                    }

                                    createMemoToggleBtn(wrapper.querySelector('[data-id="verseTopWrapper"]'), record.memos.length);
                                    for (let i = record.memos.length - 1; i >= 0; i--) {
                                        createMemo(targetUl, record.memos[i]);
                                    }
                                    wrapper.querySelector('[data-id="memoToggle"] input').checked = true;
                                    targetUl.classList.remove('hidden');
                                });

                                textarea.value = '';
                                $t.togglePopup('verseMemoPopup', false);
                                $t.handle();
                                closeOverlayViaHistory(() => {
                                    showToast('구절 메모를 저장했습니다.');
                                });
                            },
                            error: (err) => {
                                console.error('구절 메모 저장 실패', err);
                                alert('메모를 저장하지 못했습니다.\n다시 시도해주세요.');
                            }
                        });
                    },
                    error: (err) => {
                        console.error('구절 메모 조회 실패', err);
                        alert('메모를 저장하지 못했습니다.\n다시 시도해주세요.');
                    }
                });

            } else if (closeVerseMemoPopupBtn) {
                if (textarea.value.length) {
                    if (!confirm('작성 중인 메모가 있습니다.\n그래도 취소하시겠습니까?')) return;
                }
                textarea.value = '';
                $t.togglePopup('verseMemoPopup', false);
                closeOverlayViaHistory();
            }
        });

        $t.colorPopup.addEventListener('click', e => {
            const colorBtn = e.target.closest('[data-color]');
            const setColorBtn = e.target.closest('#setColorBtn');
            const closeColorPopupBtn = e.target.closest('#closeColorPopupBtn');

            if (colorBtn) {
                const selectedScript = bibleScriptTag.querySelectorAll('[data-selected="true"]');
                selectedScript.forEach(el => {
                    el.querySelector('[data-id="bibleScript"] span').dataset.newColor = colorBtn.dataset.color;
                });
            } else if (setColorBtn) {
                const previewEls = bibleScriptTag.querySelectorAll('[data-new-color]');
                if (!previewEls.length) {
                    showToast('적용할 색상을 선택해 주세요.');
                    return;
                }

                const targetVerses = [];
                previewEls.forEach(el => {
                    const color = el.dataset.newColor;
                    if (color === 'none') {
                        el.removeAttribute('data-color');
                    } else {
                        el.dataset.color = color;
                    }

                    targetVerses.push({
                        id: el.closest('[data-bible-code]').dataset.bibleCode,
                        color: color
                    });
                    el.removeAttribute('data-new-color');
                });

                versedb.query('m', targetVerses, {
                    success: () => {
                        $t.togglePopup('colorPopup', false);
                        $t.handle();
                        closeOverlayViaHistory(() => {
                            showToast('형광펜을 적용했습니다.');
                        });
                    }
                });
            } else if (closeColorPopupBtn) {
                $t.clearColorPreview();
                $t.togglePopup('colorPopup', false);
                closeOverlayViaHistory();
            }
        });
    })();
}

bibleScriptTag.addEventListener('click', (e) => {
    if (e.target.closest('[data-id="delMemoBtn"]') || e.target.closest('[data-id="memoToggle"]')) return;

    const target = e.target.closest('[data-id="verseWrapper"]');
    if (!target) return;

    selectControl.handle(+target.closest('[data-verse-no]').dataset.idx);
});

document.getElementById('allChker').addEventListener('change', e => {
    const inps = document.querySelectorAll('#bibleList input');

    if (!inps.length) {
        e.target.checked = false;
        return;
    }

    const thisDate = document.getElementById('bibleList').dataset.date;
    const targetTd = getCalendarCell(thisDate);

    if (targetTd) targetTd.classList.remove('clear', 'ing');

    const chkedData = [];

    if (e.target.checked) {
        if (targetTd) targetTd.classList.add('clear');
        inps.forEach(inp => {
            inp.checked = true;
            chkedData.push(inp.value);
        });
    } else {
        inps.forEach(inp => {
            inp.checked = false;
        });
    }

    saveCheckedForCurrentGuide(thisDate, chkedData);
});

function calcBlockCnt(week, date) {
    const firstRowColCnt = 7 - week;
    const remindDate = date - firstRowColCnt;
    const tmpRowCnt = parseInt(remindDate / 7);
    const remindDate2 = remindDate % 7;

    return 1 + tmpRowCnt + (remindDate2 ? 1 : 0);
}

/* ==========================================================================
   12/25 눈 효과 (배치 캔버스 렌더링 + 백그라운드 일시정지 + 리사이즈 대응)
   ========================================================================== */
function stopSnowEffect() {
    cancelAnimationFrame(raf);
    raf = null;
    if (snowController && typeof snowController.destroy === 'function') {
        snowController.destroy();
    }
    snowController = null;
    const oldSnow = document.querySelector('[data-effect="snow"]');
    if (oldSnow) oldSnow.remove();
}

function snowEffect() {
    stopSnowEffect();

    const $canvas = document.createElement('canvas');
    $canvas.dataset.effect = 'snow';
    document.body.appendChild($canvas);

    const width = $canvas.clientWidth;
    const height = $canvas.clientHeight;
    $canvas.width = width;
    $canvas.height = height;
    $canvas.classList.add('effect');

    const ctx = $canvas.getContext('2d');

    const getRandomRadius = () => Math.random() * 1 + 0.5;
    const getRandomSpeed = () => Math.random() * 0.3 + 0.1;
    const getRandomDir = () => (Math.random() < 0.5 ? -1 : 1);

    const Snow = {
        data: [],
        canvasWidth: width,
        canvasHeight: height,

        init() {
            Snow.make();
            Snow.loop();
        },

        loop() {
            Snow.move();
            Snow.draw();

            raf = window.requestAnimationFrame(Snow.loop);
        },

        make() {
            const data = new Array(200);
            for (let i = 0; i < 200; i++) {
                data[i] = {
                    x: Math.random() * Snow.canvasWidth,
                    y: Math.random() * Snow.canvasHeight,
                    size: getRandomRadius(),
                    speed: getRandomSpeed(),
                    dir: getRandomDir(),
                };
            }
            Snow.data = data;
        },

        move() {
            const data = Snow.data;
            const w = Snow.canvasWidth;
            const h = Snow.canvasHeight;

            for (let i = 0; i < data.length; i++) {
                const item = data[i];
                item.x += item.dir * item.speed;
                item.y += item.speed;

                if (-item.size > item.x || item.x > w) {
                    item.dir *= -1;
                }
                if (item.y > h) {
                    item.y = -item.size;
                }
            }
        },

        draw() {
            ctx.clearRect(0, 0, Snow.canvasWidth, Snow.canvasHeight);

            ctx.fillStyle = 'rgba(255, 255, 255, .6)';
            ctx.beginPath();

            const data = Snow.data;
            const twoPi = Math.PI * 2;
            for (let i = 0; i < data.length; i++) {
                const item = data[i];
                ctx.moveTo(item.x + item.size, item.y);
                ctx.arc(item.x, item.y, item.size, 0, twoPi);
            }

            ctx.fill();
        },
    };

    const handleResize = () => {
        const nextW = $canvas.clientWidth;
        const nextH = $canvas.clientHeight;
        $canvas.width = nextW;
        $canvas.height = nextH;
        Snow.canvasWidth = nextW;
        Snow.canvasHeight = nextH;
    };
    window.addEventListener('resize', handleResize);

    snowController = {
        pause() {
            cancelAnimationFrame(raf);
            raf = null;
        },
        resume() {
            if (!raf) raf = window.requestAnimationFrame(Snow.loop);
        },
        destroy() {
            window.removeEventListener('resize', handleResize);
        }
    };

    Snow.init();
}

/* ==========================================================================
   TTS · 생명주기 · 히스토리(popstate)
   ========================================================================== */
document.getElementById('voiceBtn').addEventListener('click', e => {
    const target = e.currentTarget;
    if (target.dataset.status === 'playing') {
        tts.stopTTS();
        target.dataset.status = 'normal';
        return;
    }

    if (!tts.preparedUtterances.length) return;

    target.dataset.status = 'playing';
    tts.currentIndex = 0;

    tts.playTTS(() => {
        target.dataset.status = 'normal';
    }, () => {
        target.dataset.status = 'playing';
    });
});

window.addEventListener('beforeunload', () => {
    tts.stopTTS();
});

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        tts.stopTTS();
        (DOM.voiceBtn || document.getElementById('voiceBtn')).dataset.status = 'normal';
        if (snowController) snowController.pause();
    } else if (snowController) {
        snowController.resume();
    }
});

window.addEventListener('popstate', (e) => {
    if (e.state === null) {
        selectControl.closeAllPopup();
        closePage(() => {
            (DOM.appShell || document.getElementById('appShell')).classList.remove('hidden');
        });
    } else if (e.state.type === 'page') {
        //구절 메모/형광펜 시트가 열려 있었다면 본문은 유지한 채 시트만 닫는다
        if (selectControl.handleBackFromSubSheet()) return;

        //본문 페이지 위에서 열린 팝업(빠른 이동 등)을 닫고 본문으로 돌아온 경우
        closePopup(undefined, { keepSelected: true, keepTTS: true });
        document.querySelectorAll('[data-role="page"]').forEach(p => {
            p.classList.toggle('hidden', p.id !== e.state.id);
        });
    } else if (e.state.type === 'popup') {
        (DOM.dimLayer || document.getElementById('dimLayer')).classList.add('active');
        const targetPopup = document.getElementById(e.state.id);
        if (targetPopup) targetPopup.classList.add('active');
    } else if (e.state.type === 'subsheet') {
        selectControl.togglePopup(e.state.id, true);
    }
});

/* ==========================================================================
   메뉴 설정 · 백업/복원 · 글자 크기 · 테마 · 구절 메모 DOM
   ========================================================================== */
document.getElementById('guideChipBtn').addEventListener('click', () => {
    openPopup('guidePopup');
});

document.getElementById('setGuideBtn').addEventListener('click', () => {
    openPopup('guidePopup', undefined, true);
});

document.getElementById('guidePopup').addEventListener('change', e => {
    if (e.target.name !== 'readingGuide') return;
    const nextGuideId = e.target.value;
    closeOverlayViaHistory(() => {
        selectReadingGuide(nextGuideId);
    });
});

document.getElementById('setBibleVersion').addEventListener('click', () => {
    if (isApp) {
        openPopup('bibleVersionPopup', undefined, true);
    } else {
        showToast('웹에서는 개역한글 번역본으로 제공됩니다.');
    }
});

document.getElementById('backupBtn').addEventListener('click', () => {
    if (!confirm('데이터를 백업하시겠습니까?\n나중에 백업한 데이터를 불러올 수 있습니다.')) return;

    DOM.loadingLayer.classList.add('active');

    const getHistory = () => new Promise((resolve, reject) => {
        indexeddb.query('r', null, { all: true, success: resolve, error: reject });
    });
    const getVerse = () => new Promise((resolve, reject) => {
        versedb.query('r', null, { all: true, success: resolve, error: reject });
    });

    Promise.all([getHistory(), getVerse()])
        .then(([historyData, verseData]) => {
            const backupObj = {
                version: '1.1.0',
                history: historyData,
                verse: verseData,
            };

            const json = JSON.stringify(backupObj, null, 2);
            const blob = new Blob([json], { type: 'application/json' });
            const url = URL.createObjectURL(blob);

            const a = document.createElement('a');
            a.href = url;
            a.download = createFileName();
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            showToast('백업 파일을 다운로드했습니다.');
        })
        .catch(err => {
            console.error('백업 실패', err);
            alert('데이터 백업을 생성하지 못했습니다.');
        })
        .finally(() => {
            DOM.loadingLayer.classList.remove('active');
        });
});

document.getElementById('overwriteBtn').addEventListener('click', () => {
    const tmpInput = document.createElement('input');
    tmpInput.type = 'file';
    tmpInput.accept = '.json';
    tmpInput.style.display = 'none';
    document.body.appendChild(tmpInput);
    tmpInput.click();

    tmpInput.onchange = e => {
        const file = e.target.files[0];
        if (!file) {
            tmpInput.remove();
            return;
        }

        const reader = new FileReader();

        reader.onload = e => {
            try {
                DOM.loadingLayer.classList.add('active');

                const jsonTxt = e.target.result;
                const jsonObj = JSON.parse(jsonTxt);
                const promiseArr = [];

                if (jsonObj.history) {
                    promiseArr.push(new Promise((resolve, reject) => {
                        indexeddb.query('m', jsonObj.history, {
                            overwrite: true,
                            success: resolve,
                            error: reject
                        });
                    }));
                }
                if (jsonObj.verse) {
                    //구버전 맥체인 절 범위 키('42b1:1~38:5')도 표준 키('42b1:5')로 정규화해서 복원한다
                    const normalizedVerses = typeof normalizeVerseRecords === 'function'
                        ? normalizeVerseRecords(jsonObj.verse)
                        : jsonObj.verse;

                    promiseArr.push(new Promise((resolve, reject) => {
                        versedb.query('m', normalizedVerses, {
                            overwrite: true,
                            success: resolve,
                            error: reject
                        });
                    }));
                }

                Promise.all(promiseArr)
                    .then(() => {
                        alert('모든 데이터를 성공적으로 불러왔습니다.');
                        window.location.reload();
                    })
                    .catch(err => {
                        console.error('복원 중 DB 저장 오류:', err);
                        alert('데이터를 불러오지 못했습니다.');
                        DOM.loadingLayer.classList.remove('active');
                    });
            } catch (err) {
                console.error('JSON parsing 오류!', err);
                DOM.loadingLayer.classList.remove('active');
                alert('올바른 백업파일이 아닙니다.');
            } finally {
                tmpInput.remove();
            }
        };

        reader.onerror = () => {
            console.error('파일을 읽는 도중 오류 발생');
            tmpInput.remove();
        };

        reader.readAsText(file, 'utf-8');
    };
});

document.getElementById('clearDataBtn').addEventListener('click', () => {
    if (confirm('모든 읽기 기록과 메모를 삭제하시겠습니까?')) clearData();
});

document.getElementById('downloadBtn').addEventListener('click', () => {
    const cf = confirm('어플(android)을 다운 받으시겠습니까?\nWi-Fi에 연결되지 않은 경우, 데이터 요금이 발생할 수 있습니다.');
    if (!cf) return;

    const randomInt = getRandomInt(1, 10);
    const prmt = prompt(`비밀번호를 입력해주세요.\nHint: ${randomInt}`);
    if (randomInt + 1 !== +prmt) return;

    const a = document.createElement('a');
    a.href = 'assets/download/매일성경.zip';
    a.style.display = 'none';
    a.download = '';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
});

function clearData() {
    DOM.loadingLayer.classList.add('active');

    const clearHistory = () => new Promise((resolve, reject) => {
        indexeddb.query('i', undefined, { success: resolve, error: reject });
    });
    const clearVerse = () => new Promise((resolve, reject) => {
        versedb.query('i', undefined, { success: resolve, error: reject });
    });

    Promise.all([clearHistory(), clearVerse()])
        .then(() => {
            alert('모든 데이터가 성공적으로 초기화되었습니다.');
            window.location.reload();
        })
        .catch((error) => {
            console.error('데이터 초기화 중 에러 발생:', error);
            alert('데이터 초기화 중 일부 오류가 발생했습니다.');
            DOM.loadingLayer.classList.remove('active');
        });
}

document.querySelectorAll('[data-id="setFontSizeBtn"]').forEach((b) => {
    b.addEventListener('click', (e) => {
        const target = document.querySelector('[data-font]');
        const btnType = +e.currentTarget.dataset.value;
        const curValue = +target.dataset.font;
        const newValue = btnType === 0 ? 20 : curValue + btnType;

        if (newValue < 10) {
            showToast('최소 글자 크기입니다.');
            return;
        }
        if (32 < newValue) {
            showToast('최대 글자 크기입니다.');
            return;
        }

        setStored('fontSize', newValue);
        setFontUI(newValue);
    });
});

function setFontUI(val) {
    document.querySelectorAll('[data-font]').forEach((t) => {
        t.dataset.font = val;
        t.style.setProperty('--verse-font-size', `${val}px`);
    });
    if (DOM.fontSizeIndicator) DOM.fontSizeIndicator.textContent = val;
}

document.querySelectorAll('[data-id="setThemeBtn"]').forEach((b) => {
    b.addEventListener('click', e => {
        const themeVal = e.currentTarget.dataset.value;
        setStored('theme', themeVal);
        applyThemeUI(themeVal);
    });
});

function createFileName() {
    const now = new Date();
    const pad = (n) => n.toString().padStart(2, '0');
    const dateStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const timeStr = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

    return `backup_${dateStr}_${timeStr}.json`;
}

function formatDateTime(d) {
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const week = ['일', '월', '화', '수', '목', '금', '토'];
    const day = week[d.getDay()];
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}. ${mm}. ${dd}(${day}) ${hh}:${min}`;
}

function createMemo(target, memo) {
    const li = document.createElement('li');

    li.innerHTML = `
        <button type="button" data-id="delMemoBtn">삭제</button>
        <div data-id="memoDate"></div>
        <div data-id="memoVerseInfo"></div>
        <p data-id="memoText"></p>
    `;

    //외부에서 복원한 백업 파일의 내용이 HTML로 해석되지 않도록 textContent로 넣는다
    li.querySelector('[data-id="memoDate"]').textContent = formatDateTime(new Date(memo.memoId));
    li.querySelector('[data-id="memoVerseInfo"]').textContent = memo.verseInfo || '';
    li.querySelector('[data-id="memoText"]').textContent = memo.text || '';

    li.querySelector('[data-id="delMemoBtn"]').onclick = () => {
        if (!confirm('해당 메모를 삭제하시겠습니까?')) return;

        const verseEl = li.closest('[data-bible-code]');
        const verseId = verseEl.dataset.bibleCode;

        versedb.query('r', verseId, {
            success: (data) => {
                if (!data || !Array.isArray(data.memos)) return;
                const filteredMemos = data.memos.filter(d => d.memoId !== memo.memoId);

                versedb.query('u', {
                    ...data,
                    memos: filteredMemos,
                }, {
                    success: () => {
                        li.remove();
                        if (!filteredMemos.length) {
                            const toggle = verseEl.querySelector('[data-id="memoToggle"]');
                            const ul = verseEl.querySelector('ul');
                            if (toggle) toggle.remove();
                            if (ul) ul.remove();
                        } else {
                            const toggleLabel = verseEl.querySelector('[data-id="memoToggle"] strong');
                            if (toggleLabel) toggleLabel.textContent = `메모 ${filteredMemos.length}`;
                        }
                        showToast('메모를 삭제했습니다.');
                    }
                });
            }
        });
    };

    li.dataset.memoId = memo.memoId;
    target.appendChild(li);
}

function createMemoToggleBtn(target, count) {
    const oldBtn = target.querySelector('[data-id="memoToggle"]');
    if (oldBtn) oldBtn.remove();

    const label = document.createElement('label');
    label.dataset.id = 'memoToggle';
    label.classList.add('checkbox1');
    label.innerHTML = `
        <input type="checkbox" name="memoToggle" />
        <span></span>
        <strong>${count ? `메모 ${count}` : '메모보기'}</strong>
    `;
    target.appendChild(label);

    label.querySelector('input').onchange = (e) => {
        const isChked = e.currentTarget.checked;
        label.closest('[data-id="verseWrapper"]').querySelector('ul').classList[isChked ? 'remove' : 'add']('hidden');
    };
}

document.getElementById('bibleVersionPopup').addEventListener('change', e => {
    setStored('bibleVersion', e.target.value);
    showToast('성경 번역본이 변경되었습니다.');
    if (browseState.mode === 'search') {
        if (verseSearchState.query) runVerseSearch(verseSearchState.query);
        else renderVerseSearchIdle();
    }
    history.back();
});

/* ==========================================================================
   Tab 3: 말씀 암송 (장별 암송 5편 123절 + 주제별 말씀 암송 60구절)
   ========================================================================== */
const MEMORIZE_DB_ID = 'memorize_state';
let memorizeData = null;
let memorizeLoadPromise = null;
let memorizeCheckedSet = new Set();
let memorizeStatusFilter = 'all';   //'all' | 'todo' | 'done'
const memorizeExpandedGroups = new Set();

function loadMemorizeChecked() {
    if (!indexeddb) return Promise.resolve();
    return indexeddb.ready.then(() => new Promise(resolve => {
        indexeddb.query('r', MEMORIZE_DB_ID, {
            success: (record) => {
                const raw = Array.isArray(record?.checked) ? record.checked : [];
                //이전 키('nav_A1')를 새 키('topic_A1')로 자동 호환
                memorizeCheckedSet = new Set(raw.map(id => id.startsWith('nav_') ? id.replace(/^nav_/, 'topic_') : id));
                resolve();
            },
            error: () => resolve(),
        });
    }));
}

function saveMemorizeChecked() {
    if (!indexeddb) return;
    indexeddb.query('u', {
        id: MEMORIZE_DB_ID,
        checked: [...memorizeCheckedSet],
    }, { upsert: true });
}

function ensureMemorizeLoaded() {
    if (memorizeData) {
        renderMemorizePage();
        return Promise.resolve();
    }
    if (memorizeLoadPromise) return memorizeLoadPromise;

    const contentEl = document.getElementById('memorizeContent');
    if (contentEl && !contentEl.innerHTML) {
        contentEl.innerHTML = '<div class="paper-card memorize-empty-card">암송 말씀을 불러오는 중...</div>';
    }

    memorizeLoadPromise = Promise.all([
        fetch('data/memorize.json').then(res => {
            if (!res.ok) throw new Error('암송 데이터 로드 실패');
            return res.json();
        }),
        loadMemorizeChecked(),
    ])
        .then(([data]) => {
            memorizeData = data;
            renderMemorizePage();
        })
        .catch(err => {
            console.error('암송 페이지 로드 실패', err);
            memorizeLoadPromise = null;
            if (contentEl) {
                contentEl.innerHTML = '<div class="paper-card memorize-empty-card">암송 말씀을 불러오지 못했습니다.<br>네트워크 상태를 확인한 뒤 다시 시도해 주세요.</div>';
            }
        });

    return memorizeLoadPromise;
}

function matchesMemorizeStatus(id) {
    const isDone = memorizeCheckedSet.has(id);
    if (memorizeStatusFilter === 'done') return isDone;
    if (memorizeStatusFilter === 'todo') return !isDone;
    return true;
}

function formatMemorizeLines(lines) {
    if (!Array.isArray(lines) || !lines.length) return '';
    if (lines.length === 1) return escapeHtml(lines[0].text);
    return lines
        .map(l => `<sup>${l.no}</sup>${escapeHtml(l.text)}`)
        .join(' ');
}

function renderMemorizeVerseList(items, isTopicGroup) {
    return `
        <ul class="memorize-verse-list">
            ${items.map(item => {
                const done = memorizeCheckedSet.has(item.id);
                const tagsHtml = isTopicGroup
                    ? `
                        <div class="memorize-verse-tags">
                            <span class="memorize-code-pill">${escapeHtml(item.code)}</span>
                            <span class="memorize-topic">${escapeHtml(item.topic)}</span>
                        </div>
                    `
                    : '';
                return `
                    <li class="memorize-verse-item ${done ? 'is-done' : ''}">
                        <div class="memorize-verse-top">
                            <label class="checkbox1 memorize-verse-check-label" for="mem_${item.id}">
                                <input type="checkbox" id="mem_${item.id}" name="mem_${item.id}" data-mem-id="${item.id}" ${done ? 'checked' : ''} />
                                <span></span>
                                <div class="memorize-verse-meta">
                                    ${tagsHtml}
                                    <strong class="memorize-ref">${escapeHtml(item.ref)}</strong>
                                </div>
                            </label>
                            <button type="button" class="memorize-open-btn" data-mem-open-book="${item.bookId}" data-mem-open-ch="${item.chapter}" data-mem-open-verse="${item.verses[0]}">본문</button>
                        </div>
                        <p class="memorize-verse-text">${formatMemorizeLines(item.lines)}</p>
                    </li>
                `;
            }).join('')}
        </ul>
    `;
}

function renderMemorizeGroupCard(group, isTopicGroup) {
    const filtered = group.items.filter(item => matchesMemorizeStatus(item.id));
    if (!filtered.length) return '';

    const doneCount = group.items.filter(item => memorizeCheckedSet.has(item.id)).length;
    const allDone = doneCount === group.items.length;
    const isOpen = memorizeExpandedGroups.has(group.id);

    const badgeHtml = isTopicGroup
        ? `<span class="memorize-series-badge">${escapeHtml(group.code)}</span>`
        : '';
    const subtitleHtml = !isTopicGroup && group.topic
        ? `<span>${escapeHtml(group.topic)}</span>`
        : '';

    return `
        <article class="paper-card memorize-group-card ${isOpen ? 'is-open' : ''}" data-mem-group="${group.id}">
            <button type="button" class="memorize-group-toggle" data-mem-toggle="${group.id}" aria-expanded="${isOpen ? 'true' : 'false'}">
                <div class="memorize-group-title">
                    ${badgeHtml}
                    <div class="memorize-group-title-text">
                        <strong>${escapeHtml(group.title)}</strong>
                        ${subtitleHtml}
                    </div>
                </div>
                <span class="memorize-group-right">
                    <span class="memorize-group-count ${allDone ? 'is-all-done' : ''}">${doneCount} / ${group.items.length}</span>
                    <svg class="memorize-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <polyline points="6 9 12 15 18 9"></polyline>
                    </svg>
                </span>
            </button>
            ${isOpen ? renderMemorizeVerseList(filtered, isTopicGroup) : ''}
        </article>
    `;
}

function getAllMemorizeGroups() {
    if (!memorizeData) return [];
    return [...memorizeData.chapters, ...memorizeData.series];
}

function updateMemorizeProgressUI() {
    if (!memorizeData) return;

    const allIds = getAllMemorizeGroups().flatMap(g => g.items.map(i => i.id));
    const totalCount = allIds.length;
    const totalDone = allIds.filter(id => memorizeCheckedSet.has(id)).length;
    const totalTodo = totalCount - totalDone;
    const pct = totalCount ? Math.round((totalDone / totalCount) * 100) : 0;

    const progressLabel = document.getElementById('memorizeProgressLabel');
    const progressPct = document.getElementById('memorizeProgressPercent');
    const progressFill = document.getElementById('memorizeProgressFill');
    if (progressLabel) progressLabel.textContent = `${totalDone} / ${totalCount} 암송 완료`;
    if (progressPct) progressPct.textContent = `${pct}%`;
    if (progressFill) progressFill.style.width = `${pct}%`;

    const countAllEl = document.getElementById('memCountAll');
    const countTodoEl = document.getElementById('memCountTodo');
    const countDoneEl = document.getElementById('memCountDone');
    if (countAllEl) countAllEl.textContent = totalCount;
    if (countTodoEl) countTodoEl.textContent = totalTodo;
    if (countDoneEl) countDoneEl.textContent = totalDone;
}

function renderMemorizePage() {
    if (!memorizeData) return;

    const appMain = document.querySelector('.app-main');
    const prevScroll = appMain ? appMain.scrollTop : 0;

    updateMemorizeProgressUI();

    const chunks = [];

    //1. 장별 암송 (마태복음 5~7장, 시편 1·23편 — 한 절씩)
    const chapterCards = memorizeData.chapters
        .map(ch => renderMemorizeGroupCard(ch, false))
        .filter(Boolean);

    if (chapterCards.length) {
        chunks.push('<p class="memorize-section-heading" data-mem-section="chapters">장별 말씀 암송</p>');
        chunks.push(...chapterCards);
    }

    //2. 주제별 말씀 암송 60구절 (A~E)
    const seriesCards = memorizeData.series
        .map(s => renderMemorizeGroupCard(s, true))
        .filter(Boolean);

    if (seriesCards.length) {
        chunks.push('<p class="memorize-section-heading" data-mem-section="series">주제별 말씀 암송 60구절</p>');
        chunks.push(...seriesCards);
    }

    const contentEl = document.getElementById('memorizeContent');
    if (contentEl) {
        if (!chunks.length) {
            const emptyMsg = memorizeStatusFilter === 'done'
                ? '아직 암송 완료로 체크한 말씀이 없습니다.<br>외운 말씀의 체크박스를 눌러 기록해 보세요.'
                : '모든 말씀을 암송 완료했습니다!';
            contentEl.innerHTML = `<div class="paper-card memorize-empty-card">${emptyMsg}</div>`;
        } else {
            contentEl.innerHTML = chunks.join('');
        }
    }

    if (appMain && activeTab === 'memorize') {
        appMain.scrollTop = prevScroll;
    }
}

document.getElementById('memorizeStatusTabs').addEventListener('click', e => {
    const btn = e.target.closest('.memorize-status-tab');
    if (!btn) return;
    memorizeStatusFilter = btn.dataset.status;
    document.querySelectorAll('#memorizeStatusTabs .memorize-status-tab').forEach(b => {
        const active = b === btn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    //'암송 완료' 탭 전환 시 완료 항목이 있는 그룹은 한 번 자동으로 펼쳐주고, 이후엔 자유롭게 접고 펼 수 있게 한다
    if (memorizeStatusFilter === 'done' && memorizeData) {
        getAllMemorizeGroups().forEach(g => {
            if (g.items.some(i => memorizeCheckedSet.has(i.id))) {
                memorizeExpandedGroups.add(g.id);
            }
        });
    }

    renderMemorizePage();
});

document.getElementById('memorizeContent').addEventListener('change', e => {
    const input = e.target.closest('input[data-mem-id]');
    if (!input) return;
    const id = input.dataset.memId;
    if (input.checked) memorizeCheckedSet.add(id);
    else memorizeCheckedSet.delete(id);
    saveMemorizeChecked();
    updateMemorizeProgressUI();

    const itemEl = input.closest('.memorize-verse-item');
    const cardEl = input.closest('.memorize-group-card');
    const groupId = cardEl ? cardEl.dataset.memGroup : null;
    const group = groupId ? getAllMemorizeGroups().find(g => g.id === groupId) : null;

    if (cardEl && group) {
        const doneCount = group.items.filter(i => memorizeCheckedSet.has(i.id)).length;
        const countEl = cardEl.querySelector('.memorize-group-count');
        if (countEl) {
            countEl.textContent = `${doneCount} / ${group.items.length}`;
            countEl.classList.toggle('is-all-done', doneCount === group.items.length);
        }
    }

    if (memorizeStatusFilter === 'all') {
        if (itemEl) itemEl.classList.toggle('is-done', input.checked);
        return;
    }

    // '미암송' / '암송 완료' 필터에서는 해당 항목만 DOM에서 제거해 전체 재생성을 피한다
    if (itemEl) {
        const listEl = itemEl.parentElement;
        itemEl.remove();
        if (listEl && !listEl.children.length && cardEl) {
            cardEl.remove();
            // 남은 카드가 없는 섹션 제목이나 전체 빈 상태 정리
            const contentEl = document.getElementById('memorizeContent');
            if (contentEl && !contentEl.querySelector('.memorize-group-card')) {
                renderMemorizePage();
            } else if (contentEl) {
                contentEl.querySelectorAll('.memorize-section-heading').forEach(heading => {
                    const next = heading.nextElementSibling;
                    if (!next || !next.classList.contains('memorize-group-card')) heading.remove();
                });
            }
        }
    }
});

document.getElementById('memorizeContent').addEventListener('click', e => {
    const toggleBtn = e.target.closest('[data-mem-toggle]');
    if (toggleBtn) {
        const groupId = toggleBtn.dataset.memToggle;
        if (memorizeExpandedGroups.has(groupId)) memorizeExpandedGroups.delete(groupId);
        else memorizeExpandedGroups.add(groupId);
        renderMemorizePage();
        return;
    }

    const openBtn = e.target.closest('[data-mem-open-book]');
    if (!openBtn) return;
    const bookId = +openBtn.dataset.memOpenBook;
    const chapter = +openBtn.dataset.memOpenCh;
    const focusVerse = openBtn.dataset.memOpenVerse ? +openBtn.dataset.memOpenVerse : null;
    openBibleChapter({
        mode: 'bible',
        bookId,
        chapter,
        focusVerse,
    });
});