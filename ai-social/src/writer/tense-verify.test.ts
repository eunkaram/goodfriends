/** ai-social-tense-distort: 시점 왜곡이 verifyDraft에서 고쳐 쓰기·삭제로 이어지는지 (LLM 모킹) */
import { describe, it, expect } from 'vitest';
import { verifyDraft } from './verify.js';
import type { Draft, DraftSentence } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';

const S = (text: string, cardIds: string[] = []): DraftSentence => ({ text, cardIds });
const GOOD = S('릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', ['F1']);
const OTHER = S('새 방법이 MMLU에서 12% 향상됐다고 한다.', ['F3']);
const REAL = '이 과정에서 gpu_memory_utilization 기본값 0.92로 설정해 추정 오차를 흡수할 8%의 여유 공간을 남겼습니다.';
const PAST_QUOTE = 'Previously gpu_memory_utilization defaulted to 0.92, leaving 8% headroom.';

function bundle() {
  const b = makeBundle();
  b.sources[0].text += ` ${PAST_QUOTE}`;
  return b;
}
const draft = (): Draft => ({
  title: 'Ollama 새 버전을 읽다가',
  sections: [
    { factIds: ['F1', 'F2', 'F3'], paragraphs: [[GOOD, S(REAL)]] },
    { factIds: ['F1', 'F2', 'F3'], paragraphs: [[OTHER]] },
  ],
});

function llm(fixer: (m: any) => string, note = 'S1 원문이 이전 기본값 0.92와 8% 여유 공간을 직접 서술') {
  return mockLlm((m) => {
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\](.*)$/gm)];
      return JSON.stringify({
        reviews: lines.map((l) => {
          const text = l[3].trim();
          const past = text.includes('0.92');
          return {
            i: Number(l[1]), sentence: text, cardIds: [], factual: true, noNewClaim: true, verdict: 'supported', note: past ? note : 'n',
            ...(past ? { quote: PAST_QUOTE, sourceId: 'S1' } : {}),
          };
        }),
      });
    }
    if (sys(m).includes('고치는 중')) return fixer(m);
    return undefined;
  });
}
const all = (d: Draft) => JSON.stringify(d.sections.map((s) => s.paragraphs.map((p) => p.map((x) => x.text))));

describe('시점 왜곡: 이전 기본값을 현재처럼 쓴 문장 (verifyDraft)', () => {
  it('supported 판정이어도 시점 왜곡으로 걸려 이전 표지가 붙은 문장으로 고쳐진다', async () => {
    const l = llm(() => JSON.stringify({ action: 'rewrite', text: '이전에는 gpu_memory_utilization 기본값이 0.92라서 8%의 여유 공간을 남겼습니다.' }));
    const r = await verifyDraft(bundle(), draft(), persona, { llm: l, style: null });
    expect(r.review.fixes.some((f) => f.before === REAL && f.reasons.join().includes('시점 왜곡'))).toBe(true);
    expect(all(r.draft)).toContain('이전에는 gpu_memory_utilization 기본값이 0.92라서');
    expect(all(r.draft)).not.toContain('기본값 0.92로 설정해');
    const fixCall = l.calls.find((c) => sys(c.messages).includes('고치는 중'))!;
    expect(sys(fixCall.messages)).toContain('시점 왜곡(distorted)');
  });
  it('고칠 수 없으면(삭제) 본문에서 사라진다', async () => {
    const l = llm(() => JSON.stringify({ action: 'delete' }));
    const r = await verifyDraft(bundle(), draft(), persona, { llm: l, style: null });
    expect(all(r.draft)).not.toContain('기본값 0.92로 설정해');
  });
  it('리뷰어가 distorted로 판정하고 note가 이전 값을 가리키면 사유가 "시점 왜곡"으로 구분된다', async () => {
    const l = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\](.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => {
          const text = x[3].trim();
          return { i: Number(x[1]), sentence: text, cardIds: [], factual: true, noNewClaim: true, verdict: text.includes('0.92') ? 'distorted' : 'supported', note: text.includes('0.92') ? '이전 값을 현재 시점으로 씀' : 'n' };
        }) });
      }
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      return undefined;
    });
    const r = await verifyDraft(bundle(), draft(), persona, { llm: l, style: null });
    const fx = r.review.fixes.find((f) => f.before === REAL)!;
    expect(fx.reasons.join()).toContain('시점 왜곡');
    expect(fx.reasons.join()).not.toContain('조건 왜곡');
  });
});
