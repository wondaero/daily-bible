/* ==========================================================================
   공용 성경 본문 열기 (매일성경 & 전체 성경 공용 — 형광펜·구절메모·동행 완벽 연동)
   ========================================================================== */
function getAllJournalMemos() {
    if (allJournalCache) return Promise.resolve(allJournalCache);
    if (allJournalPromise) return allJournalPromise;

    allJournalPromise = new Promise(resolve => {
        indexeddb.query('r', null, {
            all: true,
            success: (records) => {
                const withMemo = (records || []).filter(hasAnyGuideMemo);
                allJournalCache = withMemo;
                resolve(withMemo);
            },
            error: () => {
                allJournalPromise = null;
                resolve([]);
            }
        });
    });

    return allJournalPromise;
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
    const guideId = currentGuideId;
    const guideShortName = getGuideInfo(guideId).shortName;

    getAllJournalMemos().then(records => {
        if (requestId !== currentBibleRequestId) return;

        const matched = records
            .filter(r => {
                const parts = String(r.id).split('_');
                if (parts.length !== 3) return false;
                if (!mdSet.has(`${parts[1]}_${parts[2]}`)) return false;
                return getMemoForGuide(r, guideId).trim() !== '';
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
            dateDiv.textContent = `${item.id.replaceAll('_', '.')} · ${guideShortName} 동행 기록`;

            const textP = document.createElement('p');
            textP.className = 'linked-journal-text';
            textP.textContent = getMemoForGuide(item, guideId);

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
                dailyOriginBtn.textContent = `${dailyOriginReading.chapter}${getChapterUnit(dailyOriginReading.bookId)}으로`;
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
        const hasNav = updateChapterNavUI(bookId, chapter);
        DOM.chapterNavWrapper.classList.toggle('hidden', !hasNav);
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
        const rangeCls = (isAssignedDaily && isInRange) ? ' class="verse-in-range"' : '';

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
            const hasNav = updateChapterNavUI(bookId, chapter);
            DOM.chapterNavWrapper.classList.toggle('hidden', !hasNav);
        }
    }

    selectControl.scripts = bibleScriptTag.querySelectorAll('[data-verse-no]');
    selectControl.init();

    if (tts.preparedUtterances.length) {
        (DOM.voiceBtn || document.getElementById('voiceBtn')).dataset.status = 'normal';
    }

    //content-visibility: auto 임시 높이 오차를 보정해 목표 절을 정확한 위치에 안착시킨다
    const scrollReaderToElement = (el, viewportRatio, onSettled) => {
        const mainEl = DOM.biblePageMain || document.getElementById('biblePageMain');
        if (!el || !mainEl) return;

        const alignExact = () => {
            if (requestId !== currentBibleRequestId || !el.isConnected) return false;
            const mainRect = mainEl.getBoundingClientRect();
            const elRect = el.getBoundingClientRect();
            const desiredTop = mainRect.top + Math.round(mainEl.clientHeight * viewportRatio);
            const delta = elRect.top - desiredTop;
            if (Math.abs(delta) > 2) {
                mainEl.scrollTop += delta;
                return true;
            }
            return false;
        };

        requestAnimationFrame(() => {
            if (requestId !== currentBibleRequestId || !el.isConnected) return;
            //1차: 대상 절 근처를 뷰포트에 진입시켜 실제 레이아웃 높이를 확정
            el.scrollIntoView({ behavior: 'auto', block: 'center' });
            requestAnimationFrame(() => {
                alignExact();
                //2차: 위쪽 절 레이아웃 확정에 따른 미세 편차 한 번 더 보정
                requestAnimationFrame(() => {
                    alignExact();
                    if (typeof onSettled === 'function' && requestId === currentBibleRequestId) {
                        onSettled();
                    }
                });
            });
        });
    };

    //특정 절로 바로 이동한 경우 상단 1/4 지점(약 22%)에 배치하고 부드럽게 강조한다
    if (focusVerse !== null) {
        const targetVerseEl = bibleScriptTag.querySelector(`[data-verse-no="${focusVerse}"]`);
        if (targetVerseEl) {
            scrollReaderToElement(targetVerseEl, 0.22, () => {
                targetVerseEl.classList.add('verse-focus-flash');
                setTimeout(() => targetVerseEl.classList.remove('verse-focus-flash'), 3300);
            });
        }
    } else if (isPartialRange && firstRangeVerseNo !== null && firstRangeVerseNo > 1) {
        const rangeStartEl = bibleScriptTag.querySelector('[data-range-start="true"]');
        if (rangeStartEl) {
            scrollReaderToElement(rangeStartEl, 0.03);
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

function updateDailyChapterNavUI(bookId, chapter) {
    const prevBtn = document.getElementById('dailyPrevBtn');
    const nextBtn = document.getElementById('dailyNextBtn');
    const prevLabel = document.getElementById('dailyPrevLabel');
    const nextLabel = document.getElementById('dailyNextLabel');
    if (!prevBtn || !nextBtn) return;

    const prev = getAdjacentChapter(bookId, chapter, -1);
    const next = getAdjacentChapter(bookId, chapter, 1);

    prevBtn.disabled = !prev;
    prevBtn.classList.toggle('is-empty', !prev);
    prevBtn.setAttribute('aria-hidden', String(!prev));
    prevBtn.tabIndex = prev ? 0 : -1;
    if (prevLabel) prevLabel.textContent = prev ? formatChapterNumLabel(prev.bookId, prev.chapter) : '';
    prevBtn.title = prev ? `이전 장: ${formatChapterLabel(prev.bookId, prev.chapter)}` : '';

    nextBtn.disabled = !next;
    nextBtn.classList.toggle('is-empty', !next);
    nextBtn.setAttribute('aria-hidden', String(!next));
    nextBtn.tabIndex = next ? 0 : -1;
    if (nextLabel) nextLabel.textContent = next ? formatChapterNumLabel(next.bookId, next.chapter) : '';
    nextBtn.title = next ? `다음 장: ${formatChapterLabel(next.bookId, next.chapter)}` : '';
}

function animateReaderSlide(dir) {
    if (!bibleScriptTag || !dir) return;
    bibleScriptTag.classList.remove('slide-from-right', 'slide-from-left', 'is-swiping', 'is-returning');
    bibleScriptTag.style.transform = '';
    void bibleScriptTag.offsetWidth;
    const cls = dir === 'next' ? 'slide-from-right' : 'slide-from-left';
    bibleScriptTag.classList.add(cls);
    bibleScriptTag.addEventListener('animationend', () => bibleScriptTag.classList.remove(cls), { once: true });
}

function navigateAdjacentChapter(delta, animateDir) {
    const adj = getAdjacentChapter(readerState.bookId, readerState.chapter, delta);
    if (!adj) return Promise.resolve(false);

    let navPromise;
    if (readerState.mode !== 'bible') {
        const matchedDaily = findDailyReadingForChapter(adj.bookId, adj.chapter);
        if (matchedDaily) {
            navPromise = openBibleChapter({
                mode: 'mccheyne',
                ...matchedDaily,
                replaceHistory: true,
            });
        } else {
            navPromise = openBibleChapter({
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
    } else {
        navPromise = openBibleChapter({
            mode: 'bible',
            bookId: adj.bookId,
            chapter: adj.chapter,
            replaceHistory: true,
        });
    }

    return Promise.resolve(navPromise).then(() => {
        if (animateDir) animateReaderSlide(animateDir);
        return true;
    });
}

function navigateDailyChapter(delta, animateDir) {
    return navigateAdjacentChapter(delta, animateDir);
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
    navigateDailyChapter(-1, 'prev');
});

document.getElementById('dailyNextBtn').addEventListener('click', () => {
    navigateDailyChapter(1, 'next');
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
        if (bool && typeof closeReaderViewPopover === 'function') closeReaderViewPopover();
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

let readerGestureSuppressClickUntil = 0;

bibleScriptTag.addEventListener('click', (e) => {
    if (Date.now() < readerGestureSuppressClickUntil) return;
    if (e.target.closest('[data-id="delMemoBtn"]') || e.target.closest('[data-id="memoToggle"]')) return;

    const target = e.target.closest('[data-id="verseWrapper"]');
    if (!target) return;

    selectControl.handle(+target.closest('[data-verse-no]').dataset.idx);
});

/* ==========================================================================
   성경 리더 제스처: 핀치 줌 글자 크기 조절 & 좌우 스와이프 이전/다음 장 이동
   ========================================================================== */
(function initReaderGestures() {
    const mainEl = document.getElementById('biblePageMain');
    const biblePageEl = document.getElementById('biblePage');
    const hudEl = document.getElementById('readerGestureHud');
    const swipeHintEl = document.getElementById('chapterSwipeHint');
    if (!mainEl || !biblePageEl) return;

    const MIN_FONT = 10;
    const MAX_FONT = 32;
    const SWIPE_COMMIT_PX = 64;
    const SWIPE_FLICK_PX = 40;
    const SWIPE_FLICK_MS = 260;

    let hudTimer = null;
    const showHud = (text, autoHideMs) => {
        if (!hudEl) return;
        clearTimeout(hudTimer);
        hudEl.textContent = text;
        hudEl.classList.add('show');
        if (autoHideMs) {
            hudTimer = setTimeout(() => hudEl.classList.remove('show'), autoHideMs);
        }
    };

    const hideSwipeHint = () => {
        if (!swipeHintEl) return;
        swipeHintEl.classList.remove('show', 'ready', 'disabled', 'from-left', 'from-right');
    };

    const isBlockedByOverlay = () => {
        if (biblePageEl.classList.contains('hidden')) return true;
        const dimLayer = DOM.dimLayer || document.getElementById('dimLayer');
        if (dimLayer && dimLayer.classList.contains('active')) return true;
        if (selectControl.colorPopup?.classList.contains('active')) return true;
        if (selectControl.verseMemoPopup?.classList.contains('active')) return true;
        return false;
    };

    const getTouchDist = (t1, t2) => Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const findPinchAnchor = (midY) => {
        const verses = bibleScriptTag.querySelectorAll('[data-verse-no]');
        if (!verses.length) return null;
        let bestEl = null;
        let bestDist = Infinity;
        for (let i = 0; i < verses.length; i++) {
            const rect = verses[i].getBoundingClientRect();
            if (rect.top <= midY && rect.bottom >= midY) {
                return { el: verses[i], ratio: (midY - rect.top) / Math.max(rect.height, 1) };
            }
            const dist = Math.abs((rect.top + rect.bottom) * 0.5 - midY);
            if (dist < bestDist) {
                bestDist = dist;
                bestEl = verses[i];
            }
        }
        if (!bestEl) return null;
        const rect = bestEl.getBoundingClientRect();
        return { el: bestEl, ratio: (midY - rect.top) / Math.max(rect.height, 1) };
    };

    const resetSwipeVisual = (animateBack) => {
        hideSwipeHint();
        bibleScriptTag.classList.remove('is-swiping');
        if (animateBack) {
            bibleScriptTag.classList.add('is-returning');
            bibleScriptTag.style.transform = 'translateX(0)';
            setTimeout(() => {
                bibleScriptTag.classList.remove('is-returning');
                bibleScriptTag.style.transform = '';
            }, 230);
        } else {
            bibleScriptTag.classList.remove('is-returning');
            bibleScriptTag.style.transform = '';
        }
    };

    //Pinch state
    let isPinching = false;
    let wasPinching = false;
    let pinchStartDist = 0;
    let pinchStartFont = 20;
    let pinchLastFont = 20;
    let pinchChanged = false;
    let pinchMidY = 0;
    let pinchAnchor = null;

    //Swipe state
    let swipeTracking = false;
    let swipeStartX = 0;
    let swipeStartY = 0;
    let swipeStartTime = 0;
    let swipeLastDx = 0;
    let swipeAxis = null; // 'x' | 'y' | null
    let swipeAdjPrev = null;
    let swipeAdjNext = null;

    const beginPinch = (touches) => {
        if (swipeTracking && swipeAxis === 'x') resetSwipeVisual(false);
        swipeTracking = false;
        swipeAxis = null;

        isPinching = true;
        wasPinching = true;
        pinchChanged = false;
        pinchStartDist = Math.max(1, getTouchDist(touches[0], touches[1]));
        pinchMidY = (touches[0].clientY + touches[1].clientY) * 0.5;
        pinchStartFont = +(bibleScriptTag.dataset.font || 20);
        pinchLastFont = pinchStartFont;
        pinchAnchor = findPinchAnchor(pinchMidY);
    };

    const finishPinch = () => {
        if (!isPinching) return;
        isPinching = false;
        pinchAnchor = null;
        readerGestureSuppressClickUntil = Date.now() + 350;
        if (pinchChanged) {
            setStored('fontSize', pinchLastFont);
            showHud(`글자 크기 ${pinchLastFont}`, 700);
        } else if (hudEl) {
            hudEl.classList.remove('show');
        }
    };

    //iOS Safari 자체 페이지 핀치 줌 차단(본문 영역 한정)
    const preventSafariGesture = (e) => {
        if (!isBlockedByOverlay() && e.cancelable) e.preventDefault();
    };
    mainEl.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    mainEl.addEventListener('gesturechange', preventSafariGesture, { passive: false });

    mainEl.addEventListener('touchstart', (e) => {
        if (isBlockedByOverlay()) return;

        if (e.touches.length === 2) {
            if (e.cancelable) e.preventDefault();
            beginPinch(e.touches);
            return;
        }

        if (e.touches.length > 2) {
            if (isPinching) finishPinch();
            swipeTracking = false;
            return;
        }

        if (wasPinching) return;

        //텍스트 직접 선택 중에는 스와이프 무시
        const sel = window.getSelection ? window.getSelection().toString() : '';
        if (sel && sel.trim().length > 0) return;

        const t = e.touches[0];
        //화면 좌우 물리 끝단(OS 뒤로가기 제스처 영역)에서 시작한 터치는 무시
        if (t.clientX < 24 || t.clientX > window.innerWidth - 24) return;

        swipeTracking = true;
        swipeStartX = t.clientX;
        swipeStartY = t.clientY;
        swipeStartTime = Date.now();
        swipeLastDx = 0;
        swipeAxis = null;
        swipeAdjPrev = getAdjacentChapter(readerState.bookId, readerState.chapter, -1);
        swipeAdjNext = getAdjacentChapter(readerState.bookId, readerState.chapter, 1);
    }, { passive: false });

    mainEl.addEventListener('touchmove', (e) => {
        if (isPinching && e.touches.length === 2) {
            if (e.cancelable) e.preventDefault();
            const curDist = getTouchDist(e.touches[0], e.touches[1]);
            if (!pinchChanged && Math.abs(curDist - pinchStartDist) < 6) return;

            const scale = curDist / pinchStartDist;
            const targetSize = Math.max(MIN_FONT, Math.min(MAX_FONT, Math.round(pinchStartFont * scale)));

            if (targetSize !== pinchLastFont) {
                pinchLastFont = targetSize;
                pinchChanged = true;
                setFontUI(targetSize);

                //핀치 중인 문단이 화면 밖으로 튀지 않도록 스크롤 위치 보정
                if (pinchAnchor && pinchAnchor.el && pinchAnchor.el.isConnected) {
                    const rect = pinchAnchor.el.getBoundingClientRect();
                    const newY = rect.top + pinchAnchor.ratio * rect.height;
                    mainEl.scrollTop += (newY - pinchMidY);
                }
            }

            if (pinchChanged) {
                const boundTag = targetSize === MIN_FONT ? ' · 최소' : (targetSize === MAX_FONT ? ' · 최대' : '');
                showHud(`글자 크기 ${targetSize}${boundTag}`, 0);
            }
            return;
        }

        if (!swipeTracking || e.touches.length !== 1) return;

        const t = e.touches[0];
        const dx = t.clientX - swipeStartX;
        const dy = t.clientY - swipeStartY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (!swipeAxis) {
            if (absX < 12 && absY < 12) return;
            swipeAxis = absX > absY * 1.2 ? 'x' : 'y';
            if (swipeAxis === 'y') {
                swipeTracking = false;
                return;
            }
        }

        if (swipeAxis === 'x') {
            if (e.cancelable) e.preventDefault();
            swipeLastDx = dx;
            const goingPrev = dx > 0;
            const targetAdj = goingPrev ? swipeAdjPrev : swipeAdjNext;

            //끝장에서는 저항감을 더 강하게 줘서 한계감을 전달
            const factor = targetAdj ? 0.35 : 0.16;
            const maxShift = targetAdj ? 54 : 24;
            const damped = Math.sign(dx) * Math.min(maxShift, absX * factor);

            bibleScriptTag.classList.remove('is-returning', 'slide-from-left', 'slide-from-right');
            bibleScriptTag.classList.add('is-swiping');
            bibleScriptTag.style.transform = `translateX(${damped}px)`;

            if (swipeHintEl) {
                const label = targetAdj
                    ? (goingPrev
                        ? `‹ ${formatChapterNumLabel(targetAdj.bookId, targetAdj.chapter)}`
                        : `${formatChapterNumLabel(targetAdj.bookId, targetAdj.chapter)} ›`)
                    : (goingPrev ? '‹ 첫 장' : '마지막 장 ›');
                swipeHintEl.textContent = label;
                swipeHintEl.classList.toggle('from-left', goingPrev);
                swipeHintEl.classList.toggle('from-right', !goingPrev);
                swipeHintEl.classList.add('show');
                swipeHintEl.classList.toggle('disabled', !targetAdj);
                swipeHintEl.classList.toggle('ready', Boolean(targetAdj) && absX >= SWIPE_COMMIT_PX);
            }
        }
    }, { passive: false });

    const handleTouchEnd = (e, cancelled) => {
        if (isPinching && e.touches.length < 2) {
            finishPinch();
        }
        if (e.touches.length === 0) {
            wasPinching = false;
        }

        if (!swipeTracking) return;
        const wasHorizontal = swipeAxis === 'x';
        const dx = swipeLastDx;
        const elapsed = Date.now() - swipeStartTime;
        const adjPrev = swipeAdjPrev;
        const adjNext = swipeAdjNext;

        swipeTracking = false;
        swipeAxis = null;
        swipeLastDx = 0;

        if (!wasHorizontal) return;

        readerGestureSuppressClickUntil = Date.now() + 350;
        const absX = Math.abs(dx);
        const shouldCommit = !cancelled && (absX >= SWIPE_COMMIT_PX || (absX >= SWIPE_FLICK_PX && elapsed < SWIPE_FLICK_MS));

        if (shouldCommit) {
            const goingPrev = dx > 0;
            const targetAdj = goingPrev ? adjPrev : adjNext;
            if (targetAdj) {
                resetSwipeVisual(false);
                navigateAdjacentChapter(goingPrev ? -1 : 1, goingPrev ? 'prev' : 'next');
            } else {
                resetSwipeVisual(true);
                showToast(goingPrev ? '이 권의 첫 장입니다.' : '이 권의 마지막 장입니다.');
            }
        } else {
            resetSwipeVisual(true);
        }
    };

    mainEl.addEventListener('touchend', (e) => handleTouchEnd(e, false), { passive: true });
    mainEl.addEventListener('touchcancel', (e) => handleTouchEnd(e, true), { passive: true });
})();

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
