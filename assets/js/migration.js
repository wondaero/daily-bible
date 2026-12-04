//맥체인 절 범위 읽기('42b1:1~38:5')로 저장된 구절 키를 일반 성경과 동일한 표준 키('42b1:5')로 정규화한다
function normalizeVerseId(id) {
    if (typeof id !== 'string') return id;
    const legacyMatch = /^(\d+b\d+):[^:]+:(\d+)$/.exec(id);
    return legacyMatch ? `${legacyMatch[1]}:${legacyMatch[2]}` : id;
}

function mergeVerseRecords(base, incoming) {
    const merged = { ...base, ...incoming, id: normalizeVerseId(incoming.id || base.id) };
    const color = base.color || incoming.color;
    if (color) merged.color = color;
    else delete merged.color;

    const memoMap = new Map();
    const extraMemos = [];
    const addMemos = (list) => {
        if (!Array.isArray(list)) return;
        list.forEach(m => {
            if (m && m.memoId !== undefined && m.memoId !== null) {
                memoMap.set(m.memoId, m);
            } else if (m) {
                extraMemos.push(m);
            }
        });
    };
    addMemos(base.memos);
    addMemos(incoming.memos);

    if (memoMap.size || extraMemos.length) {
        merged.memos = [
            ...[...memoMap.values()].sort((a, b) => a.memoId - b.memoId),
            ...extraMemos,
        ];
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
                const legacyIds = [];
                const affectedCanonicalIds = new Set();

                records.forEach(r => {
                    if (!r || typeof r.id !== 'string') return;
                    const canonicalId = normalizeVerseId(r.id);
                    if (canonicalId !== r.id) {
                        legacyIds.push(r.id);
                        affectedCanonicalIds.add(canonicalId);
                    }
                });

                if (legacyIds.length === 0) return;

                // 영향 받는 키만 안전하게 병합(put) 후 구버전 키만 제거(delete). 나머지 레코드는 일절 건드리지 않는다.
                const relevant = records.filter(r =>
                    r && typeof r.id === 'string' && affectedCanonicalIds.has(normalizeVerseId(r.id))
                );
                const merged = normalizeVerseRecords(relevant);
                merged.forEach(rec => store.put(rec));
                legacyIds.forEach(oldId => store.delete(oldId));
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