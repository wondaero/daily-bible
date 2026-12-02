let dailyData;
let dailyData2;
let bibleMap = {};
let bible2Map = {};

//읽기표를 '월_일'로 바로 찾기 위한 색인(매 클릭마다 365건을 훑지 않도록)
let dailyDataMap = new Map();
//날짜별 가이드를 범위까지 미리 펼쳐둔 색인('월_일' -> ['1b1', ...]). 달력 렌더마다 재계산하지 않는다.
let guideChkedMap = new Map();

//현재 표시 중인 달의 IndexedDB 읽기/메모 기록 캐시(날짜 클릭마다 DB를 다시 읽지 않도록)
let monthHistoryKey = '';
let monthHistoryCache = new Map();
let monthHistoryPromise = null;

//성경 본문 열기 비동기 경합 방지용 요청 ID
let currentBibleRequestId = 0;

//동행(일별 메모) 버튼 단일 인스턴스 재사용
let memoBtnEl = null;

//눈 효과 제어기(탭 숨김 시 pause/resume용)
let snowController = null;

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

let bibleType = {
    1: false,
    2: true
}

const DOM = {};

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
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

// getData();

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

    history.replaceState(null, '');

    if (!tts.isSupported) DOM.voiceBtn.classList.add('hidden');

    //폰트사이즈 적용
    const savedFontSize = window.localStorage.getItem('fontSize');
    if (savedFontSize) setFontUI(+savedFontSize);

    //테마 적용
    const savedTheme = window.localStorage.getItem('theme');
    if (savedTheme) document.body.dataset.theme = savedTheme;

    //성경버전 적용
    const savedBibleVersion = window.localStorage.getItem('bibleVersion');
    if (savedBibleVersion) {
        const savedInput = document.querySelector(`input[value="${savedBibleVersion}"]`);
        if (savedInput) savedInput.checked = true;
    }

    //현재 계절/시간대 배경 1장만 먼저 적용(나머지 계절 배경은 load 이후 유휴 시간에 프리로드)
    setBackground();

    //이미지·폰트 완료(window.onload)를 기다리지 않고 즉시 DB 연결과 데이터 로드를 시작한다
    initApp();
});

function initApp() {
    indexeddb = new IndexedDB({
        dbNm: 'MyDatabase',
        dbVersion: dbVersionHistory.length + 1,
        tableNm: 'MyDailyBible',
        key: 'id'
    });
    versedb = new IndexedDB({
        dbNm: 'MyDatabase',
        dbVersion: dbVersionHistory.length + 1,
        tableNm: 'BibleVerses',
        key: 'id'
    });

    //성경 데이터 + DB 연결이 모두 끝난 뒤에 달력을 그린다
    Promise.all([getData(), indexeddb.ready, versedb.ready]).then(() => {
        dailyData2 = dailyData.map(d => ({ id: `${d.month}_${d.day}`, dailyChked: d.readings.split('/') }));
        dailyDataMap = new Map(dailyData.map(d => [`${d.month}_${d.day}`, d]));
        guideChkedMap = new Map(dailyData2.map(d => [d.id, d.dailyChked.flatMap(expandRange)]));

        getCalendar('#calendar');

        // createBookList();

        DOM.loadingLayer.classList.remove('active');
    }).catch(err => {
        console.error('초기 데이터 로드 실패', err);
        DOM.loadingLayer.classList.remove('active');
        alert('데이터를 불러오지 못했습니다.\n네트워크 상태를 확인한 뒤 다시 실행해주세요.');
    });
}

//초기 화면 표시가 끝난 뒤 유휴 시간에만 현재 시간대의 다른 계절 배경을 미리 받아둔다
function preloadImages() {
    const seasons = ['spring', 'summer', 'autumn', 'winter'];
    const currentBg = document.body.dataset.bg || '';
    const hours = new Date().getHours();
    const timeMode = (hours >= 6 && hours < 18) ? 'light' : 'night';

    seasons.forEach(s => {
        if (`${s}-${timeMode}` === currentBg) return;
        const img = new Image();
        img.src = `./assets/imgs/bg_${s}_${timeMode}.webp`;
    });
}

window.addEventListener('load', () => {
    if ('requestIdleCallback' in window) {
        requestIdleCallback(preloadImages, { timeout: 3000 });
    } else {
        setTimeout(preloadImages, 1500);
    }
});

function setBackground(targetMonth) {
    const now = new Date();
    const month = targetMonth || now.getMonth() + 1;
    const hours = now.getHours();

    let season = 'winter';

    if (month >= 3 && month <= 5) season = 'spring';
    else if (month >= 6 && month <= 8) season = 'summer';
    else if (month >= 9 && month <= 11) season = 'autumn';

    const timeMode = (hours >= 6 && hours < 18) ? 'light' : 'night';

    document.body.dataset.bg = `${season}-${timeMode}`;
}


//시작할 때는 읽기표와 성경 메타 정보만 받는다.
//본문(권당 30~300KB)은 [보기]를 누른 권과 선택한 번역본만 loadBook으로 받는다.
async function getData() {
    const [guideRes, metaRes] = await Promise.all([
        fetch('data/guide/mccheyne.json'),
        fetch('data/bible/meta.json'),
    ])

    if (!guideRes.ok || !metaRes.ok) throw new Error('데이터 로드 실패');

    const [guide, meta] = await Promise.all([
        guideRes.json(),
        metaRes.json()
    ])

    dailyData = guide.data;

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

// function fnc_resize(){
//     const wvvph = window.visualViewport.height;
//     document.getElementById('dimLayer').style.height = wvvph + 'px';
// }

// window.addEventListener('resize', fnc_resize);

// window.addEventListener("popstate", function(event) {
//     alert("뒤로가기 버튼이 클릭되었습니다!");
// });


// window.addEventListener('beforeunload', function(event) {
//     // 사용자가 페이지를 떠나려 할 때 (뒤로 가기 포함)
//     event.preventDefault(); // 기본 동작을 막을 수 있음
//     event.returnValue = ''; // 브라우저에 따라 다를 수 있음
// });

function getRandomInt(mn, mx) {
    return Math.floor(Math.random() * (mx - mn + 1)) + mn;
}

function openPage(pageId, cb) {
    closePopup();
    closePage();

    history.pushState({ type: 'page', id: pageId }, '');

    document.getElementById('dimLayer').classList.remove('active');
    document.getElementById(pageId).classList.remove('hidden');

    if (cb && typeof cb === 'function') cb();
}
function closePage(cb) {
    tts.stopTTS();

    document.querySelectorAll('[data-role="page"]').forEach(p => {
        p.classList.add('hidden');
    })

    closePopup();

    document.getElementById('dimLayer').classList.remove('active');

    if (cb && typeof cb === 'function') cb();
}

function openPopup(popupId, cb, isReplace = false) {
    closePopup();

    if (isReplace) {
        history.replaceState({ type: 'popup', id: popupId }, '');
    } else {
        history.pushState({ type: 'popup', id: popupId }, '');
    }


    document.getElementById('dimLayer').classList.add('active');
    document.getElementById(popupId).classList.add('active');

    if (cb && typeof cb === 'function') cb();
}

function closePopup(cb) {
    tts.stopTTS();

    bibleScriptTag.querySelectorAll('[data-selected="true"]').forEach((v) => {
        v.removeAttribute('data-selected');
    })

    // document.getElementById('voiceBtn').dataset.status = 'normal';
    if (tts.preparedUtterances.length) (DOM.voiceBtn || document.getElementById('voiceBtn')).dataset.status = 'normal';

    const dimLayer = DOM.dimLayer || document.getElementById('dimLayer');
    dimLayer.classList.remove('active');
    dimLayer.querySelectorAll(':scope > div.active').forEach((p) => {
        p.classList.remove('active');
    })

    if (cb && typeof cb === 'function') cb();
}

document.querySelectorAll('[data-id="closePageBtn"]').forEach(btn => {
    btn.addEventListener('click', () => {
        history.back();
    });
})


document.getElementById('dimLayer').addEventListener('click', e => {
    if (e.target === e.currentTarget) history.back();
})

document.querySelectorAll('[data-id="closePopupBtn"]').forEach(btn => {
    btn.addEventListener('click', () => {
        history.back();
    });
})

document.getElementById('todayBtn').addEventListener('click', () => {
    getCalendar('#calendar');
})

//li 한 칸 높이를 CSS에 맞춰 하드코딩하지 않고 실제 값을 읽는다
function getListItemHeight(list) {
    const first = list.querySelector('li');
    return (first && first.offsetHeight) || 30;
}

//선택한 항목이 목록 한가운데 오도록 스크롤한다.
//칸 수를 가정하지 않고 실제 높이로 계산하므로 팝업/칸 크기가 바뀌어도 맞는다.
function centerListItem(list, idx) {
    const itemHeight = getListItemHeight(list);
    const viewHeight = list.clientHeight || itemHeight * 5;

    list.scrollTop = (idx * itemHeight) - ((viewHeight - itemHeight) / 2);
}

function addListItemClick(li, onSelect) {
    li.addEventListener('click', e => {
        const targetLi = e.currentTarget;
        const list = targetLi.closest('ul');

        //전체를 훑지 않고 현재 선택된 항목만 해제한다
        const prevActive = list.querySelector('li.active');
        if (prevActive) prevActive.classList.remove('active');

        targetLi.classList.add('active');

        centerListItem(list, [...list.children].indexOf(targetLi));

        if (typeof onSelect === 'function') onSelect(+targetLi.textContent);
    })
}

function createYearLi(year) {
    const li = document.createElement('li');

    li.textContent = year;
    if (year === selectedYear) li.classList.add('active');

    addListItemClick(li, v => selectedYear = v);

    return li;
}

//목록이 무한정 늘어나지 않도록 반대쪽 끝을 잘라낸다.
//선택 상태는 selectedYear가 들고 있으므로, 잘라낸 연도로 다시 스크롤하면 active가 복원된다.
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

    //현재 달력이 보고 있는 연/월을 선택 상태의 출발점으로 삼는다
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
    })
})

//목록을 고치는 동안 발생하는 scroll 이벤트로 다시 들어오지 않게 막는다
let isGrowingYearList = false;

document.getElementById('yearList').addEventListener('scroll', e => {
    if (isGrowingYearList) return;

    const yearList = e.currentTarget;

    //끝에 완전히 닿고 나서 채우면 스크롤이 한 번 멈췄다가 다시 출발해 끊겨 보인다.
    //벽에 닿기 전에 미리 채운다.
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

            if (from >= mnYear) return;   //0년까지 왔으면 더 만들 게 없다

            for (let y = from; y < mnYear; y++) fragment.appendChild(createYearLi(y));

            //위쪽에 붙으면 보던 위치가 아래로 밀린다. 실제로 늘어난 높이만큼만 되돌린다.
            const before = yearList.scrollHeight;
            yearList.prepend(fragment);
            yearList.scrollTop += yearList.scrollHeight - before;

            trimYearList(yearList, 'bottom');   //아래쪽은 화면 밖이라 보정 불필요
        } else {
            const mxYear = +lis[lis.length - 1].textContent;

            for (let y = mxYear + 1; y <= mxYear + YEAR_PAGE; y++) fragment.appendChild(createYearLi(y));

            yearList.appendChild(fragment);     //아래쪽은 보정 불필요

            //위쪽을 잘라내면 보던 위치가 위로 튄다. 줄어든 높이만큼 빼준다.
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
})

document.getElementById('applyDateBtn').addEventListener('click', () => {
    //목록을 잘라내도 선택이 유지되도록 DOM이 아니라 변수를 읽는다
    if (selectedYear === null) {
        alert('year을 선택해주세요.');
        return;
    }
    if (selectedMonth === null) {
        alert('month를 선택해주세요.');
        return;
    }

    history.back();

    getCalendar('#calendar', { y: selectedYear, m: selectedMonth, d: 1 });
})

document.getElementById('prevMonthBtn').addEventListener('click', () => {
    const yearInput = document.getElementById('yearInput');
    const thisYear = yearInput.querySelector('span').textContent;
    const thisMonth = yearInput.querySelector('strong').textContent;

    const thisDate = new Date(+thisYear, (+thisMonth - 1), 1);
    getCalendar('#calendar', { y: thisDate.getFullYear(), m: (+thisMonth - 1), d: 1 });
})
document.getElementById('nextMonthBtn').addEventListener('click', () => {
    const yearInput = document.getElementById('yearInput');
    const thisYear = yearInput.querySelector('span').textContent;
    const thisMonth = yearInput.querySelector('strong').textContent;
    const thisDate = new Date(+thisYear, (+thisMonth - 1), 1);

    getCalendar('#calendar', { y: thisDate.getFullYear(), m: (+thisMonth + 1), d: 1 });
})

document.getElementById('hamburger').addEventListener('click', () => {
    openPopup('menuPopup', () => {

    });
})



const textarea = document.querySelector('#memoPopup textarea');
const regMemoBtn = document.getElementById('regMemoBtn');
const regSection = document.getElementById('regSection');
const modOnBtn = document.getElementById('modOnBtn');
const bibleScriptTag = document.getElementById('bibleScript');
const bibleName = document.getElementById('bibleName'); //바이블페이지내 제목


modOnBtn.addEventListener('click', () => {
    regSection.classList.remove('hidden');
    modOnBtn.classList.add('hidden');
    textarea.removeAttribute('disabled');
    setTimeout(() => {
        textarea.focus();
    }, 200);
});

document.getElementById('initMemoBtn').addEventListener('click', () => {
    history.back();
})

regMemoBtn.addEventListener('click', () => {
    const thisDate2 = document.getElementById('bibleList').dataset.date;
    const memoVal = textarea.value;
    indexeddb.query('u', { id: thisDate2, memo: memoVal }, {
        upsert: true,
        success: () => {
            //현재 달 캐시에도 즉시 반영해 재클릭 시 DB 재조회 없이 최신 상태를 쓴다
            if (thisDate2.startsWith(`${monthHistoryKey}_`)) {
                const prev = monthHistoryCache.get(thisDate2) || { id: thisDate2 };
                monthHistoryCache.set(thisDate2, { ...prev, memo: memoVal });
            }

            history.back();

            const targetTd = getCalendarCell(thisDate2);
            const memoBtn = memoBtnEl || document.querySelector('[data-id="memoBtn"]');

            if (memoVal !== '') {
                if (memoBtn) memoBtn.classList.add('has-memo');
                if (targetTd) targetTd.classList.add('has-memo');
            } else {
                if (memoBtn) memoBtn.classList.remove('has-memo');
                if (targetTd) targetTd.classList.remove('has-memo');
            }
        }
    });
})

function dateFormat(d) {
    return {
        y: d.getFullYear(),
        m: d.getMonth() + 1,
        d: d.getDate(),
    };
}

function parseBook(txt) {
    const bookArr1 = txt.split('/');
    const bookArr2 = [];
    let finalTxt = '';

    bookArr1.forEach(el => {
        finalTxt = '';
        const book = el.split('b');
        finalTxt += bookName[+book[0] - 1] + ' ';

        if (book[1].indexOf('-') > -1) {  //어디부터 어디까지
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
    })

    return bookArr2;
}

//'19b3-7' -> ['19b3','19b4','19b5','19b6','19b7']. 범위 표기가 아니면 그대로 한 건만 돌려준다.
//절 범위는 '-'가 아니라 '~'를 쓰므로(19b119:1~8) 여기 걸리지 않는다.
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

    if (setA.size !== setB.size) return false; // 원소 개수가 다르면 바로 false
    for (let item of setA) {
        if (!setB.has(item)) return false; // 하나라도 없다면 false
    }
    return true;
}

function getMemoBtn() {
    if (memoBtnEl) return memoBtnEl;

    const btn = document.createElement('button');
    btn.classList.add('memo-btn');
    btn.dataset.id = 'memoBtn';
    btn.textContent = '동행';

    const applyMemoPopupData = (d) => {
        if (d && d.memo !== undefined && d.memo !== '') { //값이 있음
            orgTxt = d.memo;
            textarea.value = d.memo;
            textarea.disabled = true;
            regSection.classList.add('hidden');
        } else {  //값이 없음
            regSection.classList.remove('hidden');
            modOnBtn.classList.add('hidden');
            setTimeout(() => {
                textarea.focus();
            }, 200);
        }
    };

    btn.addEventListener('click', () => {
        openPopup('memoPopup', () => {
            const thisDate = document.getElementById('bibleList').dataset.date;
            textarea.value = '';
            textarea.removeAttribute('disabled');
            modOnBtn.classList.remove('hidden');
            regSection.classList.remove('hidden');
            document.querySelector('#memoPopup header').innerHTML = `동행<span>(${thisDate.replaceAll('_', '.')})</span>`;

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
    //다른 날짜로 이미 이동한 뒤 도착한 비동기 응답은 무시한다
    if (bibleListTag.dataset.date !== combiDate) return;

    const allChker = DOM.allChker || document.getElementById('allChker');
    const memoBtn = memoBtnEl || document.querySelector('[data-id="memoBtn"]');
    if (memoBtn) memoBtn.classList.remove('has-memo');
    allChker.checked = false;

    if (!d) return;

    if (d.memo !== undefined && d.memo !== '' && memoBtn) {
        memoBtn.classList.add('has-memo');
    }

    if (d.dailyChked && d.dailyChked.length) {
        const chkedSet = new Set(d.dailyChked);
        const inputs = bibleListTag.querySelectorAll('input');
        let isAllChked = inputs.length > 0;

        inputs.forEach(input => {
            if (chkedSet.has(input.value)) {
                input.checked = true;
            } else {
                isAllChked = false;
            }
        });

        //읽을 본문이 없는 날은 전체선택도 없다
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

    const nowData = dailyDataMap.get(`${thisMonth}_${thisDate}`);

    let bibleListTag = document.getElementById('bibleList');
    if (!bibleListTag) {
        bibleListTag = document.createElement('ul');
        bibleListTag.id = 'bibleList';
        bibleListTag.classList.add('bible-list');
        (DOM.bibleSection || document.getElementById('bibleSection')).appendChild(bibleListTag);
    }

    bibleListTag.dataset.date = combiDate;

    //맥체인 가이드는 365일치라 2/29 같은 날은 데이터가 없다. 이 경우 빈 목록으로 둔다.
    const listFragment = document.createDocumentFragment();
    if (nowData) nowData.readings.split('/').forEach(d => {
        const expanded = expandRange(d);
        const org = expanded.length > 1 ? d : undefined;   //범위에서 펼쳐진 항목만 원본 표기를 남긴다

        expanded.forEach(code => listFragment.appendChild(bibleTemplate(code, org)));
    });
    bibleListTag.replaceChildren(listFragment);

    const memoBtn = getMemoBtn();
    memoBtn.classList.remove('has-memo');
    const calendarPageMain = DOM.calendarPageMain || document.getElementById('calendarPageMain');
    if (memoBtn.parentElement !== calendarPageMain) {
        calendarPageMain.appendChild(memoBtn);
    }

    //저장된 데이터 처리: 현재 달 캐시가 준비됐으면 DB 재조회 없이 즉시 반영한다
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

    //날짜 칸마다 31개 리스너를 매달 새로 붙이지 않고 달력 컨테이너에 이벤트 위임 1개만 등록한다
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
    const nowD = date.getDate();	//index아님
    const tmpDate = new Date(date.getFullYear(), date.getMonth() + 1, 0);
    const lastDay = tmpDate.getDate();	//마지막일

    //이번 렌더가 담당하는 달을 고정(이후 도착하는 이전 달의 응답을 걸러내기 위함)
    const renderKey = `${date.getFullYear()}_${date.getMonth() + 1}`;
    currentCalendarKey = renderKey;

    //배경 변경
    setBackground(date.getMonth() + 1);

    tmpDate.setDate(1);
    const dayFirst = tmpDate.getDay();	//금월 첫 요일
    const rowCnt = calcBlockCnt(dayFirst, lastDay);

    (DOM.yearInput || document.getElementById('yearInput')).innerHTML = `
        <span>${date.getFullYear()}</span>
        <strong>${date.getMonth() + 1}</strong>
    `;

    //DOM에 붙이기 전에 메모리에서 테이블 전체를 조립한 뒤 마지막에 한 번만 마운트한다
    const tableTag = document.createElement('table');
    tableTag.style.tableLayout = 'fixed';
    tableTag.style.borderCollapse = 'collapse';
    tableTag.style.width = '100%';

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

    //아래 컨텐츠
    //만든 칸을 그대로 들고 있는다. 매번 document 전체에서 다시 찾지 않기 위함.
    const allCells = [];        //data-block-idx 순서
    const dayCells = [];        //날짜(1~말일)로 찾기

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
        blockTarget.style.color = '#000';
    }

    tableTag.appendChild(tBodyTag);
    calendarTarget.replaceChildren(tableTag);

    const oldBibleList = document.getElementById('bibleList');
    if (oldBibleList) {
        oldBibleList.innerHTML = '';
        delete oldBibleList.dataset.date;
    }

    (DOM.allChker || document.getElementById('allChker')).checked = false;

    //월 전체 기록을 단 한 번의 getAll(range)로 읽어 달력 마킹과 날짜 클릭 캐시를 동시에 채운다
    monthHistoryKey = '';
    monthHistoryCache = new Map();
    monthHistoryPromise = new Promise(resolve => {
        indexeddb.query('r', undefined, {
            like: `${renderKey}_`,
            success: (data) => {
                //내가 그린 달이 이미 다른 달로 바뀌었으면 이 응답은 버린다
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
                    if (!targetTd) return;  //해당 날짜 칸이 없으면(말일 차이 등) 건너뛴다

                    if (d.dailyChked && d.dailyChked.length > 0) {
                        const guideChked = guideChkedMap.get(monthDayId);
                        let clsNm = 'ing';
                        if (guideChked && isEqualArr(d.dailyChked, guideChked)) clsNm = 'clear';
                        targetTd.classList.add(clsNm);
                    }

                    if (d.memo) targetTd.classList.add('has-memo');
                });

                monthHistoryCache = nextCache;
                monthHistoryKey = renderKey;
                resolve();
            },
            error: () => resolve()
        });
    });

    if (!setDate && dayCells[nowD]) {   //투데이 자동 클릭
        selectCalendarDay(calendarTarget, dayCells[nowD]);
    }
}

const selectControl = new SelectControl();

function bibleTemplate(d, org) {
    const li = document.createElement('li');
    li.innerHTML = `
        <div>
            <label class="checkbox1">
                <input type="checkbox" value="${d}" data-id="chkRead" />
                <span></span>
                <strong class="bible-range">${parseBook(d)}</strong>
            </label>
            <button class="flex-center">보기</button>
        </div>
    `;

    const outerChkBox = li.querySelector('input');

    if (org !== undefined) outerChkBox.dataset.org = org;

    outerChkBox.addEventListener('change', e => {
        const thisDate = document.getElementById('bibleList').dataset.date;

        let isAllChked = true;

        let chkedCnt = 0;

        const inputs = document.querySelectorAll('#bibleList input');

        const chkedData = [];

        inputs.forEach(inp => {
            if (!inp.checked) {
                isAllChked = false;
            } else {
                chkedData.push(inp.value);
                chkedCnt++;
            }
        })

        const targetTd = getCalendarCell(thisDate);

        targetTd.classList.remove('clear');
        targetTd.classList.remove('ing');

        if (chkedCnt === inputs.length) { //완료
            targetTd.classList.add('clear');
        } else if (chkedCnt > 0) {  //진행중
            targetTd.classList.add('ing');
        }

        (DOM.allChker || document.getElementById('allChker')).checked = isAllChked;

        //월 캐시도 함께 갱신해 날짜를 오갈 때 DB 재조회 없이 일관성 유지
        if (thisDate.startsWith(`${monthHistoryKey}_`)) {
            const prev = monthHistoryCache.get(thisDate) || { id: thisDate };
            monthHistoryCache.set(thisDate, { ...prev, dailyChked: chkedData });
        }

        indexeddb.query('u', { id: thisDate, dailyChked: chkedData }, { upsert: true });

    })

    //이부분이 [보기]버튼 눌렀을 때
    li.querySelector('button').addEventListener('click', async e => {
        const bibleVersion = isApp ? (window.localStorage.getItem('bibleVersion') || 'han') : 'han';

        const targetInput = e.currentTarget.closest('li').querySelector('input');
        const parseData = d.split('b');
        const bookId = +parseData[0];
        const bookCacheKey = `${bibleVersion}_${bookId}`;
        const requestId = ++currentBibleRequestId;

        //아직 안 받은 권/번역본이면 여기서 받는다(처음 한 번만 네트워크/디스크 접근)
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

        //대기 중 다른 장을 이미 눌렀다면 이전 요청은 버린다
        if (requestId !== currentBibleRequestId) return;

        openPage('biblePage');

        const biblePageChk = document.querySelector('#biblePage input');
        biblePageChk.checked = targetInput.checked;

        biblePageChk.onchange = e => {
            targetInput.checked = e.currentTarget.checked;
            const changeEvent = new Event('change');
            targetInput.dispatchEvent(changeEvent);
        };

        const activeBibleMap = bibleVersion === 'han' ? bibleMap : bible2Map;
        const ranged2 = parseData[1].split(':');
        let verses;

        if (ranged2.length === 2) {
            const chapter = +ranged2[0];
            const verseRange = ranged2[1].split('~');
            const verseFrom = +verseRange[0];
            const verseTo = +verseRange[1];
            verses = (activeBibleMap[`${parseData[0]}_${chapter}`] || []).filter(bs => verseFrom <= bs.VerseNo && bs.VerseNo <= verseTo);
        } else {
            verses = activeBibleMap[`${parseData[0]}_${parseData[1]}`] || [];
        }

        bibleName.textContent = parseBook(d);
        const bookChapter = d.split(':')[0].split('b');
        bibleName.dataset.mnName = `${bookMnName[bookChapter[0] - 1]}${bookChapter[1]}`;

        bibleScriptTag.scrollTop = 0;

        tts.initData();

        //절마다 createElement + innerHTML을 반복하면 파서 호출이 절 수(최대 176회)만큼 발생한다.
        //문자열 배열로 합쳐 단 1회 파싱하고, TTS도 실제 재생 시점까지 SpeechSynthesisUtterance 생성을 미룬다.
        const htmlParts = new Array(verses.length);

        for (let idx = 0; idx < verses.length; idx++) {
            const dd = verses[idx];
            const bibleCode = `${d}:${dd.VerseNo}`;
            const omittedAttr = dd.Omitted ? ' data-omitted="true"' : '';
            const sameAsAttr = dd.SameAs ? ` data-same-as="${dd.SameAs}"` : '';
            const verseLabel = dd.VerseLabel || dd.VerseNo;

            htmlParts[idx] =
                `<div data-verse-no="${dd.VerseNo}" data-idx="${idx}" data-bible-code="${bibleCode}"${omittedAttr}${sameAsAttr}>` +
                `<div class="verse-wrapper" data-id="verseWrapper">` +
                `<div class="verse-top-wrapper" data-id="verseTopWrapper">` +
                `<div class="verse-no">${escapeHtml(verseLabel)}</div>` +
                `</div>` +
                `<div data-id="bibleScript"><span>${escapeHtml(dd.BibleScript)}</span></div>` +
                `</div>` +
                `</div>`;

            //'(없음)'만 적힌 절은 소리 내어 읽지 않는다
            if (!dd.Omitted) tts.addVerse(dd.VerseNo, dd.BibleScript);
        }

        bibleScriptTag.innerHTML = htmlParts.join('');

        selectControl.scripts = bibleScriptTag.querySelectorAll('[data-verse-no]');
        selectControl.init();

        if (tts.preparedUtterances.length) (DOM.voiceBtn || document.getElementById('voiceBtn')).dataset.status = 'normal';

        //하이라이트/메모 적용 시 document 전체를 검색하지 않도록 방금 그린 절을 Map으로 색인한다
        const verseElMap = new Map();
        selectControl.scripts.forEach(el => verseElMap.set(el.dataset.bibleCode, el));

        const prefix = d + ':';
        versedb.query('r', undefined, {
            like: prefix,
            success: (verseData) => {
                if (requestId !== currentBibleRequestId) return;

                verseData.forEach((dd) => {
                    const verseEl = verseElMap.get(dd.id);
                    if (!verseEl) return;

                    if (dd.color) {
                        const target = verseEl.querySelector('[data-id="bibleScript"] > span');
                        if (target) target.dataset.color = dd.color;
                    }

                    if (dd.memos && dd.memos.length) {
                        const wrapper = verseEl.querySelector('[data-id="verseWrapper"]');
                        const targetUl = document.createElement('ul');
                        targetUl.classList.add('hidden');

                        createMemoToggleBtn(wrapper.querySelector('[data-id="verseTopWrapper"]'));
                        for (let i = dd.memos.length - 1; i >= 0; i--) {
                            createMemo(targetUl, dd.memos[i]);
                        }
                        wrapper.append(targetUl);
                    }
                })
            }
        })
    })

    return li;
}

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
    }

    $t.init = () => {
        $t.toggleSelectPopup(false);
    }

    $t.toggleSelectPopup = (bool, cb) => {
        $t.selectedPopup.classList.toggle('active', bool);
        $t.configWrapper.classList.toggle('hidden', bool);

        if (typeof cb === 'function') cb();
    }

    $t.togglePopup = (target, bool, cb) => {
        const targetPopup = $t[target];
        if (!targetPopup) return;
        targetPopup.classList.toggle('active', bool);
    }

    $t.toggleMemoPopup = (bool, cb) => {
        $t.verseMemoPopup.classList.toggle('active', bool);

        if (typeof cb === 'function') cb();
    }

    $t.closeAllPopup = () => {
        $t.togglePopup('selectedPopup', false);
        $t.togglePopup('colorPopup', false);
        $t.togglePopup('verseMemoPopup', false);

        $t.memoTextarea.value = '';
    }

    const btnFnc = {
        verseMemoBtn: () => {
            $t.toggleMemoPopup(true, () => {
                setTimeout(() => {
                    $t.memoTextarea.focus();
                });
            });
        },
        colorPenBtn: () => {
            $t.togglePopup('colorPopup', true);
        },
        copyVerseBtn: () => {
            const selectedScript = bibleScriptTag.querySelectorAll('[data-selected="true"]');
            const len = selectedScript.length;
            const bibleInfo = bibleName.dataset.mnName;
            const verseInfo = selectedScript[0].dataset.verseNo + (len > 1 ? `-${String(selectedScript[len - 1].dataset.verseNo)}` : '');
            let txt = `[${bibleInfo}:${verseInfo}]`;


            if (len > 1) {
                selectedScript.forEach((el) => {
                    txt += '\n' + el.dataset.verseNo + ' ' + el.querySelector('[data-id="bibleScript"]').textContent.trim();
                })
            } else {
                txt += '\n' + selectedScript[0].querySelector('[data-id="bibleScript"]').textContent.trim();
            }

            navigator.clipboard.writeText(txt)
                .then(() => alert('클립보드에 복사했습니다.'))
                .catch(err => console.error(err));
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
                if (!textarea.value.length) {
                    alert('내용을 입력해주세요.');
                    textarea.focus();
                    return;
                }

                if (!confirm('메모를 등록하시겠습니까?')) return;

                const selectedScript = bibleScriptTag.querySelectorAll('[data-selected="true"]');
                const len = selectedScript.length;
                const bibleInfo = bibleName.dataset.mnName;
                const verseInfo = selectedScript[0].dataset.verseNo + (len > 1 ? `-${String(selectedScript[len - 1].dataset.verseNo)}` : '');
                let verseInfo2 = `[${bibleInfo}:${verseInfo}]`;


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

                        //선택한 구절이 여러 개여도 단일 트랜잭션('m')으로 한 번에 저장한다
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
                                    if (!wrapper) return;   //다른 장으로 이동한 뒤 저장이 끝난 경우

                                    let targetUl = wrapper.querySelector('ul');
                                    if (targetUl) {
                                        targetUl.innerHTML = '';
                                    } else {
                                        targetUl = document.createElement('ul');
                                        wrapper.append(targetUl);
                                    }

                                    createMemoToggleBtn(wrapper.querySelector('[data-id="verseTopWrapper"]'));
                                    for (let i = record.memos.length - 1; i >= 0; i--) {
                                        createMemo(targetUl, record.memos[i]);
                                    }
                                    wrapper.querySelector('[data-id="memoToggle"] input').checked = true;
                                    targetUl.classList.remove('hidden');
                                });

                                alert('메모등록이 완료되었습니다.');
                                textarea.value = '';
                                $t.togglePopup('verseMemoPopup', false);
                                $t.handle();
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
                    if (!confirm('메모 내용이 있습니다.\n그래도 취소하시겠습니까?')) return;
                    $t.toggleMemoPopup(false, () => {
                        textarea.value = '';
                    });
                } else {
                    // if (!confirm('메모를 취소하시겠습니까?')) return;
                    $t.toggleMemoPopup(false, () => {
                        textarea.value = '';
                    });
                }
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
                })
            } else if (setColorBtn || closeColorPopupBtn) {
                if (setColorBtn && !confirm('해당색상을 적용하시겠습니까?')) return;

                const targetVerses = [];

                bibleScriptTag.querySelectorAll('[data-new-color]').forEach(el => {
                    if (setColorBtn) {
                        const color = el.dataset.newColor;
                        el.dataset.color = color;
                        //indexDB에 저장할 것

                        targetVerses.push({
                            id: el.closest('[data-bible-code]').dataset.bibleCode,
                            color: color
                        })
                    }
                    el.removeAttribute('data-new-color');
                })

                if (setColorBtn) {
                    versedb.query('m', targetVerses, {
                        success: () => {
                            alert('해당색상적용이 완료되었습니다.');
                            $t.togglePopup('colorPopup', false);
                            $t.handle();
                        }
                    })
                } else {
                    $t.togglePopup('colorPopup', false);
                }
            }
        })
    })();
}


bibleScriptTag.addEventListener('click', (e) => {
    if (e.target.closest('[data-id="delMemoBtn"]')) return; //메모삭제버튼에서는 안눌리게

    const target = e.target.closest('[data-id="verseWrapper"]');
    if (!target) return;

    selectControl.handle(+target.closest('[data-verse-no]').dataset.idx);
})


document.getElementById('allChker').addEventListener('change', e => {
    const inps = document.querySelectorAll('#bibleList input');

    if (!inps.length) {
        e.target.checked = false;
        return;
    }

    const thisDate = document.getElementById('bibleList').dataset.date;
    const targetTd = getCalendarCell(thisDate);

    targetTd.classList.remove('clear');
    targetTd.classList.remove('ing');

    const chkedData = [];

    if (e.target.checked) {
        targetTd.classList.add('clear');
        inps.forEach(inp => {
            inp.checked = true;
            chkedData.push(inp.value);
        })
    } else {
        inps.forEach(inp => {
            inp.checked = false;
        })
    }

    if (thisDate.startsWith(`${monthHistoryKey}_`)) {
        const prev = monthHistoryCache.get(thisDate) || { id: thisDate };
        monthHistoryCache.set(thisDate, { ...prev, dailyChked: chkedData });
    }

    indexeddb.query('u', { id: thisDate, dailyChked: chkedData }, { upsert: true });

})

function calcBlockCnt(week, date) {
    const firstRowColCnt = 7 - week;

    const remindDate = date - firstRowColCnt;
    const tmpRowCnt = parseInt(remindDate / 7);
    const remindDate2 = remindDate % 7;

    const finalRowCnt = 1 + tmpRowCnt + (remindDate2 ? 1 : 0);

    return finalRowCnt;
}

function getRandomTxt(data, len) {
    let rtnVal = '';
    for (let i = 0; i < len; i++) {
        const randomIdx = Math.floor(Math.random() * (data.length - 1));


        rtnVal += data[randomIdx];
    }

    return rtnVal;
}

function appendTag(target, tagNm, option) {
    if (!['object', 'string'].includes(typeof target)) return;
    const toTarget = typeof target == 'object' ? target : document.querySelector(target);
    const tag = document.createElement(tagNm);
    if (option && option.html) tag.insertAdjacentHTML('afterbegin', option.html);
    if (option && option.attr) for (let key in option.attr) tag.setAttribute(key, option.attr[key]);
    if (option && option.class) option.class.forEach((el) => tag.classList.add(el));
    if (option && option.style) for (let key in option.style) tag.style[key] = option.style[key];
    if (option && option.fnc) for (let key in option.fnc) tag.addEventListener(key, option.fnc[key]);

    toTarget.appendChild(tag);

    return tag;
}

// snowEffect();

function stopSnowEffect() {
    cancelAnimationFrame(raf);
    raf = null;
    snowController = null;
    const oldSnow = document.querySelector('[data-effect="snow"]');
    if (oldSnow) oldSnow.remove();
}

function snowEffect() {
    stopSnowEffect();

    const $canvas = document.createElement("canvas");
    $canvas.dataset.effect = 'snow';
    document.body.appendChild($canvas);

    const width = $canvas.clientWidth;
    const height = $canvas.clientHeight;
    $canvas.width = width;
    $canvas.height = height;
    $canvas.classList.add('effect');

    const ctx = $canvas.getContext("2d");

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

            // 랜덤한 데이터 200개 생성
            for (let i = 0; i < 200; i++) {
                data[i] = {
                    x: Math.random() * Snow.canvasWidth,
                    y: Math.random() * Snow.canvasHeight,
                    size: getRandomRadius(),
                    speed: getRandomSpeed(),
                    dir: getRandomDir(),
                };
            }

            // Snow 객체에 데이터 저장
            Snow.data = data;
        },

        move() {
            //매 프레임 새 배열을 할당하지 않고 제자리에서 좌표만 갱신한다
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

            //200번 개별 fill() 대신 단일 경로에 모아 1번만 그린다
            ctx.fillStyle = "rgba(255, 255, 255, .6)";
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

    snowController = {
        pause() {
            cancelAnimationFrame(raf);
            raf = null;
        },
        resume() {
            if (!raf) raf = window.requestAnimationFrame(Snow.loop);
        }
    };

    Snow.init();
}


function deleteDatabase() { //테스트용
    const deleteRequest = indexedDB.deleteDatabase('MyDatabase');

    deleteRequest.onsuccess = function () {
        console.log(`데이터베이스 'MyDatabase' 삭제 완료`);
    };

    deleteRequest.onerror = function (event) {
        console.error(`데이터베이스 'MyDatabase' 삭제 실패`, event.target.error);
    };

    deleteRequest.onblocked = function () {
        console.warn(`데이터베이스 'MyDatabase' 삭제가 차단되었습니다. 열려 있는 연결을 닫으세요.`);
    };
}


function addCommasToNumbers(input) {
    // 숫자 앞뒤에 쉼표 추가
    return input.replace(/(\d+)/g, (match) => `,${match},`).replace(/^,|,$/g, '');
}

document.getElementById('voiceBtn').addEventListener('click', e => {
    const target = e.currentTarget;
    if (target.dataset.status === 'playing') {
        tts.stopTTS();
        target.dataset.status = 'normal';
        return;
    }

    target.dataset.status = 'playing';

    tts.currentIndex = 0;

    if (tts.preparedUtterances.length > 0) {
        tts.currentIndex = 0;

        tts.playTTS(() => {
            target.dataset.status = 'normal';
        }, (utterance) => {
            target.dataset.status = 'playing';
        });
    }
})


window.addEventListener('beforeunload', () => {
    tts.stopTTS();
});


document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        // 탭이 백그라운드로 갔거나 화면이 꺼졌을 가능성이 있음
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
            document.getElementById('calendarPage').classList.remove('hidden');
        });
    } else if (e.state.type === 'page') {
        closePage(() => {
            document.getElementById('calendarPage').classList.remove('hidden');
        });
    } else {

    }
});

document.getElementById('setBibleVersion').addEventListener('click', () => {
    if (isApp) {
        openPopup('bibleVersionPopup', undefined, true);
    } else {
        alert('웹은 성경선택이 불가능합니다.');
    }
});

document.getElementById('backupBtn').addEventListener('click', () => {
    if (!confirm('데이터를 백업하시겠습니까?\n나중에 백업한 데이터를 덮어쓸 수 있습니다.')) return;

    DOM.loadingLayer.classList.add('active');

    const getHistory = () => new Promise((resolve, reject) => {
        indexeddb.query('r', null, {
            all: true,
            success: resolve,
            error: reject
        })
    })
    const getVerse = () => new Promise((resolve, reject) => {
        versedb.query('r', null, {
            all: true,
            success: resolve,
            error: reject
        })
    })

    Promise.all([getHistory(), getVerse()])
        .then(([historyData, verseData]) => {
            const backupObj = {
                version: "1.1.0",
                history: historyData,
                verse: verseData,
            }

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
            console.log('성경 기록 및 구절 데이터 통합 백업 성공!');
        })
        .catch(err => {
            console.error('백업 실패', err);
            alert('데이터 백업을 생성하지 못했습니다.');

        })
        .finally(() => {
            DOM.loadingLayer.classList.remove('active');
        })
})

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
                // 1. 로딩 화면 활성화
                DOM.loadingLayer.classList.add('active');

                const jsonTxt = e.target.result;
                const jsonObj = JSON.parse(jsonTxt);

                const promiseArr = [];


                if (jsonObj.history) {
                    const historyData = new Promise((resolve, reject) => {
                        indexeddb.query('m', jsonObj.history, {
                            overwrite: true,
                            success: resolve,
                            error: reject
                        });
                    })

                    promiseArr.push(historyData);
                }
                if (jsonObj.verse) {
                    const verseData = new Promise((resolve, reject) => {
                        versedb.query('m', jsonObj.verse, {
                            overwrite: true,
                            success: resolve,
                            error: reject
                        });
                    })

                    promiseArr.push(verseData);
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
                    })
                    .finally(() => {
                        // DOM.loadingLayer.classList.remove('active');
                    })
            } catch (err) {
                console.error('JSON parsing 오류!', err);
                DOM.loadingLayer.classList.remove('active');
                alert('올바른 백업파일이 아닙니다.');
            } finally {
                tmpInput.remove();
            }
        }

        reader.onerror = () => {
            console.error('파일을 읽는 도중 오류 발생');
            tmpInput.remove();
        }

        reader.readAsText(file, 'utf-8');
    };

    //remove()는 동기라 여기서 호출하면 파일 선택 전에 사라진다.
    //제거는 onchange/onerror 처리 안에서만 한다.
})

document.getElementById('clearDataBtn').addEventListener('click', () => {
    if (confirm('모든 데이터를 삭제하시겠습니까?')) clearData();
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


function setMemo(oldMemo, newMemo) {
    if (oldMemo && newMemo) {
        return `[기존동행]\n${oldMemo}\n\n\n[새동행]\n${newMemo}`;
    } else {
        return newMemo || oldMemo;
    }
}

function clearData() {
    DOM.loadingLayer.classList.add('active');

    const clearHistory = () => {
        return new Promise((resolve, reject) => {
            indexeddb.query('i', undefined, {
                success: resolve,
                error: reject
            });
        })
    }
    const clearVerse = () => {
        return new Promise((resolve, reject) => {
            versedb.query('i', undefined, {
                success: resolve,
                error: reject
            });
        })
    }

    Promise.all([clearHistory(), clearVerse()])
        .then(() => {
            alert('모든 데이터가 성공적으로 초기화되었습니다');
            window.location.reload();
        })
        .catch((error) => {
            console.error('데이터 초기화 중 에러 발생:', error);
            alert('데이터 초기화 중 일부 오류가 발생했습니다.');
            DOM.loadingLayer.classList.remove('active');
        })
        .finally(() => {
            // DOM.loadingLayer.classList.remove('active');
        })
}


document.querySelectorAll('[data-id="setFontSizeBtn"]').forEach((b) => {
    b.addEventListener('click', (e) => {
        const target = document.querySelector('[data-font]');
        const btnType = +e.currentTarget.dataset.value;
        const curValue = +target.dataset.font;
        let newValue;

        if (btnType === 0) {
            newValue = 20;
        } else {
            newValue = curValue + btnType;
        }

        if (newValue < 10) {
            alert('최소 사이즈입니다.');
            return;
        }
        if (32 < newValue) {
            alert('최대 사이즈입니다.');
            return;
        }

        window.localStorage.setItem('fontSize', newValue);
        setFontUI(newValue);

    })
})

function setFontUI(val) {
    document.querySelectorAll('[data-font]').forEach((t) => {
        t.dataset.font = val;
        t.style.setProperty('--verse-font-size', `${val}px`);
    })
}

document.querySelectorAll('[data-id="notYet"]').forEach((b) => {
    b.onclick = () => {
        alert('준비중입니다.');
    }
})
document.querySelectorAll('[data-id="setThemeBtn"]').forEach((b) => {
    b.addEventListener('click', e => {
        const themeVal = e.currentTarget.dataset.value;

        window.localStorage.setItem('theme', themeVal);
        document.body.dataset.theme = themeVal;
    })
});

function createFileName() {
    const now = new Date();

    const pad = (n) => n.toString().padStart(2, '0');

    const dateStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const timeStr = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

    const filename = `backup_${dateStr}_${timeStr}.json`;

    return filename;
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
        <button data-id="delMemoBtn">삭제</button>
        <div data-id="memoDate"></div>
        <div data-id="memoVerseInfo"></div>
        <p data-id="memoText"></p>
    `;

    //외부에서 복원한 백업 파일의 내용이 HTML로 해석되지 않도록 textContent로 넣는다
    li.querySelector('[data-id="memoDate"]').textContent = formatDateTime(new Date(memo.memoId));
    li.querySelector('[data-id="memoVerseInfo"]').textContent = memo.verseInfo || '';
    li.querySelector('[data-id="memoText"]').textContent = memo.text || '';

    li.querySelector('[data-id="delMemoBtn"]').onclick = (e) => {
        if (!confirm('해당메모를 삭제하시겠습니까?')) return;

        const verseEl = li.closest('[data-bible-code]');
        const verseId = verseEl.dataset.bibleCode;

        versedb.query('r', verseId, {
            success: (data) => {
                const filteredMemos = data.memos.filter(d => d.memoId !== memo.memoId);

                versedb.query('u', {
                    ...data,
                    memos: filteredMemos,
                }, {
                    success: (d) => {
                        li.remove();
                        if (!filteredMemos.length) {
                            verseEl.querySelector('[data-id="memoToggle"]').remove();
                            verseEl.querySelector('ul').remove();

                        }
                        alert('해당메모삭제가 완료되었습니다.');
                    }
                });
            }
        })
    }

    li.dataset.memoId = memo.memoId;
    target.appendChild(li);
}

function createMemoToggleBtn(target) {
    const oldBtn = target.querySelector('[data-id="memoToggle"]');
    oldBtn?.remove();

    const label = document.createElement('label');
    label.dataset.id = ('memoToggle');
    label.classList.add('checkbox1');
    label.innerHTML = `
        <input type="checkbox" />
        <span></span>
        <strong>메모보기</strong>
    `;
    target.appendChild(label);

    label.querySelector('input').onchange = (e) => {
        const isChked = e.currentTarget.checked;
        label.closest('[data-id="verseWrapper"]').querySelector('ul').classList[isChked ? 'remove' : 'add']('hidden');
    }
}

document.getElementById('bibleVersionPopup').addEventListener('change', e => {
    window.localStorage.setItem('bibleVersion', e.target.value);
    alert('성경 버전이 변경되었습니다.');
    history.back();
})

function searchItem(content, name, cb) {
    const li = document.createElement('li');

    li.innerHTML = `
        <label>
            <input type="radio" name="${name}" />
            <strong>${content}<strong>
        </label>
    `;

    if (typeof cb === 'function') {
        li.querySelector('input').onchange = e => cb(e);
    }

    return li;
}
function createBookList() {
    const target = document.getElementById('searchBookList');

    target.innerHTML = '';

    bibleMeta.forEach(b => {
        const li = searchItem(b.name, 'searchBook');
        li.querySelector('input').dataset.id = b.id;
        target.appendChild(li);
    })
}