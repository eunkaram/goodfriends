/** ai-social-editor-merge: 편집자 repeat 삭제 거절 → 병합 폴백 · 출처 읽기 메타·끊긴 목록 예고 기계 삭제 · 핵심어 토큰화 (LLM 모킹, DTnXx1gFPTo 실측 문장) */
import { describe, it, expect } from 'vitest';
import { restatementScore } from './quality.js';
import {
  dupKeywords, endsWithListLead, isBareListLead, finalEditorPass, isSourceReadingMeta, sectionRestatementCandidates, stripDanglingListLeads, EDITOR_MERGE_MAX, type ReviewReport,
} from './verify.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const SRC = [
  'llama.cpp v1.0.0 release notes',
  'KV cache supports FP8. For MoE models, frequently used experts stay in GPU memory and the remaining data stays in system RAM.',
  'Migrating to v1.0.0 may require code changes. 35 deprecated functions were removed.',
  'Hugging Face access tokens are sent only to huggingface.co by default. llama-server restricts HF_TOKEN to the huggingface.co host.',
].join('\n\n');
const URL1 = 'https://github.com/ggml-org/llama.cpp/releases/tag/v1.0.0';
const bundle = (): ResearchBundle => ({
  category: 'local',
  topic: { title: 'llama.cpp v1.0.0', url: URL1, sourceId: 'github:ggml-org/llama.cpp', publishedAt: null },
  sources: [{ url: URL1, title: 'llama.cpp v1.0.0', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:ggml-org/llama.cpp' }],
  facts: [
    { claim: 'FP8 KV 캐시와 MoE 전문가 배치', quote: 'KV cache supports FP8.', url: URL1, sourceTitle: 'llama.cpp v1.0.0', publishedAt: null },
    { claim: 'MoE 전문가는 GPU, 나머지는 RAM', quote: 'frequently used experts stay in GPU memory and the remaining data stays in system RAM', url: URL1, sourceTitle: 'llama.cpp v1.0.0', publishedAt: null },
  ],
});

const S = (text: string, cardIds: string[] = []): DraftSentence => ({ text, cardIds });
const sec = (role: string, paragraphs: DraftSentence[][], heading?: string) => ({ role, ...(heading ? { heading } : {}), factIds: ['F1', 'F2'], paragraphs });
const newReview = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 0, dedupTrace: { evals: 0, sections: [], merges: [] } });
const texts = (d: Draft, s: number) => d.sections[s].paragraphs.flat().map((x) => x.text);
const num = (d: Draft, text: string): number => d.sections.flatMap((s) => s.paragraphs.flat()).findIndex((x) => x.text === text) + 1;

// DTnXx1gFPTo 실측 문장(표식은 근거 카드로 대체)
const MOE_A = 'KV 캐시는 FP8을 지원하고, MoE 모델의 경우 자주 사용하는 전문가는 GPU 메모리에, 나머지 데이터는 시스템 RAM에 유지하는 방식으로 최적화됨.';
const MOE_B = 'MoE 모델은 메인 데이터를 시스템 RAM에 유지하고 자주 쓰는 전문가(experts)는 GPU 메모리에 두는 방식임.';
const MOE_MERGED = 'KV 캐시는 FP8을 지원하고, MoE 모델의 경우 자주 사용하는 전문가(experts)는 GPU 메모리에, 나머지 메인 데이터는 시스템 RAM에 유지하는 방식으로 최적화됨.';
const MIG_A = 'v1.0.0 마이그레이션 자체가 변경 사항을 요구할 수 있음.';
const MIG_B = 'v1.0.0으로의 마이그레이션 자체가 코드 수정을 요구할 수 있다는 점이 눈에 걸림.';
const MIG_MERGED = 'v1.0.0으로의 마이그레이션 자체가 코드 수정과 변경 사항을 요구할 수 있다는 점이 눈에 걸림.';
const READ_META = '공식 블로그와 릴리스 노트를 읽고 정리한 메모임.';
const LEAD = '릴리스 노트에 적힌 보안 관련 옵션은 이렇습니다.';
const AFTER_LEAD = '서버에 OpenAI 호환 /v1/audio/speech 엔드포인트가 추가되어 텍스트-음성 변환(TTS)을 제공함.';
const INTRO = 'llama.cpp가 v1.0.0을 발표했다는 소식에 자료를 읽음.';
const OPINION = '최종 판단은 직접 배포 환경을 테스트해서 확인해야 함.';

const fixture = (): Draft => ({
  title: 'llama.cpp v1.0.0',
  sections: [
    sec('intro', [[S(INTRO), S(READ_META)]], '들어가며'),
    sec('concept', [[S('FP8 KV 캐시 지원이 추가됨.', ['F1']), S(MOE_A, ['F1']), S(MOE_B, ['F2'])]], '메모리 효율과 MoE 캐시 구조'),
    sec('tradeoff', [[S(MIG_A), S(MIG_B), S(OPINION)]], '걸리는 점과 주의 사항'),
    sec('how', [[S(LEAD), S(AFTER_LEAD, ['F2'])]], '서버 보안'),
  ],
});

type Handlers = { editor: (m: any) => string; merge?: (m: any) => string | undefined };
function llm(h: Handlers) {
  return mockLlm((m) => {
    if (sys(m).includes('마지막으로 읽는 편집자')) return h.editor(m);
    if (sys(m).includes('병합하는 중')) return h.merge?.(m);
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', quote: 'frequently used experts stay in GPU memory and the remaining data stays in system RAM', sourceId: 'S1' })) });
    }
    return undefined;
  });
}
const run = (d: Draft, l: ReturnType<typeof llm>, extra: { callsLeft?: () => number } = {}) => {
  const review = newReview();
  const b = bundle();
  return finalEditorPass(d, buildCardRefs(b), persona, { llm: l, ...extra }, undefined, { sources: b.sources }, review).then((draft) => ({ draft, review }));
};
const mergeReply = (text: string) => () => JSON.stringify({ action: 'rewrite', text });
const marks = (x: DraftSentence) => [...x.cardIds, ...(x.srcIds ?? [])].sort();

describe('편집자 repeat 삭제 거절 → 병합 폴백', () => {
  it('MoE 2연속: 내용어·표식 손실로 거절될 삭제를 한 문장 병합으로 처리(표식 합집합 유지, 병합 LLM 1회)', async () => {
    const d = fixture();
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, MOE_B)] }] }),
      merge: mergeReply(`${MOE_MERGED} [F1][F2]`),
    });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1)).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_MERGED]);
    expect(marks(draft.sections[1].paragraphs[0][1])).toEqual(['F1', 'F2']);
    expect(review.editorPass!.issues[0]).toMatchObject({ kind: 'repeat', status: 'applied', after: MOE_MERGED });
    expect(review.editorPass!.mergeCalls).toBe(1);
    expect(l.calls.filter((c) => sys(c.messages).includes('병합하는 중'))).toHaveLength(1);
    expect(l.calls.filter((c) => sys(c.messages).includes('마지막으로 읽는 편집자'))).toHaveLength(1);
    // 병합 호출 증가량: 병합 1 + 재평가 리뷰어 1
    expect(l.calls.length).toBe(3);
    // 병합문 하나만 남아 GPU 메모리 설명은 1회
    expect(texts(draft, 1).filter((t) => t.includes('GPU 메모리'))).toHaveLength(1);
  });

  it('한계 절: 표식 없는 마이그레이션 반복 2회도 병합돼 1회', async () => {
    const d = fixture();
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MIG_A), action: 'delete', overlaps: [num(d, MIG_B)] }] }),
      merge: mergeReply(MIG_MERGED),
    });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 2)).toEqual([MIG_MERGED, OPINION]);
    expect(review.editorPass!.issues[0].status).toBe('applied');
  });

  it('병합문이 근거 표식을 잃으면 거절하고 원 상태 유지', async () => {
    const d = fixture();
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, MOE_B)] }] }),
      merge: mergeReply(`${MOE_MERGED} [F2]`),
    });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1)).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_A, MOE_B]);
    expect(review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
    expect(review.editorPass!.issues[0].reason).toMatch(/병합 시도 실패: 근거 표식 소실 F1/);
  });

  it('병합문이 새 조건 연결을 만들면 거절하고 원 상태 유지', async () => {
    const d = fixture();
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MIG_A), action: 'delete', overlaps: [num(d, MIG_B)] }] }),
      merge: mergeReply('v1.0.0으로의 마이그레이션 자체가 코드 수정과 변경 사항을 요구하면 눈에 걸림.'),
    });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 2)).toEqual([MIG_A, MIG_B, OPINION]);
    expect(review.editorPass!.issues[0].status).toBe('rejected');
  });

  it('병합문이 새 사실(수치)을 만들면 거절', async () => {
    const d = fixture();
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MIG_A), action: 'delete', overlaps: [num(d, MIG_B)] }] }),
      merge: mergeReply('v1.0.0으로의 마이그레이션 자체가 코드 수정과 변경 사항 35건을 요구할 수 있다는 점이 눈에 걸림.'),
    });
    const { draft } = await run(d, l);
    expect(texts(draft, 2)).toEqual([MIG_A, MIG_B, OPINION]);
  });

  it('호출 예산이 모자라면 병합을 시도하지 않고 거절(병합 호출 0)', async () => {
    const d = fixture();
    let left = 100;
    const l = llm({
      editor: () => { left = 2; return JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MIG_A), action: 'delete', overlaps: [num(d, MIG_B)] }] }); },
      merge: () => { throw new Error('호출되면 안 됨'); },
    });
    const { draft, review } = await run(d, l, { callsLeft: () => left });
    expect(texts(draft, 2)).toEqual([MIG_A, MIG_B, OPINION]);
    expect(review.editorPass!.issues[0].reason).toMatch(/호출 예산 부족/);
    expect(review.editorPass!.mergeCalls ?? 0).toBe(0);
  });

  it('병합 시도는 글 전체 EDITOR_MERGE_MAX회까지', () => {
    expect(EDITOR_MERGE_MAX).toBe(3);
  });

  it('delete가 통과하는 일반 repeat은 병합하지 않는다(호출 증가 없음)', async () => {
    const d = fixture();
    d.sections[2].paragraphs[0].splice(1, 0, S(MIG_A)); // 같은 문장이 두 번: 뒤쪽을 지워도 손실 없음
    const first = d.sections.flatMap((x) => x.paragraphs.flat()).findIndex((x) => x.text === MIG_A) + 1;
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: first + 1, action: 'delete', overlaps: [first] }] }),
      merge: () => { throw new Error('호출되면 안 됨'); },
    });
    const { draft, review } = await run(d, l);
    expect(draft.sections[2].paragraphs[0].filter((x) => x.text === MIG_A)).toHaveLength(1);
    expect(review.editorPass!.mergeCalls ?? 0).toBe(0);
    expect(l.calls).toHaveLength(1);
  });
});

describe('meta 기계 삭제 · 끊긴 목록 예고', () => {
  it('"공식 블로그와 릴리스 노트를 읽고 정리한 메모임." meta는 overlaps 없이 삭제', async () => {
    const d = fixture();
    const l = llm({ editor: () => JSON.stringify({ issues: [{ kind: 'meta', sentence: num(d, READ_META), action: 'delete' }] }) });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 0)).toEqual([INTRO]);
    expect(review.editorPass!.issues[0].status).toBe('applied');
  });

  it('isSourceReadingMeta: 읽기 메타만 true, 내용·숫자·절이 있으면 false', () => {
    expect(isSourceReadingMeta(READ_META)).toBe(true);
    expect(isSourceReadingMeta('공식 블로그와 릴리스 노트를 읽고 정리함.')).toBe(false);
    expect(isSourceReadingMeta('릴리스 노트를 읽고 정리한 메모입니다.')).toBe(true);
    expect(isSourceReadingMeta('릴리스 노트 3건을 읽고 정리한 메모임.')).toBe(false);
    expect(isSourceReadingMeta('캐시가 없으면 느려진다는 글을 읽고 정리한 메모임.')).toBe(false);
    expect(isSourceReadingMeta('릴리스 노트에 따르면 FP8을 지원함.')).toBe(false);
  });

  it('"보안 관련 옵션은 이렇습니다." 뒤가 목록·명령 줄이 아니면 편집자 지적 없이도 기계로 삭제', async () => {
    const d = fixture();
    const l = llm({ editor: () => JSON.stringify({ issues: [] }) });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 3)).toEqual([AFTER_LEAD]);
    expect(review.editorPass!.machineRemoved).toEqual([LEAD]);
    expect(review.fixes.some((f) => f.before === LEAD && f.after === null)).toBe(true);
    // 삭제 자리 다음 문장은 문맥 이음 대상으로 표시
    expect(draft.sections[3].paragraphs[0][0].orphaned).toBe(true);
  });

  it('편집자가 meta로 지적해도(overlaps 없음) 끊긴 예고면 삭제', async () => {
    const d = fixture();
    const l = llm({ editor: () => JSON.stringify({ issues: [{ kind: 'meta', sentence: num(d, LEAD), action: 'delete' }] }) });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 3)).toEqual([AFTER_LEAD]);
    expect(review.editorPass!.issues[0].status).toBe('applied');
  });

  it('뒤에 명령 줄(또는 목록)이 있으면 유지', async () => {
    const d = fixture();
    d.sections[3].paragraphs = [[S(LEAD), { text: '$ llama-server --allow-unauthenticated-tools', cardIds: [], code: true }, S(AFTER_LEAD, ['F2'])]];
    const l = llm({ editor: () => JSON.stringify({ issues: [{ kind: 'meta', sentence: num(d, LEAD), action: 'delete' }] }) });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 3)[0]).toBe(LEAD);
    expect(review.editorPass!.issues[0].status).toBe('rejected');
    expect(review.editorPass!.machineRemoved).toBeUndefined();
    const d2 = fixture();
    d2.sections[3].paragraphs = [[S(LEAD)], [S('- 첫째 옵션'), S(AFTER_LEAD, ['F2'])]];
    expect(stripDanglingListLeads(d2)).toEqual([]);
  });

  it('근거 표식이 있는 예고 문장·절의 유일한 문장은 기계로 지우지 않는다', () => {
    const d = fixture();
    d.sections[3].paragraphs = [[S(LEAD, ['F2']), S(AFTER_LEAD, ['F2'])]];
    expect(stripDanglingListLeads(d)).toEqual([]);
    const d2 = fixture();
    d2.sections[3].paragraphs = [[S(LEAD)]];
    expect(stripDanglingListLeads(d2)).toEqual([]);
    expect(endsWithListLead('다음과 같습니다.')).toBe(true);
    expect(endsWithListLead('아래와 같습니다')).toBe(true);
    expect(endsWithListLead('이렇게 동작합니다.')).toBe(false);
  });

  it('호출 예산 부족으로 편집자를 건너뛰어도 끊긴 예고는 기계로 삭제(LLM 호출 0)', async () => {
    const d = fixture();
    const l = llm({ editor: () => { throw new Error('호출되면 안 됨'); } });
    const { draft } = await run(d, l, { callsLeft: () => 0 });
    expect(texts(draft, 3)).toEqual([AFTER_LEAD]);
    expect(l.calls).toHaveLength(0);
  });
});

describe('핵심어 토큰화 · 재진술 후보', () => {
  it('dupKeywords: 버전 토큰은 하나의 영문·숫자 토큰, 뒤 조사(으로의)는 낱말로 세지 않는다', () => {
    const kw = dupKeywords(MIG_B);
    expect(kw.has('v1.0.0')).toBe(true);
    expect(kw.has('으로')).toBe(false);
    expect(kw.has('으로의')).toBe(false);
    expect(dupKeywords(MIG_A).has('v1.0.0')).toBe(true);
    const shared = [...dupKeywords(MIG_A)].filter((k) => dupKeywords(MIG_B).has(k));
    expect(shared).toEqual(expect.arrayContaining(['v1.0.0', '마이그레이션', '자체']));
  });

  it('마이그레이션 쌍은 절 안 재진술 후보로 잡히고 2-gram 점수도 후보 기준 이상', () => {
    expect(restatementScore(MIG_A, MIG_B).candidate).toBe(true);
    const d = fixture();
    const c = sectionRestatementCandidates(d).filter((x) => x.later.s === 2);
    expect(c.length).toBeGreaterThan(0);
  });
});

describe('회차 2 보강', () => {
  it('#4 버전이 붙은 읽기 메타도 삭제 대상, 수치(건·개)·표식 문장은 아니다', async () => {
    const V = 'llama.cpp v1.0.0 릴리스 노트를 읽고 정리한 메모임.';
    expect(isSourceReadingMeta(V)).toBe(true);
    expect(isSourceReadingMeta('llama.cpp v1.0.0 릴리스 노트 35건을 읽고 정리한 메모임.')).toBe(false);
    const d = fixture();
    d.sections[0].paragraphs[0][1] = S(V);
    const l = llm({ editor: () => JSON.stringify({ issues: [{ kind: 'meta', sentence: num(d, V), action: 'delete' }] }) });
    const { draft } = await run(d, l);
    expect(texts(draft, 0)).toEqual([INTRO]);
    // 근거 표식이 있는 문장은 기계 예외가 아니다(일반 delete 검사 → overlaps 없음 거절)
    const d2 = fixture();
    d2.sections[0].paragraphs[0][1] = S(V, ['F1']);
    const r2 = await run(d2, llm({ editor: () => JSON.stringify({ issues: [{ kind: 'meta', sentence: num(d2, V), action: 'delete' }] }) }));
    expect(texts(r2.draft, 0)).toContain(V);
  });

  it('#5 isBareListLead: 예고뿐인 문장만 true, 결론·요약 예고·내용 있는 문장은 false', () => {
    expect(isBareListLead(LEAD)).toBe(true);
    expect(isBareListLead('다음과 같습니다.')).toBe(true);
    expect(isBareListLead('설정은 아래와 같습니다')).toBe(true);
    expect(isBareListLead('결론은 이렇습니다.')).toBe(false);
    expect(isBareListLead('핵심 요약은 다음과 같습니다.')).toBe(false);
    expect(isBareListLead('이 옵션을 켜지 않으면 느려지는 이유는 이렇습니다.')).toBe(false);
    expect(isBareListLead('35개 함수가 제거된 목록은 이렇습니다.')).toBe(false);
  });

  it('#5 절 마지막 문장이어도 예고뿐이면 삭제, "결론은 이렇습니다."는 유지', () => {
    const d = fixture();
    d.sections[3].paragraphs = [[S(AFTER_LEAD, ['F2']), S(LEAD)]];
    expect(stripDanglingListLeads(d)).toEqual([LEAD]);
    expect(texts(d, 3)).toEqual([AFTER_LEAD]);
    const d2 = fixture();
    d2.sections[3].paragraphs = [[S(AFTER_LEAD, ['F2']), S('결론은 이렇습니다.')]];
    expect(stripDanglingListLeads(d2)).toEqual([]);
  });

  it('#6 겹치는 문장과 겹침이 너무 작으면 병합 시도 없이 거절(병합 LLM 호출 0)', async () => {
    const d = fixture();
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, OPINION)] }] }),
      merge: () => { throw new Error('호출되면 안 됨'); },
    });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1)).toContain(MOE_A);
    expect(review.editorPass!.issues[0].status).toBe('rejected');
    expect(review.editorPass!.issues[0].reason).toMatch(/병합 시도 안 함/);
    expect(review.editorPass!.mergeCalls ?? 0).toBe(0);
  });

  it('#3 병합 적용 전에 두 문장 위치를 모두 확인한다(병합 성공 경로는 두 문장을 함께 바꾼다)', async () => {
    const d = fixture();
    const l = llm({
      editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, MOE_B)] }] }),
      merge: mergeReply(`${MOE_MERGED} [F1][F2]`),
    });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1).includes(MOE_A)).toBe(false);
    expect(texts(draft, 1).includes(MOE_B)).toBe(false);
    expect(review.fixes.some((f) => f.after === MOE_MERGED)).toBe(true);
  });
});

describe('회차 3 보강', () => {
  const reasonOf = (r: { review: ReviewReport }) => r.review.editorPass!.issues[0].reason ?? '';

  it('#1 병합 미시도 사유: 종류(repeat 아님)', async () => {
    const d = fixture();
    const r = await run(d, llm({ editor: () => JSON.stringify({ issues: [{ kind: 'meta', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, MOE_B)] }] }) }));
    expect(r.review.editorPass!.issues[0].status).toBe('rejected');
    expect(reasonOf(r)).not.toMatch(/겹침이 너무 작음/);
  });

  it('#1 병합 미시도 사유: 겹치는 문장이 다른 지적의 대상이면 "모두 제외됨"', async () => {
    const d = fixture();
    const r = await run(d, llm({
      editor: () => JSON.stringify({ issues: [
        { kind: 'repeat', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, MOE_B)] },
        { kind: 'repeat', sentence: num(d, MOE_B), action: 'delete', overlaps: [num(d, MOE_A)] },
      ] }),
      merge: () => { throw new Error('호출되면 안 됨'); },
    }));
    expect(r.review.editorPass!.issues.map((i) => i.reason ?? '').join('|')).toMatch(/겹치는 문장이 모두 제외됨/);
  });

  it('#1 병합 미시도 사유: 한도 소진', async () => {
    const d = fixture();
    // 같은 절 반복 쌍 4개: 병합이 모두 실패해도 시도는 EDITOR_MERGE_MAX까지만, 4번째는 한도 사유
    const pairs: [string, string][] = [];
    const mk = (i: number) => [`항목${i}의 전문가는 GPU 메모리에 두고 나머지 데이터는 시스템 RAM에 유지함.`, `항목${i}에서 자주 쓰는 전문가는 GPU 메모리에 두고 나머지 데이터는 시스템 RAM에 유지하는 방식임.`] as [string, string];
    for (let i = 1; i <= 4; i++) pairs.push(mk(i));
    // 겹치는 앞 문장(b)이 표식 없음 → 표식 이전·폐기 규칙(같은 출처 인용)이 적용되지 않아 표식 손실로 거절되고 병합 폴백으로 간다
    d.sections[1].paragraphs = [pairs.flatMap(([a, b]) => [S(a, ['F1']), S(b)])];
    const r = await run(d, llm({
      editor: () => JSON.stringify({ issues: pairs.map(([a, b]) => ({ kind: 'repeat', sentence: num(d, a), action: 'delete', overlaps: [num(d, b)] })) }),
      merge: () => 'not json',
    }));
    const reasons = r.review.editorPass!.issues.map((i) => i.reason ?? '');
    expect(r.review.editorPass!.mergeCalls).toBe(EDITOR_MERGE_MAX);
    expect(reasons.some((x) => /병합 시도 한도\(3회\) 소진/.test(x))).toBe(true);
  });

  it('#2 병합문에 원 문장에 없던 버전·영문 이름 토큰이 있으면 거절(원 상태 유지)', async () => {
    const base = MOE_MERGED.replace(/\.$/, '');
    for (const bad of [`${base}, Qwen3 기준임. [F1][F2]`, `${base}, v2.0.0 기준임. [F1][F2]`]) {
      const d = fixture();
      const r = await run(d, llm({
        editor: () => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, MOE_B)] }] }),
        merge: mergeReply(bad),
      }));
      expect(texts(r.draft, 1)).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_A, MOE_B]);
      expect(reasonOf(r)).toMatch(/병합 시도 실패: 새 사실 토큰/);
    }
  });

  it('#4 stripDanglingListLeads: tradeoff·opinion 절의 마지막 voice 문장이면 지우지 않는다', () => {
    const d = fixture();
    d.sections[3].paragraphs = [[S(AFTER_LEAD, ['F2'])]];
    d.sections[2].paragraphs = [[S('마이그레이션은 코드 수정을 요구함.', ['F1']), S('마이그레이션 관련 주의 사항은 다음과 같습니다.')]];
    expect(stripDanglingListLeads(d)).toEqual([]);
    // voice가 따로 있으면 지운다
    const d2 = fixture();
    d2.sections[3].paragraphs = [[S(AFTER_LEAD, ['F2'])]];
    d2.sections[2].paragraphs = [[S('마이그레이션은 코드 수정을 요구함.', ['F1']), S(OPINION), S('마이그레이션 관련 주의 사항은 다음과 같습니다.')]];
    expect(stripDanglingListLeads(d2)).toEqual(['마이그레이션 관련 주의 사항은 다음과 같습니다.']);
    // 다른 역할(how)은 기존대로 삭제
    const d3 = fixture();
    expect(stripDanglingListLeads(d3)).toEqual([LEAD]);
  });
});

describe('ai-social-late-dedup-hapsyo (4): 병합 응답 형식이 달라도 읽는다', () => {
  const issue = (d: Draft) => JSON.stringify({ issues: [{ kind: 'repeat', sentence: num(d, MOE_A), action: 'delete', overlaps: [num(d, MOE_B)] }] });
  it('코드펜스·따옴표·번호가 붙은 병합 응답도 한 문장으로 읽어 적용', async () => {
    for (const wrap of [(t: string) => '```\n' + t + '\n```', (t: string) => `"${t}"`, (t: string) => `1. ${t}`]) {
      const d = fixture();
      const l = llm({ editor: () => issue(d), merge: () => JSON.stringify({ action: 'rewrite', text: wrap(`${MOE_MERGED} [F1][F2]`) }) });
      const { draft, review } = await run(d, l);
      expect(texts(draft, 1), wrap('x')).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_MERGED]);
      expect(review.editorPass!.issues[0].status).toBe('applied');
    }
  });
  it('JSON 없이 평문(따옴표·표식 포함)으로 답해도 읽는다', async () => {
    const d = fixture();
    const l = llm({ editor: () => issue(d), merge: () => `"${MOE_MERGED} [F1][F2]"` });
    const { draft } = await run(d, l);
    expect(texts(draft, 1)).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_MERGED]);
  });
  it('두 문장으로 답하면 첫 문장이 표식 합집합을 가질 때 첫 문장을 채택(재요청 없음, 병합 호출 1회)', async () => {
    const d = fixture();
    const l = llm({ editor: () => issue(d), merge: mergeReply(`${MOE_MERGED} [F1][F2] 전문가는 GPU 메모리에 유지됨. [F2]`) });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1)).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_MERGED]);
    expect(review.editorPass!.mergeCalls).toBe(1);
  });
  it('두 문장으로 답했는데 첫 문장에 표식이 모자라면 한 문장으로 1회 재요청하고, 재요청 응답으로 적용', async () => {
    const d = fixture();
    let n = 0;
    const l = llm({ editor: () => issue(d), merge: () => (n++ === 0 ? JSON.stringify({ action: 'rewrite', text: `${MOE_MERGED} [F1] 자주 쓰는 전문가는 GPU 메모리에 둠. [F2]` }) : JSON.stringify({ action: 'rewrite', text: `${MOE_MERGED} [F1][F2]` })) });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1)).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_MERGED]);
    expect(review.editorPass!.mergeCalls).toBe(2);
    expect(l.calls.filter((c) => sys(c.messages).includes('병합하는 중'))).toHaveLength(2);
    expect(l.calls.filter((c) => sys(c.messages).includes('병합하는 중'))[1].messages[1].content).toContain('[재요청]');
  });
  it('재요청에도 두 문장이면 거절하고 원 상태 유지(호출은 병합 2회로 끝)', async () => {
    const d = fixture();
    const l = llm({ editor: () => issue(d), merge: mergeReply(`${MOE_MERGED} [F1] 자주 쓰는 전문가는 GPU 메모리에 둠. [F2]`) });
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1)).toEqual(['FP8 KV 캐시 지원이 추가됨.', MOE_A, MOE_B]);
    expect(review.editorPass!.issues[0].status).toBe('rejected');
    expect(review.editorPass!.issues[0].reason).toContain('한 문장으로 읽지 못함');
    expect(review.editorPass!.mergeCalls).toBe(2);
  });
  it('호출 예산이 모자라면 재요청하지 않는다', async () => {
    const d = fixture();
    let left = 100;
    const l = llm({ editor: () => issue(d), merge: () => { left = 2; return JSON.stringify({ action: 'rewrite', text: `${MOE_MERGED} [F1] 자주 쓰는 전문가는 GPU 메모리에 둠. [F2]` }); } });
    const { review } = await run(d, l, { callsLeft: () => left });
    expect(review.editorPass!.mergeCalls).toBe(1);
  });
});
