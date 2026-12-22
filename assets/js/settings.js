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
                if (!jsonObj || typeof jsonObj !== 'object' || Array.isArray(jsonObj)) {
                    throw new Error('Invalid backup root');
                }

                const hasHistory = Array.isArray(jsonObj.history);
                const hasVerse = Array.isArray(jsonObj.verse);
                if (!hasHistory && !hasVerse) {
                    throw new Error('Missing history/verse arrays');
                }

                const validHistory = hasHistory
                    ? jsonObj.history.filter(r => r && typeof r === 'object' && typeof r.id === 'string' && r.id.trim() !== '')
                    : [];
                const validVerse = hasVerse
                    ? jsonObj.verse.filter(r => r && typeof r === 'object' && typeof r.id === 'string' && r.id.trim() !== '')
                    : [];

                if (hasHistory && jsonObj.history.length > 0 && validHistory.length === 0) {
                    throw new Error('Invalid history records');
                }
                if (hasVerse && jsonObj.verse.length > 0 && validVerse.length === 0) {
                    throw new Error('Invalid verse records');
                }

                const promiseArr = [];

                if (validHistory.length > 0) {
                    promiseArr.push(new Promise((resolve, reject) => {
                        indexeddb.query('m', validHistory, {
                            overwrite: true,
                            success: resolve,
                            error: reject
                        });
                    }));
                }
                if (validVerse.length > 0) {
                    //구버전 맥체인 절 범위 키('42b1:1~38:5')도 표준 키('42b1:5')로 정규화해서 복원한다
                    const normalizedVerses = typeof normalizeVerseRecords === 'function'
                        ? normalizeVerseRecords(validVerse)
                        : validVerse;

                    promiseArr.push(new Promise((resolve, reject) => {
                        versedb.query('m', normalizedVerses, {
                            overwrite: true,
                            success: resolve,
                            error: reject
                        });
                    }));
                }

                if (promiseArr.length === 0) {
                    DOM.loadingLayer.classList.remove('active');
                    alert('복원할 기록이 비어 있는 백업 파일입니다.');
                    return;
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
        setFontUI(newValue, true);
    });
});

function setFontUI(val, preserveScroll = false) {
    const biblePage = document.getElementById('biblePage');
    const mainEl = DOM.biblePageMain || document.getElementById('biblePageMain');
    const shouldAnchor = preserveScroll && biblePage && !biblePage.classList.contains('hidden') && mainEl && mainEl.scrollTop > 0;
    const anchor = shouldAnchor ? findTopVisibleVerse(mainEl) : null;

    document.querySelectorAll('[data-font]').forEach((t) => {
        t.dataset.font = val;
        t.style.setProperty('--verse-font-size', `${val}px`);
    });

    if (anchor) {
        const nextTop = anchor.el.getBoundingClientRect().top;
        const delta = nextTop - anchor.top;
        if (Math.abs(delta) >= 1) mainEl.scrollTop += delta;
    }

    const indicator = DOM.fontSizeIndicator || document.getElementById('fontSizeIndicator');
    if (indicator) indicator.textContent = val;
}

const LINE_HEIGHT_DEFAULT = 1.8;
const LINE_HEIGHT_MIN = 1.3;
const LINE_HEIGHT_MAX = 2.6;

function normalizeLineHeight(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return LINE_HEIGHT_DEFAULT;
    const clamped = Math.max(LINE_HEIGHT_MIN, Math.min(LINE_HEIGHT_MAX, num));
    return Math.round(clamped * 10) / 10;
}

function getLineHeightLabel(val) {
    if (val <= 1.55) return '좁게';
    if (val <= 1.95) return '보통';
    if (val <= 2.3) return '넓게';
    return '아주 넓게';
}

function findTopVisibleVerse(mainEl) {
    if (!mainEl) return null;
    const mainTop = mainEl.getBoundingClientRect().top + 8;
    const verses = mainEl.querySelectorAll('#bibleScript > div');
    for (let i = 0; i < verses.length; i++) {
        const rect = verses[i].getBoundingClientRect();
        if (rect.bottom > mainTop) {
            return { el: verses[i], top: rect.top };
        }
    }
    return null;
}

function setLineHeightUI(val, preserveScroll = false) {
    const safeVal = normalizeLineHeight(val);
    const padY = Math.max(7, Math.min(22, Math.round(6 + (safeVal - 1.3) * 14)));
    const biblePage = document.getElementById('biblePage');
    const mainEl = DOM.biblePageMain || document.getElementById('biblePageMain');
    const shouldAnchor = preserveScroll && biblePage && !biblePage.classList.contains('hidden') && mainEl && mainEl.scrollTop > 0;
    const anchor = shouldAnchor ? findTopVisibleVerse(mainEl) : null;

    document.querySelectorAll('[data-font]').forEach((t) => {
        t.dataset.lineHeight = safeVal.toFixed(1);
        t.style.setProperty('--verse-line-height', safeVal.toFixed(1));
        t.style.setProperty('--verse-pad-y', `${padY}px`);
    });

    if (anchor) {
        const nextTop = anchor.el.getBoundingClientRect().top;
        const delta = nextTop - anchor.top;
        if (Math.abs(delta) >= 1) mainEl.scrollTop += delta;
    }

    const indicator = DOM.lineHeightIndicator || document.getElementById('lineHeightIndicator');
    if (indicator) indicator.textContent = safeVal.toFixed(1);

    const desc = DOM.lineHeightDesc || document.getElementById('lineHeightDesc');
    if (desc) desc.textContent = getLineHeightLabel(safeVal);

    document.querySelectorAll('[data-id="setLineHeightPreset"]').forEach((btn) => {
        const isMatch = Math.abs(Number(btn.dataset.value) - safeVal) < 0.01;
        btn.classList.toggle('active', isMatch);
    });
}

function closeReaderViewPopover() {
    const pop = DOM.readerViewPopover || document.getElementById('readerViewPopover');
    const btn = DOM.readerViewBtn || document.getElementById('readerViewBtn');
    if (pop) pop.classList.add('hidden');
    if (btn) {
        btn.classList.remove('active');
        btn.setAttribute('aria-expanded', 'false');
    }
}

function toggleReaderViewPopover() {
    const pop = DOM.readerViewPopover || document.getElementById('readerViewPopover');
    const btn = DOM.readerViewBtn || document.getElementById('readerViewBtn');
    if (!pop || !btn) return;
    const willOpen = pop.classList.contains('hidden');
    pop.classList.toggle('hidden', !willOpen);
    btn.classList.toggle('active', willOpen);
    btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
}

const readerViewBtnEl = document.getElementById('readerViewBtn');
if (readerViewBtnEl) {
    readerViewBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleReaderViewPopover();
    });
}

document.addEventListener('click', (e) => {
    const pop = DOM.readerViewPopover || document.getElementById('readerViewPopover');
    if (!pop || pop.classList.contains('hidden')) return;
    const btn = DOM.readerViewBtn || document.getElementById('readerViewBtn');
    const configBar = document.getElementById('configWrapper');
    if (pop.contains(e.target) || (btn && btn.contains(e.target)) || (configBar && configBar.contains(e.target))) return;
    closeReaderViewPopover();
    const mainEl = DOM.biblePageMain || document.getElementById('biblePageMain');
    if (mainEl && mainEl.contains(e.target)) {
        e.stopPropagation();
    }
}, true);

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeReaderViewPopover();
});

document.querySelectorAll('[data-id="setLineHeightBtn"]').forEach((b) => {
    b.addEventListener('click', (e) => {
        const target = document.querySelector('[data-font]');
        const step = Number(e.currentTarget.dataset.step);
        const curVal = Number(target && target.dataset.lineHeight) || LINE_HEIGHT_DEFAULT;
        const rawNext = step === 0 ? LINE_HEIGHT_DEFAULT : Math.round((curVal + step) * 10) / 10;

        if (rawNext < LINE_HEIGHT_MIN) {
            showToast('최소 줄간격입니다.');
            return;
        }
        if (rawNext > LINE_HEIGHT_MAX) {
            showToast('최대 줄간격입니다.');
            return;
        }

        setStored('lineHeight', rawNext.toFixed(1));
        setLineHeightUI(rawNext, true);
    });
});

document.querySelectorAll('[data-id="setLineHeightPreset"]').forEach((b) => {
    b.addEventListener('click', (e) => {
        const nextVal = normalizeLineHeight(e.currentTarget.dataset.value);
        setStored('lineHeight', nextVal.toFixed(1));
        setLineHeightUI(nextVal, true);
    });
});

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
