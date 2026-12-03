/**
 * data/bible/han/*.json을 바탕으로 암송 페이지 데이터(data/memorize.json)를 생성·검증한다.
 *
 *   node tools/build-memorize.js
 *
 * 구성:
 *   1) 장별 암송 (마태복음 5~7장, 시편 1편·23편 — 한 절씩 개별 암송 항목)
 *   2) 주제별 말씀 암송 60구절 (A~E 5시리즈 × 12구절)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'bible', 'meta.json'), 'utf8'));
const bookCache = new Map();

function loadHanBook(bookId) {
    if (!bookCache.has(bookId)) {
        const p = path.join(ROOT, 'data', 'bible', 'han', `${bookId}.json`);
        bookCache.set(bookId, JSON.parse(fs.readFileSync(p, 'utf8')));
    }
    return bookCache.get(bookId);
}

function getChapterVerses(bookId, chapter) {
    const book = loadHanBook(bookId);
    const list = book[String(chapter)];
    if (!Array.isArray(list) || !list.length) {
        throw new Error(`장을 찾을 수 없음: bookId=${bookId}, chapter=${chapter}`);
    }
    return list;
}

function formatRef(bookId, chapter, verseNos) {
    const name = meta[bookId - 1].name;
    if (!verseNos || !verseNos.length) {
        const unit = bookId === 19 ? '편' : '장';
        return `${name} ${chapter}${unit}`;
    }
    if (verseNos.length === 1) {
        return `${name} ${chapter}:${verseNos[0]}`;
    }
    const isContiguous = verseNos.every((v, idx) => idx === 0 || v === verseNos[idx - 1] + 1);
    const suffix = isContiguous
        ? `${verseNos[0]}-${verseNos[verseNos.length - 1]}`
        : verseNos.join(',');
    return `${name} ${chapter}:${suffix}`;
}

const CHAPTER_GROUPS = [
    { id: 'ch_40_5', bookId: 40, chapter: 5, topic: '산상수훈 1 · 팔복과 빛과 소금' },
    { id: 'ch_40_6', bookId: 40, chapter: 6, topic: '산상수훈 2 · 주기도문과 염려' },
    { id: 'ch_40_7', bookId: 40, chapter: 7, topic: '산상수훈 3 · 구하라 찾으라 두드리라' },
    { id: 'ch_19_1', bookId: 19, chapter: 1, topic: '복 있는 사람' },
    { id: 'ch_19_23', bookId: 19, chapter: 23, topic: '여호와는 나의 목자시니' },
];

const TOPIC_SERIES = [
    {
        id: 'A',
        code: 'A',
        title: '새로운 삶',
        items: [
            { code: 'A-1', topic: '중심되신 그리스도', bookId: 47, chapter: 5, verses: [17] },
            { code: 'A-2', topic: '중심되신 그리스도', bookId: 48, chapter: 2, verses: [20] },
            { code: 'A-3', topic: '그리스도께 순종', bookId: 45, chapter: 12, verses: [1] },
            { code: 'A-4', topic: '그리스도께 순종', bookId: 43, chapter: 14, verses: [21] },
            { code: 'A-5', topic: '말씀', bookId: 55, chapter: 3, verses: [16] },
            { code: 'A-6', topic: '말씀', bookId: 6, chapter: 1, verses: [8] },
            { code: 'A-7', topic: '기도', bookId: 43, chapter: 15, verses: [7] },
            { code: 'A-8', topic: '기도', bookId: 50, chapter: 4, verses: [6, 7] },
            { code: 'A-9', topic: '교제', bookId: 40, chapter: 18, verses: [20] },
            { code: 'A-10', topic: '교제', bookId: 58, chapter: 10, verses: [24, 25] },
            { code: 'A-11', topic: '증거', bookId: 40, chapter: 4, verses: [19] },
            { code: 'A-12', topic: '증거', bookId: 45, chapter: 1, verses: [16] },
        ],
    },
    {
        id: 'B',
        code: 'B',
        title: '그리스도를 전파함',
        items: [
            { code: 'B-1', topic: '모든 사람이 죄를 범함', bookId: 45, chapter: 3, verses: [23] },
            { code: 'B-2', topic: '모든 사람이 죄를 범함', bookId: 23, chapter: 53, verses: [6] },
            { code: 'B-3', topic: '죄의 형벌', bookId: 45, chapter: 6, verses: [23] },
            { code: 'B-4', topic: '죄의 형벌', bookId: 58, chapter: 9, verses: [27] },
            { code: 'B-5', topic: '그리스도가 형벌을 받음', bookId: 45, chapter: 5, verses: [8] },
            { code: 'B-6', topic: '그리스도가 형벌을 받음', bookId: 60, chapter: 3, verses: [18] },
            { code: 'B-7', topic: '선행으로 구원받지 못함', bookId: 49, chapter: 2, verses: [8, 9] },
            { code: 'B-8', topic: '선행으로 구원받지 못함', bookId: 56, chapter: 3, verses: [5] },
            { code: 'B-9', topic: '그리스도를 모셔야 함', bookId: 43, chapter: 1, verses: [12] },
            { code: 'B-10', topic: '그리스도를 모셔야 함', bookId: 66, chapter: 3, verses: [20] },
            { code: 'B-11', topic: '구원의 확신', bookId: 62, chapter: 5, verses: [13] },
            { code: 'B-12', topic: '구원의 확신', bookId: 43, chapter: 5, verses: [24] },
        ],
    },
    {
        id: 'C',
        code: 'C',
        title: '하나님을 의뢰함',
        items: [
            { code: 'C-1', topic: '성령', bookId: 46, chapter: 3, verses: [16] },
            { code: 'C-2', topic: '성령', bookId: 46, chapter: 2, verses: [12] },
            { code: 'C-3', topic: '능력', bookId: 23, chapter: 41, verses: [10] },
            { code: 'C-4', topic: '능력', bookId: 50, chapter: 4, verses: [13] },
            { code: 'C-5', topic: '성실', bookId: 25, chapter: 3, verses: [22, 23] },
            { code: 'C-6', topic: '성실', bookId: 4, chapter: 23, verses: [19] },
            { code: 'C-7', topic: '평안', bookId: 23, chapter: 26, verses: [3] },
            { code: 'C-8', topic: '평안', bookId: 60, chapter: 5, verses: [7] },
            { code: 'C-9', topic: '공급', bookId: 45, chapter: 8, verses: [32] },
            { code: 'C-10', topic: '공급', bookId: 50, chapter: 4, verses: [19] },
            { code: 'C-11', topic: '유혹에서 도우심', bookId: 58, chapter: 2, verses: [18] },
            { code: 'C-12', topic: '유혹에서 도우심', bookId: 19, chapter: 119, verses: [9, 11] },
        ],
    },
    {
        id: 'D',
        code: 'D',
        title: '그리스도 제자의 자격',
        items: [
            { code: 'D-1', topic: '그리스도를 첫자리에 모심', bookId: 40, chapter: 6, verses: [33] },
            { code: 'D-2', topic: '그리스도를 첫자리에 모심', bookId: 42, chapter: 9, verses: [23] },
            { code: 'D-3', topic: '죄에서 떠남', bookId: 62, chapter: 2, verses: [15, 16] },
            { code: 'D-4', topic: '죄에서 떠남', bookId: 45, chapter: 12, verses: [2] },
            { code: 'D-5', topic: '견고함', bookId: 46, chapter: 15, verses: [58] },
            { code: 'D-6', topic: '견고함', bookId: 58, chapter: 12, verses: [3] },
            { code: 'D-7', topic: '다른 사람을 섬김', bookId: 41, chapter: 10, verses: [45] },
            { code: 'D-8', topic: '다른 사람을 섬김', bookId: 47, chapter: 4, verses: [5] },
            { code: 'D-9', topic: '후히 드릴 것', bookId: 20, chapter: 3, verses: [9, 10] },
            { code: 'D-10', topic: '후히 드릴 것', bookId: 47, chapter: 9, verses: [6, 7] },
            { code: 'D-11', topic: '세계 비전', bookId: 44, chapter: 1, verses: [8] },
            { code: 'D-12', topic: '세계 비전', bookId: 40, chapter: 28, verses: [19, 20] },
        ],
    },
    {
        id: 'E',
        code: 'E',
        title: '그리스도를 닮아감',
        items: [
            { code: 'E-1', topic: '사랑', bookId: 43, chapter: 13, verses: [34, 35] },
            { code: 'E-2', topic: '사랑', bookId: 62, chapter: 3, verses: [18] },
            { code: 'E-3', topic: '겸손', bookId: 50, chapter: 2, verses: [3, 4] },
            { code: 'E-4', topic: '겸손', bookId: 60, chapter: 5, verses: [5, 6] },
            { code: 'E-5', topic: '순결', bookId: 49, chapter: 5, verses: [3] },
            { code: 'E-6', topic: '순결', bookId: 60, chapter: 2, verses: [11] },
            { code: 'E-7', topic: '정직', bookId: 3, chapter: 19, verses: [11] },
            { code: 'E-8', topic: '정직', bookId: 44, chapter: 24, verses: [16] },
            { code: 'E-9', topic: '믿음', bookId: 58, chapter: 11, verses: [6] },
            { code: 'E-10', topic: '믿음', bookId: 45, chapter: 4, verses: [20, 21] },
            { code: 'E-11', topic: '선행', bookId: 48, chapter: 6, verses: [9, 10] },
            { code: 'E-12', topic: '선행', bookId: 40, chapter: 5, verses: [16] },
        ],
    },
];

let totalChapterVerses = 0;
const chapters = CHAPTER_GROUPS.map(ch => {
    const list = getChapterVerses(ch.bookId, ch.chapter);
    const items = list.map(v => {
        const vNo = Number(v.VerseNo);
        totalChapterVerses++;
        return {
            id: `${ch.id}_v${vNo}`,
            bookId: ch.bookId,
            chapter: ch.chapter,
            verses: [vNo],
            ref: formatRef(ch.bookId, ch.chapter, [vNo]),
            lines: [{ no: vNo, text: v.BibleScript }],
        };
    });
    return {
        id: ch.id,
        bookId: ch.bookId,
        chapter: ch.chapter,
        title: formatRef(ch.bookId, ch.chapter),
        topic: ch.topic,
        items,
    };
});

let totalTopicVerses = 0;
const series = TOPIC_SERIES.map(s => ({
    id: s.id,
    code: s.code,
    title: s.title,
    items: s.items.map(item => {
        const list = getChapterVerses(item.bookId, item.chapter);
        const byNo = new Map(list.map(v => [Number(v.VerseNo), v.BibleScript]));
        const lines = item.verses.map(vNo => {
            const text = byNo.get(vNo);
            if (!text) {
                throw new Error(`절을 찾을 수 없음: ${item.code} book=${item.bookId} ch=${item.chapter} v=${vNo}`);
            }
            return { no: vNo, text };
        });
        totalTopicVerses++;
        return {
            id: `topic_${item.code.replace('-', '')}`,
            code: item.code,
            topic: item.topic,
            bookId: item.bookId,
            chapter: item.chapter,
            verses: item.verses,
            ref: formatRef(item.bookId, item.chapter, item.verses),
            lines,
        };
    }),
}));

if (totalTopicVerses !== 60) {
    throw new Error(`주제별 구절 수 불일치: ${totalTopicVerses}`);
}

const outPath = path.join(ROOT, 'data', 'memorize.json');
fs.writeFileSync(outPath, JSON.stringify({ chapters, series }, null, 2), 'utf8');
console.log(`생성 완료: data/memorize.json (장별 ${chapters.length}편 ${totalChapterVerses}절 + 주제별 ${totalTopicVerses}구절 = 총 ${totalChapterVerses + totalTopicVerses}개, ${(fs.statSync(outPath).size / 1024).toFixed(1)}KB)`);
