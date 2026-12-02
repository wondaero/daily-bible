/**
 * data/bible/meta.json을 바탕으로 365일 성경 읽기 가이드 JSON을 생성한다.
 *
 *   node tools/build-guides.js
 *
 * 생성 파일:
 *   - data/guide/sequential.json     : 창세기~요한계시록 순서대로 1년 1독 (1,189장)
 *   - data/guide/chronological.json  : 성경 시대순(연대기) 1년 1독 (1,189장)
 *   - data/guide/nt_psalms.json      : 신약·시편·잠언 1년 1독 (441장, 하루 1~2장)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'bible', 'meta.json'), 'utf8'));
const GUIDE_DIR = path.join(ROOT, 'data', 'guide');

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const CALENDAR_365 = [];
DAYS_IN_MONTH.forEach((days, mIdx) => {
    for (let d = 1; d <= days; d++) {
        CALENDAR_365.push({ month: mIdx + 1, day: d });
    }
});

//연속된 같은 권 장들을 '1b1-3' 형태로 압축(맥체인 표기법과 100% 호환)
function formatDayReadings(items) {
    const groups = [];
    for (const item of items) {
        const prev = groups[groups.length - 1];
        if (prev && prev.bookId === item.bookId && prev.to + 1 === item.chapter) {
            prev.to = item.chapter;
        } else {
            groups.push({ bookId: item.bookId, from: item.chapter, to: item.chapter });
        }
    }
    return groups
        .map(g => (g.from === g.to ? `${g.bookId}b${g.from}` : `${g.bookId}b${g.from}-${g.to}`))
        .join('/');
}

//전체 장 배열을 365일에 균등 분배
function distributeTo365(chapters) {
    const total = chapters.length;
    const data = [];
    let cursor = 0;

    for (let i = 0; i < 365; i++) {
        const nextCursor = Math.round(((i + 1) * total) / 365);
        const slice = chapters.slice(cursor, nextCursor);
        cursor = nextCursor;

        data.push({
            month: CALENDAR_365[i].month,
            day: CALENDAR_365[i].day,
            readings: formatDayReadings(slice),
        });
    }

    if (cursor !== total) {
        throw new Error(`분배 누락: ${cursor} / ${total}`);
    }
    return data;
}

function bookChapters(bookId, from = 1, to = null) {
    const maxCh = meta[bookId - 1].chapters.length;
    const end = to === null ? maxCh : Math.min(to, maxCh);
    const out = [];
    for (let ch = from; ch <= end; ch++) {
        out.push({ bookId, chapter: ch });
    }
    return out;
}

//1. 순서대로 1년 1독 (창세기 1장 ~ 요한계시록 22장, 1,189장)
const sequentialChapters = [];
for (let bookId = 1; bookId <= 66; bookId++) {
    sequentialChapters.push(...bookChapters(bookId));
}

//2. 성경 시대순(연대기) 1년 1독 (66권 1,189장 전체를 역사 흐름대로 재배열)
const chronologicalOrder = [
    // 태초와 족장 시대 (창세기 1~11 -> 욥기 -> 창세기 12~50)
    [1, 1, 11], [18], [1, 12, 50],
    // 출애굽과 광야 시대
    [2], [3], [4], [5],
    // 가나안 정복과 사사 시대
    [6], [7], [8],
    // 통일 왕국 시대 (사울·다윗·솔로몬 + 시가서)
    [9], [10], [19], [13], [11, 1, 11], [20], [21], [22],
    // 분열 왕국과 선지자들
    [11, 12, 22], [14, 1, 20],
    [31], [29], [32], [30], [28],
    [12, 1, 17], [14, 21, 28],
    [23], [33], [34], [36], [35],
    [12, 18, 25], [14, 29, 36],
    [24], [25],
    // 바벨론 포로 시대
    [26], [27],
    // 포로 귀환과 재건 시대
    [15, 1, 6], [37], [38], [17], [15, 7, 10], [16], [39],
    // 복음서 (예수님의 생애)
    [40], [41], [42], [43],
    // 초대교회와 사도행전·서신서
    [44], [59], [48], [52], [53], [46], [47], [45],
    [49], [50], [51], [57], [54], [56], [60], [61], [55],
    [58], [65], [62], [63], [64],
    // 종말과 새 하늘과 새 땅
    [66],
];

const chronologicalChapters = [];
for (const entry of chronologicalOrder) {
    chronologicalChapters.push(...bookChapters(entry[0], entry[1] || 1, entry[2] || null));
}

//연대기 목록이 1,189장 전체를 중복·누락 없이 포함하는지 검증
const seqKeys = new Set(sequentialChapters.map(c => `${c.bookId}b${c.chapter}`));
const chrKeys = new Set(chronologicalChapters.map(c => `${c.bookId}b${c.chapter}`));
if (chronologicalChapters.length !== sequentialChapters.length || chrKeys.size !== seqKeys.size) {
    throw new Error(`연대기 장 수 불일치: ${chronologicalChapters.length} (고유 ${chrKeys.size}) vs ${sequentialChapters.length}`);
}

//3. 신약 · 시편 · 잠언 1년 1독 (신약 260 + 시편 150 + 잠언 31 = 441장, 하루 1~2장)
const ntPsalmsChapters = [];
for (let bookId = 40; bookId <= 66; bookId++) {
    ntPsalmsChapters.push(...bookChapters(bookId));
}
ntPsalmsChapters.push(...bookChapters(19)); // 시편
ntPsalmsChapters.push(...bookChapters(20)); // 잠언

const outputs = [
    {
        file: 'sequential.json',
        payload: {
            name: '성경 순서대로 1년 1독',
            descript: '창세기부터 요한계시록까지 순서대로 하루 3~4장씩 완독합니다.',
            memo: '',
            data: distributeTo365(sequentialChapters),
        }
    },
    {
        file: 'chronological.json',
        payload: {
            name: '시대순(연대기) 1년 1독',
            descript: '성경 66권 전체를 역사적 사건의 흐름대로 하루 3~4장씩 읽습니다.',
            memo: '',
            data: distributeTo365(chronologicalChapters),
        }
    },
    {
        file: 'nt_psalms.json',
        payload: {
            name: '신약·시편·잠언 1년 1독',
            descript: '신약과 시편·잠언을 하루 1~2장씩 부담 없이 묵상합니다.',
            memo: '',
            data: distributeTo365(ntPsalmsChapters),
        }
    }
];

for (const out of outputs) {
    const outPath = path.join(GUIDE_DIR, out.file);
    fs.writeFileSync(outPath, JSON.stringify(out.payload, null, 2), 'utf8');
    console.log(`생성 완료: data/guide/${out.file} (${out.payload.data.length}일, 첫날: ${out.payload.data[0].readings}, 마지막날: ${out.payload.data[364].readings})`);
}
