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

const JUNGSUNG_LIST = [
    'ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅗㅏ', 'ㅗㅐ',
    'ㅗㅣ', 'ㅛ', 'ㅜ', 'ㅜㅓ', 'ㅜㅔ', 'ㅜㅣ', 'ㅠ', 'ㅡ', 'ㅡㅣ', 'ㅣ'
];

const JONGSUNG_LIST = [
    '', 'ㄱ', 'ㄲ', 'ㄱㅅ', 'ㄴ', 'ㄴㅈ', 'ㄴㅎ', 'ㄷ', 'ㄹ', 'ㄹㄱ', 'ㄹㅁ', 'ㄹㅂ',
    'ㄹㅅ', 'ㄹㅌ', 'ㄹㅍ', 'ㄹㅎ', 'ㅁ', 'ㅂ', 'ㅂㅅ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ',
    'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'
];

const COMPAT_JAMO_SPLIT = {
    'ㄳ': 'ㄱㅅ', 'ㄵ': 'ㄴㅈ', 'ㄶ': 'ㄴㅎ', 'ㄺ': 'ㄹㄱ', 'ㄻ': 'ㄹㅁ',
    'ㄼ': 'ㄹㅂ', 'ㄽ': 'ㄹㅅ', 'ㄾ': 'ㄹㅌ', 'ㄿ': 'ㄹㅍ', 'ㅀ': 'ㄹㅎ', 'ㅄ': 'ㅂㅅ',
    'ㅘ': 'ㅗㅏ', 'ㅙ': 'ㅗㅐ', 'ㅚ': 'ㅗㅣ', 'ㅝ': 'ㅜㅓ', 'ㅞ': 'ㅜㅔ', 'ㅟ': 'ㅜㅣ', 'ㅢ': 'ㅡㅣ'
};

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

//한글을 자모(초성+중성+종성, 겹모음·겹받침 포함)로 분해하고 음절 시작 오프셋을 함께 반환한다.
//덕분에 '시편' 입력 중 'ㅅ' -> '시' -> '싶' -> '시펴' -> '시편' 모든 keyup 단계에서 실시간 일치한다.
function decomposeKoreanJamo(str) {
    let jamo = '';
    const starts = [];
    for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        const code = ch.charCodeAt(0);
        starts.push(jamo.length);
        if (code >= 0xAC00 && code <= 0xD7A3) {
            const offset = code - 0xAC00;
            const cho = Math.floor(offset / 588);
            const jung = Math.floor((offset % 588) / 28);
            const jong = offset % 28;
            jamo += CHOSUNG_LIST[cho] + JUNGSUNG_LIST[jung] + JONGSUNG_LIST[jong];
        } else if (COMPAT_JAMO_SPLIT[ch]) {
            jamo += COMPAT_JAMO_SPLIT[ch];
        } else {
            jamo += ch.toLowerCase();
        }
    }
    return { jamo, starts };
}

function buildBookSearchIndex(name) {
    const lower = name.toLowerCase();
    const { jamo, starts } = decomposeKoreanJamo(lower);
    return {
        lower,
        chosung: getKoreanChosung(lower),
        jamo,
        starts,
    };
}

const bookNameIndex = bookName.map(buildBookSearchIndex);
const bookMnNameIndex = bookMnName.map(buildBookSearchIndex);

//완성형·입력 중 자모(예: '싶', '시펴', '차', '창섹', '열오')·초성('ㅅㅍ', 'ㅊㅅㄱ')·혼합('시ㅍ') 모두 실시간 지원
function matchKoreanBook(targetIndex, query, queryJamo) {
    if (!query) return true;
    const { lower, chosung, jamo, starts } = targetIndex;
    if (lower.includes(query)) return true;

    //순수 초성 입력은 미리 계산해 둔 초성 문자열에서 O(1) 부분일치
    if (/^[ㄱ-ㅎ]+$/.test(query)) {
        return chosung.includes(query);
    }

    //음절 시작 경계 기준 자모 접두 일치(한글 조합 중에도 끊기지 않고 바로 매칭)
    if (queryJamo) {
        for (let i = 0; i < starts.length; i++) {
            if (jamo.startsWith(queryJamo, starts[i])) return true;
        }
    }

    //혼합 입력(예: '시ㅍ'처럼 완성형 뒤에 초성 단독 입력)
    const tLen = lower.length;
    const qLen = query.length;
    if (qLen > tLen) return false;

    for (let start = 0; start <= tLen - qLen; start++) {
        let ok = true;
        for (let j = 0; j < qLen; j++) {
            const qc = query[j];
            const qCode = qc.charCodeAt(0);
            if (qCode >= 0x3131 && qCode <= 0x314E) {
                if (chosung[start + j] !== qc) {
                    ok = false;
                    break;
                }
            } else if (lower[start + j] !== qc) {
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
const VERSE_GROUP_PAGE_SIZE = 30;

const verseSearchState = {
    query: '',
    tokens: [],
    highlightRegex: null,
    version: 'han',
    results: [],
    groups: [],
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

function buildHighlightRegex(tokens) {
    if (!tokens.length) return null;
    const pattern = tokens
        .slice()
        .sort((a, b) => b.length - a.length)
        .map(t => escapeRegExp(escapeHtml(t)))
        .join('|');
    return pattern ? new RegExp(pattern, 'gi') : null;
}

function highlightVerseText(text, regex) {
    const safe = escapeHtml(text);
    if (!regex) return safe;
    return safe.replace(regex, m => `<mark class="search-hit">${m}</mark>`);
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

function buildGroupHitsHtml(group, startIdx, endIdx) {
    const regex = verseSearchState.highlightRegex;
    const unit = getChapterUnit(group.bookId);
    const parts = [];
    for (let i = startIdx; i < endIdx; i++) {
        const hit = group.hits[i];
        const refLabel = `${hit.chapter}${unit} ${hit.verseNo}절`;
        parts.push(
            `<button type="button" class="verse-search-item" data-book-id="${hit.bookId}" data-chapter="${hit.chapter}" data-verse="${hit.verseNo}">` +
            `<span class="verse-search-ref"><span>${escapeHtml(refLabel)}</span><span aria-hidden="true">›</span></span>` +
            `<span class="verse-search-text">${highlightVerseText(hit.text, regex)}</span>` +
            `</button>`
        );
    }
    return parts.join('');
}

function appendBookGroupChunk(groupEl, group) {
    const bodyEl = groupEl.querySelector('.verse-search-group-body');
    const itemsEl = groupEl.querySelector('.verse-search-group-items');
    if (!bodyEl || !itemsEl) return;

    const start = group.renderedCount;
    const end = Math.min(group.hits.length, start + VERSE_GROUP_PAGE_SIZE);
    if (end > start) {
        itemsEl.insertAdjacentHTML('beforeend', buildGroupHitsHtml(group, start, end));
        group.renderedCount = end;
    }

    let moreBtn = bodyEl.querySelector('.verse-group-more-btn');
    if (group.renderedCount < group.hits.length) {
        if (!moreBtn) {
            moreBtn = document.createElement('button');
            moreBtn.type = 'button';
            moreBtn.className = 'verse-group-more-btn';
            moreBtn.dataset.groupMoreBookId = String(group.bookId);
            bodyEl.appendChild(moreBtn);
        }
        moreBtn.textContent = `${group.name} 더 보기 (${group.renderedCount.toLocaleString()} / ${group.hits.length.toLocaleString()})`;
    } else if (moreBtn) {
        moreBtn.remove();
    }
}

function renderVerseSearchGroups() {
    const listEl = document.getElementById('verseSearchResults');
    const moreBtn = document.getElementById('verseSearchMoreBtn');
    if (!listEl || !moreBtn) return;

    moreBtn.classList.add('hidden');
    const groups = verseSearchState.groups;

    if (!groups.length) {
        listEl.innerHTML = '<div class="book-empty">일치하는 성경 구절이 없습니다.</div>';
        return;
    }

    const autoOpen = groups.length <= 3;
    const htmlParts = [];

    for (let i = 0; i < groups.length; i++) {
        const g = groups[i];
        g.open = autoOpen;
        g.renderedCount = 0;

        let initialItemsHtml = '';
        let initialMoreHtml = '';
        if (autoOpen) {
            const end = Math.min(g.hits.length, VERSE_GROUP_PAGE_SIZE);
            initialItemsHtml = buildGroupHitsHtml(g, 0, end);
            g.renderedCount = end;
            if (end < g.hits.length) {
                initialMoreHtml = `<button type="button" class="verse-group-more-btn" data-group-more-book-id="${g.bookId}">${escapeHtml(g.name)} 더 보기 (${end.toLocaleString()} / ${g.hits.length.toLocaleString()})</button>`;
            }
        }

        htmlParts.push(
            `<section class="verse-search-group${autoOpen ? ' open' : ''}" data-group-book-id="${g.bookId}">` +
            `<button type="button" class="verse-search-group-header" data-toggle-group="${g.bookId}" aria-expanded="${autoOpen}">` +
            `<span class="verse-search-group-title"><strong>${escapeHtml(g.name)}</strong><span class="verse-search-group-count">${g.hits.length.toLocaleString()}건</span></span>` +
            `<svg class="verse-search-group-chevron" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>` +
            `</button>` +
            `<div class="verse-search-group-body${autoOpen ? '' : ' hidden'}">` +
            `<div class="verse-search-group-items">${initialItemsHtml}</div>` +
            `${initialMoreHtml}` +
            `</div>` +
            `</section>`
        );
    }

    listEl.innerHTML = htmlParts.join('');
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
        verseSearchState.groups = [];
        verseSearchState.tokens = [];
        verseSearchState.highlightRegex = null;
        renderVerseSearchIdle();
        return;
    }

    const tokens = [...new Set(query.split(/\s+/).filter(Boolean))];
    const needsLower = /[A-Za-z]/.test(query);
    const matchTokens = needsLower ? tokens.map(t => t.toLowerCase()) : tokens;
    const version = getActiveBibleVersion();
    const verLabel = version === 'gae' ? '개역개정' : '개역한글';
    const scopeLabel = browseState.testament === 'old' ? '구약 · ' : browseState.testament === 'new' ? '신약 · ' : '';

    const reqId = ++verseSearchState.requestId;
    verseSearchState.tokens = tokens;
    verseSearchState.highlightRegex = buildHighlightRegex(tokens);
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
    const groups = [];

    for (let bookId = startBook; bookId <= endBook; bookId++) {
        const meta = bibleMeta[bookId - 1];
        if (!meta) continue;
        const chCount = meta.chapters.length;
        const bookHits = [];
        for (let ch = 1; ch <= chCount; ch++) {
            const verses = targetMap[`${bookId}_${ch}`];
            if (!verses) continue;
            for (let vi = 0; vi < verses.length; vi++) {
                const v = verses[vi];
                const scriptText = v && v.BibleScript ? v.BibleScript : '';
                if (!scriptText) continue;
                const haystack = needsLower ? scriptText.toLowerCase() : scriptText;
                let allMatch = true;
                for (let ti = 0; ti < matchTokens.length; ti++) {
                    if (!haystack.includes(matchTokens[ti])) {
                        allMatch = false;
                        break;
                    }
                }
                if (allMatch) {
                    const hit = {
                        bookId,
                        chapter: ch,
                        verseNo: v.VerseNo,
                        text: scriptText,
                    };
                    results.push(hit);
                    bookHits.push(hit);
                }
            }
        }
        if (bookHits.length) {
            groups.push({
                bookId,
                name: bookName[bookId - 1],
                hits: bookHits,
                renderedCount: 0,
                open: false,
            });
        }
    }

    verseSearchState.results = results;
    verseSearchState.groups = groups;
    const bookSummary = groups.length ? `${groups.length}권 · ` : '';
    statusEl.innerHTML = `<span>${scopeLabel}${bookSummary}<strong>${results.length.toLocaleString()}건</strong> 찾음</span><span>${verLabel}</span>`;
    renderVerseSearchGroups();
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
    //66권 그리드 전체를 재생성하지 않고 .is-recent 클래스만 O(1) 교체한다
    const bookListEl = document.getElementById('bibleBookList');
    if (bookListEl) {
        const prev = bookListEl.querySelector('.book-card.is-recent');
        if (prev) prev.classList.remove('is-recent');
        const next = bookListEl.querySelector(`.book-card[data-book-id="${bookId}"]`);
        if (next) next.classList.add('is-recent');
    }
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

function parseBookChapterQuery(raw) {
    const trimmed = (raw || '').trim();
    if (!trimmed) return null;
    // 예: "ㅅㅍ11", "ㅅㅍ 11", "시편11편", "창세기 3장", "요3:16", "요 3 16", "요한복음 3장 16절"
    const m = trimmed.match(/^([^\d]+?)\s*(\d+)\s*(?:[장편])?(?:\s*(?:[:.\-]\s*|\s+)(\d+)\s*절?)?$/);
    if (!m) return null;
    const bookQuery = m[1].replace(/\s+/g, '').toLowerCase();
    const chapter = parseInt(m[2], 10);
    const verse = m[3] !== undefined ? parseInt(m[3], 10) : null;
    if (!bookQuery || !chapter || chapter < 1) return null;
    return { bookQuery, chapter, verse };
}

function getBookMatchPriority(i, keyword) {
    if (bookNameIndex[i].lower === keyword || bookMnNameIndex[i].lower === keyword) return 0;
    if (bookNameIndex[i].chosung === keyword || bookMnNameIndex[i].chosung === keyword) return 1;
    if (bookNameIndex[i].lower.startsWith(keyword) || bookNameIndex[i].chosung.startsWith(keyword)) return 2;
    return 3;
}

function renderBibleBookList() {
    const container = document.getElementById('bibleBookList');
    if (!container) return;

    const lastRead = getLastReadBible();
    const recentBookId = lastRead ? lastRead.bookId : -1;
    const rawFilter = browseState.filter;
    const parsedJump = parseBookChapterQuery(rawFilter);

    // 장(·절)까지 함께 입력된 경우: 해당 장·절로 바로 이동하는 카드 표시 (예: ㅅㅍ11 -> 시편 11편)
    if (parsedJump) {
        const { bookQuery, chapter, verse } = parsedJump;
        const queryJamo = decomposeKoreanJamo(bookQuery).jamo;
        const jumpMatches = [];
        const matchedBooksOutOfRange = [];

        for (let i = 0; i < bibleMeta.length; i++) {
            const bookId = i + 1;
            const isOld = bookId <= 39;
            if (browseState.testament === 'old' && !isOld) continue;
            if (browseState.testament === 'new' && isOld) continue;

            if (!matchKoreanBook(bookNameIndex[i], bookQuery, queryJamo) && !matchKoreanBook(bookMnNameIndex[i], bookQuery, queryJamo)) {
                continue;
            }

            const maxCh = bibleMeta[i].chapters.length;
            if (chapter > maxCh) {
                matchedBooksOutOfRange.push({ bookId, maxCh });
                continue;
            }
            const maxVerse = bibleMeta[i].chapters[chapter - 1] || 0;
            if (verse !== null && (verse < 1 || verse > maxVerse)) {
                matchedBooksOutOfRange.push({ bookId, maxCh, maxVerse });
                continue;
            }

            jumpMatches.push({
                bookId,
                chapter,
                verse,
                priority: getBookMatchPriority(i, bookQuery),
            });
        }

        jumpMatches.sort((a, b) => (a.priority - b.priority) || (a.bookId - b.bookId));

        if (!jumpMatches.length) {
            if (matchedBooksOutOfRange.length === 1) {
                const info = matchedBooksOutOfRange[0];
                const unit = getChapterUnit(info.bookId);
                const msg = info.maxVerse !== undefined
                    ? `${formatChapterLabel(info.bookId, chapter)}은 ${info.maxVerse}절까지 있습니다.`
                    : `${bookName[info.bookId - 1]}은 ${info.maxCh}${unit}까지 있습니다.`;
                container.innerHTML = `<div class="book-empty">${escapeHtml(msg)}</div>`;
            } else {
                container.innerHTML = '<div class="book-empty">일치하는 장 또는 절이 없습니다.</div>';
            }
            return;
        }

        container.innerHTML = jumpMatches.map(item => {
            const label = item.verse !== null
                ? `${formatChapterLabel(item.bookId, item.chapter)} ${item.verse}절`
                : formatChapterLabel(item.bookId, item.chapter);
            const verseAttr = item.verse !== null ? ` data-jump-verse="${item.verse}"` : '';
            return (
                `<button type="button" class="book-card book-jump-card" data-jump-book-id="${item.bookId}" data-jump-chapter="${item.chapter}"${verseAttr}>` +
                `<span class="book-card-name">${escapeHtml(label)}</span>` +
                `<span class="book-jump-meta">바로 읽기 ›</span>` +
                `</button>`
            );
        }).join('');
        return;
    }

    const keyword = rawFilter.replace(/\s+/g, '').toLowerCase();
    const queryJamo = keyword ? decomposeKoreanJamo(keyword).jamo : '';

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

        if (keyword && !matchKoreanBook(bookNameIndex[i], keyword, queryJamo) && !matchKoreanBook(bookMnNameIndex[i], keyword, queryJamo)) {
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

    const bookFilterInput = document.getElementById('bookFilterInput');
    const bookFilterClearBtn = document.getElementById('bookFilterClearBtn');
    const syncBookFilter = () => {
        const val = bookFilterInput.value;
        if (bookFilterClearBtn) bookFilterClearBtn.classList.toggle('hidden', val.length === 0);
        if (val === browseState.filter) return;
        browseState.filter = val;
        renderBibleBookList();
    };
    bookFilterInput.addEventListener('input', syncBookFilter);
    bookFilterInput.addEventListener('keyup', syncBookFilter);
    bookFilterInput.addEventListener('compositionupdate', syncBookFilter);
    bookFilterInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        const firstJump = document.querySelector('#bibleBookList .book-jump-card');
        if (firstJump) {
            e.preventDefault();
            bookFilterInput.blur();
            firstJump.click();
            return;
        }
        const cards = document.querySelectorAll('#bibleBookList [data-book-id]');
        if (cards.length === 1) {
            e.preventDefault();
            bookFilterInput.blur();
            cards[0].click();
        }
    });
    if (bookFilterClearBtn) {
        bookFilterClearBtn.addEventListener('click', () => {
            bookFilterInput.value = '';
            syncBookFilter();
            bookFilterInput.focus();
        });
    }

    document.querySelectorAll('[data-open-search-guide]').forEach(btn => {
        btn.addEventListener('click', () => {
            openPopup('searchGuidePopup');
        });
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

        const toggleBtn = e.target.closest('[data-toggle-group]');
        if (toggleBtn) {
            const bookId = +toggleBtn.dataset.toggleGroup;
            const group = verseSearchState.groups.find(g => g.bookId === bookId);
            const groupEl = toggleBtn.closest('.verse-search-group');
            if (!group || !groupEl) return;

            group.open = !group.open;
            groupEl.classList.toggle('open', group.open);
            toggleBtn.setAttribute('aria-expanded', String(group.open));
            const bodyEl = groupEl.querySelector('.verse-search-group-body');
            if (bodyEl) bodyEl.classList.toggle('hidden', !group.open);

            if (group.open && group.renderedCount === 0) {
                appendBookGroupChunk(groupEl, group);
            }
            return;
        }

        const groupMoreBtn = e.target.closest('[data-group-more-book-id]');
        if (groupMoreBtn) {
            const bookId = +groupMoreBtn.dataset.groupMoreBookId;
            const group = verseSearchState.groups.find(g => g.bookId === bookId);
            const groupEl = groupMoreBtn.closest('.verse-search-group');
            if (group && groupEl) appendBookGroupChunk(groupEl, group);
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

    document.getElementById('bibleBookList').addEventListener('click', e => {
        const jumpBtn = e.target.closest('[data-jump-book-id]');
        if (jumpBtn) {
            const bookId = +jumpBtn.dataset.jumpBookId;
            const chapter = +jumpBtn.dataset.jumpChapter;
            const focusVerse = jumpBtn.dataset.jumpVerse ? +jumpBtn.dataset.jumpVerse : null;
            openBibleChapter({ mode: 'bible', bookId, chapter, focusVerse });
            return;
        }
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
        navigateAdjacentChapter(-1, 'prev');
    });

    document.getElementById('nextChapterBtn').addEventListener('click', () => {
        navigateAdjacentChapter(1, 'next');
    });

    initQuickJumpSheet();
}

function formatChapterNumLabel(bookId, chapter) {
    return `${chapter}${getChapterUnit(bookId)}`;
}

function getAdjacentChapter(bookId, chapter, delta) {
    if (!bibleMeta.length || !bibleMeta[bookId - 1]) return null;

    if (delta < 0) {
        return chapter > 1 ? { bookId, chapter: chapter - 1 } : null;
    }
    const maxCh = bibleMeta[bookId - 1].chapters.length;
    return chapter < maxCh ? { bookId, chapter: chapter + 1 } : null;
}

function updateChapterNavUI(bookId, chapter) {
    const prevBtn = document.getElementById('prevChapterBtn');
    const nextBtn = document.getElementById('nextChapterBtn');
    const prevLabel = document.getElementById('prevChapterLabel');
    const nextLabel = document.getElementById('nextChapterLabel');

    const prev = getAdjacentChapter(bookId, chapter, -1);
    const next = getAdjacentChapter(bookId, chapter, 1);

    prevBtn.disabled = !prev;
    prevBtn.classList.toggle('is-empty', !prev);
    prevBtn.setAttribute('aria-hidden', String(!prev));
    prevBtn.tabIndex = prev ? 0 : -1;
    prevLabel.textContent = prev ? formatChapterNumLabel(prev.bookId, prev.chapter) : '';

    nextBtn.disabled = !next;
    nextBtn.classList.toggle('is-empty', !next);
    nextBtn.setAttribute('aria-hidden', String(!next));
    nextBtn.tabIndex = next ? 0 : -1;
    nextLabel.textContent = next ? formatChapterNumLabel(next.bookId, next.chapter) : '';

    return Boolean(prev || next);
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
