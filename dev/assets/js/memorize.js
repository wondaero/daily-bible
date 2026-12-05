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
