//맥체인 절 범위 읽기('42b1:1~38:5')로 저장된 구절 키를 일반 성경과 동일한 표준 키('42b1:5')로 정규화한다
function normalizeVerseId(id) {
    if (typeof id !== 'string') return id;
    const legacyMatch = /^(\d+b\d+):[^:]+:(\d+)$/.exec(id);
    return legacyMatch ? `${legacyMatch[1]}:${legacyMatch[2]}` : id;
}

function mergeVerseRecords(base, incoming) {
    const merged = { ...base, id: normalizeVerseId(incoming.id || base.id) };
    const color = base.color || incoming.color;
    if (color) merged.color = color;

    const memoMap = new Map();
    if (Array.isArray(base.memos)) base.memos.forEach(m => memoMap.set(m.memoId, m));
    if (Array.isArray(incoming.memos)) incoming.memos.forEach(m => memoMap.set(m.memoId, m));
    if (memoMap.size) {
        merged.memos = [...memoMap.values()].sort((a, b) => a.memoId - b.memoId);
    }

    return merged;
}

//백업 파일 복원 시 구버전 키가 섞여 있어도 표준 키로 합쳐서 복원한다
function normalizeVerseRecords(records) {
    if (!Array.isArray(records)) return [];
    const byId = new Map();

    records.forEach(rec => {
        if (!rec || !rec.id) return;
        const canonicalId = normalizeVerseId(rec.id);
        const existing = byId.get(canonicalId);
        byId.set(canonicalId, existing ? mergeVerseRecords(existing, rec) : { ...rec, id: canonicalId });
    });

    return [...byId.values()];
}

//version이 1이 최초(즉 2부터 업데이트 구간)
const dbVersionHistory = [
    {
        title: 'version2',
        targetTable: 'MyDailyBible',
        description: '가이드 확장으로 인해 가이드 컬럼추가(기존 데이터는 mccheyne로 변경)',
        updateDate: 20260516,
        fnc: (cursor) => {
            if (/^\d+_\d+_\d+$/.test(String(cursor.value.id)) && !cursor.value.guideId) {
                cursor.update({ ...cursor.value, guideId: 'mccheyne' });
            }
        }
    },
    {
        title: 'version3',
        targetTable: 'BibleVerses',
        description: '형광펜 및 구절 메모용 BibleHighlights 테이블 추가',
        updateDate: 20260620,
        fnc: (cursor) => { }
    },
    {
        title: 'version4',
        targetTable: 'BibleVerses',
        description: '맥체인 절 범위 구절 키(예: 42b1:1~38:5)를 전체 성경 공용 키(42b1:5)로 통일',
        updateDate: 20261202,
        batchFnc: (store) => {
            const req = store.getAll();
            req.onsuccess = () => {
                const records = req.result || [];
                const hasLegacy = records.some(r => r && normalizeVerseId(r.id) !== r.id);
                if (!hasLegacy) return;

                const normalized = normalizeVerseRecords(records);
                store.clear();
                normalized.forEach(rec => store.put(rec));
            };
        }
    },
]

function commonMigration(event, targetTable, migrationStep) {
    const store = event.target.transaction.objectStore(targetTable);
    if (typeof migrationStep.batchFnc === 'function') {
        migrationStep.batchFnc(store);
        return;
    }
    store.openCursor().onsuccess = function (e) {
        const cursor = e.target.result;
        if (cursor) {
            migrationStep.fnc(cursor);
            cursor.continue();
        }
    }
}
function migrate(event, param) {
    const startIdx = Math.max(0, event.oldVersion - 1);
    dbVersionHistory.slice(startIdx).forEach(v => {
        const targetTable = v.targetTable || param.tableNm;
        commonMigration(event, targetTable, v);
    })
}