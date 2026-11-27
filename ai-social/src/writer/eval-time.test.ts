/** ai-social-eval-time: 재평가는 바뀐 항목(+새 병합문)만 리뷰어에 보낸다 — 호출 수·입력 항목 수를 잠근다 */
import { describe, it, expect } from 'vitest';
import { reviewKey, verifyDraft, type ReviewEntry } from './verify.js';
import type { Draft, DraftSentence } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';

const S = (text: string): DraftSentence => ({ text, cardIds: [] });

// 서로 겹치지 않는 설명·의견(voice) 문장 45개(15개씩 3절): 리뷰 배치(20개) 기준 첫 평가는 3호출
// 문장끼리 핵심어·글자 쌍이 겹치지 않게 낱말을 음절 조합으로 만든다(근접 중복 정리·재진술 후보가 되지 않게)
const SYL = ['가', '나', '다', '라', '마', '바', '사', '아', '자', '차', '카', '타', '파', '하'];
const MID = ['곰', '눈', '돌', '랑', '물', '밤', '솔', '율', '종', '춤', '쿵', '탑', '풀', '흙'];
const word = (n: number) => `${SYL[n % 14]}${MID[Math.floor(n / 14) % 14]}${SYL[(n * 5 + 3) % 14]}${MID[(n * 3 + 1) % 14]}`;
const TAIL = ['궁금한 대목입니다.', '살펴볼 만합니다.', '판단이 갈립니다.', '확인할 부분입니다.', '다시 보고 싶습니다.', '취향을 탑니다.'];
function sectionSentences(sec: number): string[] {
  return Array.from({ length: 15 }, (_, i) => {
    const n = sec * 15 + i;
    return `${word(n)}와 ${word(n + 50)}는 ${word(n + 100)}를 두고 ${TAIL[n % 6]}`;
  });
}
const BAD = sectionSentences(1)[4];
const FIXED = `${word(300)}이고 ${word(301)}도 ${word(302)}와 맞물려 쓰입니다.`;

// 최종 관문(출처 2곳)용 근거 문장 2개: 리뷰어 모킹이 원문 인용을 돌려준다
const FACT1 = 'Ollama v0.12.3이 2026년 11월 4일에 나왔다.';
const FACT2 = '새 방법이 MMLU에서 12% 향상됐다고 보고한다.';
const QUOTE: Record<string, { quote: string; sourceId: string }> = {
  [FACT1]: { quote: 'Ollama v0.12.3 was released on November 4, 2026.', sourceId: 'S1' },
  [FACT2]: { quote: 'The paper reports a 12% improvement on MMLU with the new method.', sourceId: 'S2' },
};

function draft(): Draft {
  const d: Draft = {
    title: '로컬 추론 도구를 둘러보며',
    sections: [0, 1, 2].map((s) => ({ factIds: ['F1', 'F2', 'F3'], paragraphs: [sectionSentences(s).slice(0, 8).map(S), sectionSentences(s).slice(8).map(S)] })),
  };
  d.sections[0].paragraphs[0].unshift({ text: FACT1, cardIds: ['F1'] });
  d.sections[2].paragraphs[0].unshift({ text: FACT2, cardIds: ['F3'] });
  return d;
}
const reviewOf = (i: number, t: string, bad: boolean) => ({ i, sentence: t, verdict: bad ? 'unsupported' : 'supported', factual: !!QUOTE[t], noNewClaim: QUOTE[t] ? null : !bad, cardIds: [], note: bad ? '근거 없음' : 'n', ...(QUOTE[t] ?? {}) });

/** 재진술 쌍 판정: 전부 keep */
const keepAll = (m: Parameters<typeof usr>[0]) => JSON.stringify({ results: [...usr(m).matchAll(/^(\d+)\.\nA: /gm)].map((l) => ({ id: Number(l[1]), action: 'keep' })) });

function setup() {
  const reviewerLists: string[][] = [];
  let badSeen = 0;
  const llm = mockLlm((m) => {
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\](?: \[[^\]]*\])* (.*)$/gm)];
      reviewerLists.push(lines.map((l) => l[2].trim()));
      return JSON.stringify({
        reviews: lines.map((l) => {
          const t = l[2].trim();
          const bad = t === BAD && ++badSeen === 1; // 첫 판정에서만 위반
          return reviewOf(Number(l[1]), t, bad);
        }),
      });
    }
    if (sys(m).includes('지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'rewrite', text: FIXED });
    if (sys(m).includes('재진술 검수자')) return keepAll(m);
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
    return undefined;
  });
  return { llm, reviewerLists };
}

describe('ai-social-eval-time: 재평가 범위', () => {
  it('고친 문장 1개만 재평가에 보낸다(첫 평가는 전체 3호출, 재평가는 1호출·1항목)', async () => {
    const { llm, reviewerLists } = setup();
    const r = await verifyDraft(makeBundle(), draft(), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.fixes.length).toBeGreaterThanOrEqual(1);
    expect(r.draft.sections.flatMap((s) => s.paragraphs.flat()).map((x) => x.text)).toContain(FIXED);
    // 첫 평가: 제목+문장 전체를 20개씩 3호출
    const first = reviewerLists.slice(0, 3);
    expect(first.map((l) => l.length).slice(0, 2)).toEqual([20, 20]);
    const n = first.flat().length;
    expect(n).toBeGreaterThan(40);
    // 재평가: 바뀐 문장(FIXED) + 같은 절 바로 앞(문맥)·뒤(앞이 바뀌어 캐시 무효) 문장만 1호출(전체를 다시 보냈다면 라운드마다 3호출·n항목)
    const later = reviewerLists.slice(3);
    expect(later.length).toBeGreaterThanOrEqual(1);
    const sec1 = sectionSentences(1);
    const list = later[0];
    expect(list).toContain(FIXED);
    expect(list).toContain(sec1[3]); // 앞 문장(문맥)
    expect(list).toContain(sec1[5]); // 뒤 문장(앞 문장이 바뀌었으니 재판정)
    expect(list.indexOf(sec1[3])).toBeLessThan(list.indexOf(FIXED));
    expect(list.indexOf(FIXED)).toBeLessThan(list.indexOf(sec1[5]));
    expect(list.length).toBeLessThanOrEqual(3 + 6); // 문맥 3 + sameAs 기회용 캐시 문장 상한 6
    expect(later.length).toBe(1); // 호출은 1회
    expect(reviewerLists.flat().length).toBeLessThan(n + 12);
  });

  it('위반이던 문장은 같은 글자로 남아도 리뷰어에 다시 묻는다(흔들리는 판정을 굳히지 않음)', async () => {
    const reviewerLists: string[][] = [];
    let badSeen = 0;
    const llm = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\](?: \[[^\]]*\])* (.*)$/gm)];
        reviewerLists.push(lines.map((l) => l[2].trim()));
        return JSON.stringify({ reviews: lines.map((l) => { const t = l[2].trim(); const bad = t === BAD && ++badSeen === 1; return reviewOf(Number(l[1]), t, bad); }) });
      }
      if (sys(m).includes('지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'rewrite', text: BAD }); // 같은 문장 그대로
      if (sys(m).includes('재진술 검수자')) return keepAll(m);
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    const r = await verifyDraft(makeBundle(), draft(), persona, { llm, style: null });
    expect(r.status).toBe('passed'); // 두 번째 판정에서 통과
    expect(r.review.fixes.length).toBeGreaterThanOrEqual(1);
    expect(reviewerLists.length).toBeGreaterThanOrEqual(4);
    // 첫 평가 3호출 뒤: 위반이던 문장은 재질문(+앞 문장 문맥), 나머지는 캐시. 앞 문장이 안 바뀌었으므로 뒤 문장은 보내지 않는다
    expect(reviewerLists[3]).toContain(BAD);
    expect(reviewerLists[3]).toContain(sectionSentences(1)[3]);
    expect(reviewerLists[3]).not.toContain(sectionSentences(1)[5]);
    expect(reviewerLists[3].length).toBeLessThanOrEqual(2 + 6);
  });

  it('A 위반→A\' 고침, B("이 경우 …", 통과 캐시): 재평가 목록에 A\'와 B가 함께 들어간다', async () => {
    const A = `${word(400)}와 ${word(401)}는 ${word(402)}를 두고 살펴볼 만합니다.`;
    const A2 = `${word(403)}이고 ${word(404)}도 ${word(405)}와 맞물려 쓰입니다.`;
    const B = `이 경우 ${word(406)}가 ${word(407)}보다 앞섭니다.`;
    const d = draft();
    d.sections[1].paragraphs[0].push(S(A), S(B));
    const lists: string[][] = [];
    let aSeen = 0;
    const llm = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\](?: \[[^\]]*\])* (.*)$/gm)];
        lists.push(lines.map((l) => l[2].trim()));
        return JSON.stringify({ reviews: lines.map((l) => { const t = l[2].trim(); return reviewOf(Number(l[1]), t, t === A && ++aSeen === 1); }) });
      }
      if (sys(m).includes('지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'rewrite', text: A2 });
      if (sys(m).includes('재진술 검수자')) return keepAll(m);
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    await verifyDraft(makeBundle(), d, persona, { llm, style: null });
    const re = lists.find((l, i) => i >= 3 && l.includes(A2))!;
    expect(re).toBeDefined();
    expect(re).toContain(B);
    expect(re.indexOf(A2)).toBeLessThan(re.indexOf(B));
  });

  it('절 경계: 앞 절 마지막 문장 A가 고쳐지면 다음 절 첫 문장 B("이 경우 …")도 재판정 목록에 들어간다', async () => {
    const A = `${word(410)}와 ${word(411)}는 ${word(412)}를 두고 살펴볼 만합니다.`;
    const A2 = `${word(413)}이고 ${word(414)}도 ${word(415)}와 맞물려 쓰입니다.`;
    const B = `이 경우 ${word(416)}가 ${word(417)}보다 앞섭니다.`;
    const d = draft();
    d.sections[1].paragraphs[1].push(S(A)); // 1절 마지막 문장
    d.sections[2].paragraphs[0].unshift(S(B)); // 2절 첫 문장
    const lists: string[][] = [];
    let aSeen = 0;
    const llm = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\](?: \[[^\]]*\])* (.*)$/gm)];
        lists.push(lines.map((l) => l[2].trim()));
        return JSON.stringify({ reviews: lines.map((l) => { const t = l[2].trim(); return reviewOf(Number(l[1]), t, t === A && ++aSeen === 1); }) });
      }
      if (sys(m).includes('지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'rewrite', text: A2 });
      if (sys(m).includes('재진술 검수자')) return keepAll(m);
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    await verifyDraft(makeBundle(), d, persona, { llm, style: null });
    const re = lists.find((l, i) => i >= 3 && l.includes(A2))!;
    expect(re).toBeDefined();
    expect(re).toContain(B);
  });

  it('코드 줄이 바뀌면(삭제·수정) 그 바로 뒤 문장도 재판정 목록에 들어간다(코드 줄이 앞 문장 문맥)', async () => {
    const X = `${word(420)}와 ${word(421)}는 ${word(422)}를 두고 살펴볼 만합니다.`;
    const CODE = '$ ollama serve';
    const B = `이 경우 ${word(426)}가 ${word(427)}보다 앞섭니다.`;
    const d = draft();
    d.sections[1].paragraphs[1].push(S(X), { text: CODE, cardIds: [], code: true }, S(B));
    const lists: string[][] = [];
    let codeSeen = 0;
    const llm = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\](?: \[[^\]]*\])* (.*)$/gm)];
        lists.push(lines.map((l) => l[2].trim()));
        return JSON.stringify({ reviews: lines.map((l) => { const t = l[2].trim(); return reviewOf(Number(l[1]), t, t === CODE && ++codeSeen === 1); }) });
      }
      if (sys(m).includes('지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'delete' });
      if (sys(m).includes('재진술 검수자')) return keepAll(m);
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    await verifyDraft(makeBundle(), d, persona, { llm, style: null });
    const re = lists.filter((_, i) => i >= 3);
    expect(re.some((l) => l.includes(B))).toBe(true);
  });

  it('재평가 목록은 문맥 전용(앞 문장·sameAs 동봉) 문장의 응답이 빠져도 캐시 판정을 유지해 위반으로 보지 않는다(바뀐 항목의 응답 누락은 기존처럼 fail-closed)', async () => {
    const A = `${word(430)}와 ${word(431)}는 ${word(432)}를 두고 살펴볼 만합니다.`;
    const A2 = `${word(433)}이고 ${word(434)}도 ${word(435)}와 맞물려 쓰입니다.`;
    const d = draft();
    d.sections[1].paragraphs[1].push(S(A));
    let aSeen = 0;
    let reeval = false;
    const llm = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\](?: \[[^\]]*\])* (.*)$/gm)];
        const texts = lines.map((l) => l[2].trim());
        const firstReeval = !reeval && texts.includes(A2);
        if (firstReeval) reeval = true;
        // 첫 재평가에서는 문맥 전용 문장(A2 바로 앞 문장)의 응답만 뺀다(뒤 문장 등 바뀐 항목은 답한다)
        return JSON.stringify({ reviews: lines.filter((l) => !firstReeval || l[2].trim() !== sectionSentences(1)[14]).map((l) => { const t = l[2].trim(); return reviewOf(Number(l[1]), t, t === A && ++aSeen === 1); }) });
      }
      if (sys(m).includes('지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'rewrite', text: A2 });
      if (sys(m).includes('재진술 검수자')) return keepAll(m);
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    const r = await verifyDraft(makeBundle(), d, persona, { llm, style: null });
    expect(reeval).toBe(true);
    expect(r.status).toBe('passed'); // 문맥 문장 응답 누락은 위반이 아님
  });

  it('병합 재평가·같은 평가 흐름: sameAs로 묶여 병합된 문장은 새 글자라 1호출로 재평가되고, 목록은 병합문+문맥+peer 상한 이내', async () => {
    const X = `${word(500)}와 ${word(501)}는 ${word(502)}를 두고 살펴볼 만합니다.`;
    const Y = `${word(503)}이고 ${word(504)}도 ${word(505)}와 맞물려 쓰입니다.`;
    const M = `${word(500)}와 ${word(501)}는 ${word(502)}를 두고 살펴볼 만하고, ${word(503)}이고 ${word(504)}도 ${word(505)}와 맞물려 쓰입니다.`;
    const d = draft();
    d.sections[1].paragraphs[1].push(S(X), S(Y));
    const lists: string[][] = [];
    const llm = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\](?: \[[^\]]*\])* (.*)$/gm)];
        const texts = lines.map((l) => l[2].trim());
        lists.push(texts);
        return JSON.stringify({ reviews: lines.map((l) => { const t = l[2].trim(); return { ...reviewOf(Number(l[1]), t, false), ...(t === Y && texts.includes(X) ? { sameAs: texts.indexOf(X) + 1 } : {}) }; }) });
      }
      if (sys(m).includes('하나로 병합하는 중')) return JSON.stringify({ action: 'rewrite', text: M });
      if (sys(m).includes('재진술 검수자')) return keepAll(m);
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return undefined;
    });
    const r = await verifyDraft(makeBundle(), d, persona, { llm, style: null });
    expect(r.review.merges?.length).toBeGreaterThanOrEqual(1);
    const reL = lists.filter((l, i) => i >= 3 && l.includes(M));
    expect(reL.length).toBe(1); // 병합문 재평가는 리뷰어 1호출
    expect(reL[0].length).toBeLessThanOrEqual(1 + 1 + 6); // 병합문 + 앞 문장 문맥 + sameAs peer 상한
  });
});

describe('reviewKey: 입력이 바뀌면 캐시 무효', () => {
  const base: ReviewEntry = { kind: 'sentence', text: '문장입니다.', cardIds: ['F1'], srcIds: ['S1'] };
  const k = (e: ReviewEntry, prev = '') => reviewKey(e, prev);
  it('같은 입력은 같은 키, 글자·카드·출처·연결어·부재 표현·앞 문장이 다르면 다른 키', () => {
    expect(k({ ...base })).toBe(k(base));
    const variants = [
      k({ ...base, text: '다른 문장입니다.' }),
      k({ ...base, cardIds: ['F2'] }),
      k({ ...base, srcIds: ['S2'] }),
      k({ ...base, srcIds: undefined }),
      k({ ...base, connective: { original: '원래', added: ['이 경우'] } }),
      k({ ...base, absence: '문서에 없다' }),
      k({ ...base, kind: 'heading' }),
      k(base, '앞 문장이 바뀜'),
    ];
    for (const v of variants) expect(v).not.toBe(k(base));
    expect(new Set(variants).size).toBe(variants.length);
  });
});
