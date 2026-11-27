/** ai-social-truncation-retry: reasoning 잘림이 끝까지 날 때 회복 가능한 단계는 건너뛰고(글 유지), 필수 단계는 기존대로 실패 */
import { describe, it, expect } from 'vitest';
import { ReasoningTruncatedError } from '../llm/thinking.js';
import { checkClaimSupport, isTruncationError, repairOrphans, skipOnTruncation, verifyDraft, type ReviewReport } from './verify.js';
import { buildCardRefs, type Draft } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';

const cut = () => new ReasoningTruncatedError('reasoning 모드 응답이 토큰 상한(length)에서 끊겼다');
const draft = (): Draft => ({
  title: 'Ollama 새 버전',
  sections: [{ factIds: ['F1', 'F2', 'F3'], paragraphs: [[{ text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1', 'F3'] }]] }],
});

describe('skipOnTruncation', () => {
  it('잘림이면 fallback을 돌려주고 review.skippedStages에 기록', async () => {
    const review: Pick<ReviewReport, 'skippedStages'> = {};
    const logs: string[] = [];
    const out = await skipOnTruncation('편집자 패스', review, { log: (m) => logs.push(m) }, 'orig', async () => { throw cut(); });
    expect(out).toBe('orig');
    expect(review.skippedStages).toEqual([expect.objectContaining({ stage: '편집자 패스' })]);
    expect(logs[0]).toContain('편집자 패스');
  });
  it('잘림이 아닌 오류는 그대로 던진다', async () => {
    await expect(skipOnTruncation('x', {}, {}, 1, async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(isTruncationError(new Error('x'))).toBe(false);
    expect(isTruncationError(cut())).toBe(true);
  });
  it('성공하면 결과를 그대로 돌려주고 기록하지 않는다', async () => {
    const review: Pick<ReviewReport, 'skippedStages'> = {};
    expect(await skipOnTruncation('x', review, {}, 1, async () => 2)).toBe(2);
    expect(review.skippedStages).toBeUndefined();
  });
});

describe('verifyDraft: 단계별 잘림 처리', () => {
  const base = (editor: () => string) => mockLlm((m) => {
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\] (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[2], verdict: 'supported', cardIds: [], note: 'n' })) });
    }
    if (sys(m).includes('마지막으로 읽는 편집자')) return editor();
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    return undefined;
  });

  it('편집자 호출이 잘려도(이미 단계 안에서 흡수) 글은 passed로 계속, 본문 유지', async () => {
    const l = base(() => { throw cut(); });
    const r = await verifyDraft(makeBundle(), draft(), persona, { llm: l });
    expect(l.calls.some((c) => sys(c.messages).includes('마지막으로 읽는 편집자'))).toBe(true);
    expect(r.status).toBe('passed');
    expect(r.draft.sections[0].paragraphs[0].map((s) => s.text)).toEqual(['릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.']);
  });

  it('문맥 이음(repairOrphans) 재평가가 잘려도 throw하지 않고, 미검증 이음 문단은 삭제(기존 실패 규칙)', async () => {
    const d: Draft = {
      title: 'Ollama 새 버전',
      sections: [{ factIds: ['F1', 'F2', 'F3'], paragraphs: [
        [{ text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1', 'F3'] }],
        [{ text: '이러한 변화는 GPT-OSS 모델 지원이 추가된 것이다.', cardIds: ['F2'], orphaned: true }],
      ] }],
    };
    let reviewerCalls = 0;
    const l = mockLlm((m) => {
      if (sys(m).includes('다시 이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: 'Ollama에 GPT-OSS 모델 지원이 추가됐다. [F2]' });
      if (sys(m).includes('팩트체크 리뷰어')) { reviewerCalls++; throw cut(); }
      return undefined;
    });
    const r = await repairOrphans(d, buildCardRefs(makeBundle()), persona, { llm: l });
    expect(reviewerCalls).toBeGreaterThanOrEqual(1);
    expect(r.removedParagraphs).toBe(1);
    expect(r.draft.sections[0].paragraphs.flat().map((x) => x.text)).toEqual(['릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.']);
  });

  it('verifyDraft: 위반 문장 삭제 뒤 문맥 이음 재평가가 잘려도(미검증 문단 삭제, 섹션이 충분하면) 글은 passed', async () => {
    const first = { text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1', 'F3'] };
    const bad = { text: 'v0.13.0 이 나왔다.', cardIds: ['F1'] };
    const dangling = { text: '이러한 변화는 GPT-OSS 모델 지원이 추가된 것이다.', cardIds: ['F2'] };
    // 이음 실패로 문단이 삭제돼도 섹션이 MIN_SECTIONS_AFTER_REPAIR(2) 이상 남도록 별도 섹션을 둔다
    const other = { text: '논문은 MMLU에서 12% 향상을 보고한다.', cardIds: ['F3'] };
    const d: Draft = { title: 'Ollama 새 버전', sections: [
      { factIds: ['F1', 'F2', 'F3'], paragraphs: [[first, bad], [dangling]] },
      { factIds: ['F3'], paragraphs: [[other]] },
    ] };
    let reviewerCalls = 0;
    let truncated = 0;
    const l = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        reviewerCalls++;
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\] (.*)$/gm)];
        // 이음 재평가는 (미니 초안에 이어 쓴 문단만 들어 있는) 'Ollama에 GPT-OSS' 문장을 포함하는 호출
        if (usr(m).includes('Ollama에 GPT-OSS 모델 지원이 추가됐다')) { truncated++; throw cut(); }
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[2], verdict: x[2].includes('v0.13.0') ? 'unsupported' : 'supported', cardIds: [], note: 'n' })) });
      }
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      if (sys(m).includes('다시 이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: 'Ollama에 GPT-OSS 모델 지원이 추가됐다. [F2]' });
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      return undefined;
    });
    const r = await verifyDraft(makeBundle(), d, persona, { llm: l });
    expect(truncated).toBeGreaterThanOrEqual(1); // 잘림 분기가 실제로 실행됐다
    expect(r.reasons).toEqual([]);
    expect(r.status).toBe('passed');
    // 미검증 이음 문단은 본문에 없다
    expect(r.draft.sections.flatMap((s) => s.paragraphs.flat()).map((x) => x.text).join(' ')).not.toContain('Ollama에 GPT-OSS 모델 지원이 추가됐다');
  });

  it('finish 보강(의견·한계 섹션) 재평가가 잘려도 throw 없이 직전 초안 유지 + skippedStages 기록', async () => {
    const d: Draft = { title: 'Ollama 새 버전', sections: [
      { role: 'intro', factIds: ['F1', 'F3'], paragraphs: [[{ text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1', 'F3'] }]] },
      { role: 'tradeoff', factIds: ['F2'], paragraphs: [[{ text: 'GPT-OSS 모델 지원이 추가됐다.', cardIds: ['F2'] }]] },
    ] };
    let truncated = 0;
    const l = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('정의 문장')) return JSON.stringify({ hasDefinition: true });
      if (sys(m).includes('보강해 쓰는 중')) return '아직 직접 돌려보진 않아서 실제 부담이 얼마나 될지는 모르겠다.';
      if (sys(m).includes('팩트체크 리뷰어')) {
        if (usr(m).includes('아직 직접 돌려보진 않아서')) { truncated++; throw cut(); }
        const lines = [...usr(m).matchAll(/^(\d+)\. \([^)]*\) \[근거: [^\]]*\] (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[2], verdict: 'supported', cardIds: [], note: 'n' })) });
      }
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      return undefined;
    });
    const r = await verifyDraft(makeBundle(), d, persona, { llm: l });
    expect(truncated).toBeGreaterThanOrEqual(1);
    expect(r.review.skippedStages?.map((s) => s.stage)).toContain('정의·의견·README 보강');
    expect(r.draft.sections.flatMap((s) => s.paragraphs.flat()).map((x) => x.text).join(' ')).not.toContain('아직 직접 돌려보진');
  });

  it('필수 단계(claim 지지 검사) 잘림 → 기존대로 throw(파이프라인 폐기)', async () => {
    const l = mockLlm((m) => { if (sys(m).includes('사실 확인 검수자')) throw cut(); return undefined; });
    await expect(verifyDraft(makeBundle(), draft(), persona, { llm: l })).rejects.toBeInstanceOf(ReasoningTruncatedError);
    await expect(checkClaimSupport(['F1'], buildCardRefs(makeBundle()), { llm: l })).rejects.toBeInstanceOf(ReasoningTruncatedError);
  });

  it('필수 단계(최종 리뷰어) 잘림 → throw', async () => {
    const l = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) throw cut();
      return undefined;
    });
    await expect(verifyDraft(makeBundle(), draft(), persona, { llm: l })).rejects.toBeInstanceOf(ReasoningTruncatedError);
  });
});
