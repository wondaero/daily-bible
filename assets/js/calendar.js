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

let calendarSuppressClickUntil = 0;

function animateCalendarSlide(dir) {
    const calEl = DOM.calendar || document.getElementById('calendar');
    if (!calEl || !dir) return;
    calEl.classList.remove('slide-from-right', 'slide-from-left', 'is-swiping', 'is-returning');
    calEl.style.transform = '';
    calEl.style.opacity = '';
    void calEl.offsetWidth;
    const cls = dir === 'next' ? 'slide-from-right' : 'slide-from-left';
    calEl.classList.add(cls);
    calEl.addEventListener('animationend', () => calEl.classList.remove(cls), { once: true });
}

function moveCalendarMonth(delta, animateDir) {
    const yearInput = DOM.yearInput || document.getElementById('yearInput');
    const yearSpan = yearInput?.querySelector('span');
    const monthStrong = yearInput?.querySelector('strong');
    if (!yearSpan || !monthStrong) return;

    const thisYear = +yearSpan.textContent;
    const thisMonth = +monthStrong.textContent;
    const thisDate = new Date(thisYear, thisMonth - 1, 1);

    getCalendar('#calendar', { y: thisDate.getFullYear(), m: thisMonth + delta, d: 1 });
    if (animateDir) animateCalendarSlide(animateDir);
}

document.getElementById('prevMonthBtn').addEventListener('click', () => {
    moveCalendarMonth(-1, 'prev');
});

document.getElementById('nextMonthBtn').addEventListener('click', () => {
    moveCalendarMonth(1, 'next');
});

//달력 카드 좌우 스와이프로 이전 달 / 다음 달 이동
(function initCalendarSwipe() {
    const calSection = document.querySelector('#calendarPage .calendar-section');
    if (!calSection) return;

    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let lastDx = 0;
    let axis = null; // 'x' | 'y' | null
    let tracking = false;

    const resetVisual = (animateBack) => {
        const calEl = DOM.calendar || document.getElementById('calendar');
        if (!calEl) return;
        calEl.classList.remove('is-swiping');
        if (animateBack) {
            calEl.classList.add('is-returning');
            calEl.style.transform = 'translateX(0)';
            calEl.style.opacity = '1';
            setTimeout(() => {
                calEl.classList.remove('is-returning');
                calEl.style.transform = '';
                calEl.style.opacity = '';
            }, 230);
        } else {
            calEl.classList.remove('is-returning');
            calEl.style.transform = '';
            calEl.style.opacity = '';
        }
    };

    calSection.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1) {
            if (tracking && axis === 'x') resetVisual(true);
            tracking = false;
            axis = null;
            return;
        }
        const dimLayer = DOM.dimLayer || document.getElementById('dimLayer');
        if (dimLayer && dimLayer.classList.contains('active')) return;

        const t = e.touches[0];
        //화면 물리적 끝단(OS 뒤로가기 제스처 영역)에서 시작한 터치는 무시
        if (t.clientX < 20 || t.clientX > window.innerWidth - 20) return;

        startX = t.clientX;
        startY = t.clientY;
        startTime = Date.now();
        lastDx = 0;
        axis = null;
        tracking = true;
    }, { passive: true });

    calSection.addEventListener('touchmove', (e) => {
        if (!tracking || e.touches.length !== 1) return;

        const t = e.touches[0];
        const dx = t.clientX - startX;
        const dy = t.clientY - startY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);

        if (!axis) {
            if (absX < 10 && absY < 10) return;
            axis = absX > absY * 1.15 ? 'x' : 'y';
            if (axis === 'y') {
                tracking = false;
                return;
            }
        }

        if (axis === 'x') {
            if (e.cancelable) e.preventDefault();
            lastDx = dx;
            const calEl = DOM.calendar || document.getElementById('calendar');
            if (calEl) {
                calEl.classList.remove('is-returning', 'slide-from-left', 'slide-from-right');
                calEl.classList.add('is-swiping');
                const damped = Math.sign(dx) * Math.min(46, absX * 0.42);
                calEl.style.transform = `translateX(${damped}px)`;
                calEl.style.opacity = String(Math.max(0.55, 1 - absX / 260));
            }
        }
    }, { passive: false });

    const finishSwipe = (cancelled) => {
        if (!tracking) return;
        const wasHorizontal = axis === 'x';
        const dx = lastDx;
        const elapsed = Date.now() - startTime;
        tracking = false;
        axis = null;
        lastDx = 0;

        if (!wasHorizontal) return;

        calendarSuppressClickUntil = Date.now() + 350;
        const absX = Math.abs(dx);
        const shouldCommit = !cancelled && (absX >= 50 || (absX >= 32 && elapsed < 260));

        if (shouldCommit) {
            resetVisual(false);
            if (dx < 0) moveCalendarMonth(1, 'next');
            else moveCalendarMonth(-1, 'prev');
        } else {
            resetVisual(true);
        }
    };

    calSection.addEventListener('touchend', () => finishSwipe(false), { passive: true });
    calSection.addEventListener('touchcancel', () => finishSwipe(true), { passive: true });
})();

document.getElementById('hamburger').addEventListener('click', () => {
    openPopup('menuPopup');
});

/* ==========================================================================
   동행(일별 메모) 팝업 제어
   ========================================================================== */
const textarea = document.querySelector('#memoPopup textarea');
const regMemoBtn = document.getElementById('regMemoBtn');
const regSection = document.getElementById('regSection');
const viewSection = document.getElementById('viewSection');
const modOnBtn = document.getElementById('modOnBtn');
const deleteMemoBtn = document.getElementById('deleteMemoBtn');
const bibleScriptTag = document.getElementById('bibleScript');
const bibleName = document.getElementById('bibleName');

function updateMemoHasIndicator(dateStr, hasContent) {
    const targetTd = getCalendarCell(dateStr);
    const memoBtn = memoBtnEl || document.querySelector('[data-id="memoBtn"]');
    if (memoBtn) memoBtn.classList.toggle('has-memo', hasContent);
    if (targetTd) targetTd.classList.toggle('has-memo', hasContent);
}

modOnBtn.addEventListener('click', () => {
    regSection.classList.remove('hidden');
    if (viewSection) viewSection.classList.add('hidden');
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
    saveMemoForCurrentGuide(thisDate2, memoVal, () => {
        orgTxt = memoVal;
        updateMemoHasIndicator(thisDate2, hasContent);
        closeOverlayViaHistory(() => {
            showToast(hasContent ? '동행 기록을 저장했습니다.' : '동행 기록을 비웠습니다.');
        });
    });
});

if (deleteMemoBtn) {
    deleteMemoBtn.addEventListener('click', () => {
        if (!confirm('이 날짜의 동행 기록을 삭제하시겠습니까?')) return;
        const thisDate2 = document.getElementById('bibleList').dataset.date;
        saveMemoForCurrentGuide(thisDate2, '', () => {
            orgTxt = '';
            textarea.value = '';
            updateMemoHasIndicator(thisDate2, false);
            closeOverlayViaHistory(() => {
                showToast('동행 기록을 삭제했습니다.');
            });
        });
    });
}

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
        const savedMemo = getMemoForGuide(d);
        if (savedMemo.trim() !== '') {
            orgTxt = savedMemo;
            textarea.value = savedMemo;
            textarea.disabled = true;
            regSection.classList.add('hidden');
            if (viewSection) viewSection.classList.remove('hidden');
        } else {
            regSection.classList.remove('hidden');
            if (viewSection) viewSection.classList.add('hidden');
            setTimeout(() => {
                textarea.focus();
            }, 150);
        }
    };

    btn.addEventListener('click', () => {
        openPopup('memoPopup', () => {
            const thisDate = document.getElementById('bibleList').dataset.date;
            const guideShortName = getGuideInfo(currentGuideId).shortName;
            textarea.value = '';
            textarea.removeAttribute('disabled');
            if (viewSection) viewSection.classList.add('hidden');
            regSection.classList.remove('hidden');
            document.querySelector('#memoPopup header').innerHTML = `동행<span>${thisDate.replaceAll('_', '.')} · ${escapeHtml(guideShortName)}</span>`;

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

    if (getMemoForGuide(d).trim() !== '' && memoBtn) {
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
            if (Date.now() < calendarSuppressClickUntil) return;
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

                    if (getMemoForGuide(d).trim() !== '') targetTd.classList.add('has-memo');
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
