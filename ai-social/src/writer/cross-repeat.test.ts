/** ai-social-cross-repeat: 절 간 반복 후보 · 결론 면제 범위 · 편집자 delete 표식 이전/폐기 (LLM 모킹, t51RKIwn6Hk 실측 문장 그대로) */
import { describe, it, expect } from 'vitest';
import { OptionalSkipped } from './budget.js';
import { crossAnchoredRestatement, rareTokens } from './quality.js';
import { crossSectionRestatementCandidates, finalEditorPass, isJudgmentVoice, verifyDraft, voiceDupCandidates, type ReviewReport } from './verify.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });

// ── 실측 문장(draft-1795632064811-5gic71, 표식은 근거 카드·출처로 대체) ────────────────
const V5 = './include 내의 공개 C API에 대한 파괴적 변경은 MAJOR 버전 상승을 의미합니다.';
const V8 = 'llama.h에서 llama_set_warmup과 35개의 더 이상 사용되지 않는 함수, defrag_thold 및 --defrag-thold가 제거되었습니다.';
const L29 = 'v1.0.0으로의 마이그레이션 시 deprecated 함수 제거 등으로 인해 하위 호환성 문제가 발생할 수 있습니다.';
const L32 = '릴리스 노트에 따르면 35개의 deprecated 함수와 llama_set_warmup 등이 제거되어 기존 코드를 사용하는 애플리케이션은 수정이 필요합니다.';
const L34 = 'MoE 모델의 expert가 GPU 메모리에 없을 때 CPU로 연산을 넘기는 기능은 하드웨어와 설정에 따라 결과가 달라질 수 있고, 이번 릴리스가 모든 모델의 속도 향상을 보장하지는 않는다는 점도 명시되어 있습니다.';
const C35 = 'API 안정화 정책은 하위 개발자를 위한 공식 호환성 계약으로 제공됩니다.';
const C36 = '주요 버전 증가는 공개 C API의 파괴적인 변경 사항이 있을 때 트리거됩니다.';
const C37 = '이 릴리스에서는 모든 모델에 대한 속도 향상이 보장되지 않으며, 이전 버전과의 전체적인 성능 비교는 공개되지 않았습니다.';
const C38 = '직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.';
const INTRO = 'llama.cpp가 v1.0.0을 릴리스하며 API와 ABI 호환성 계약을 명시했습니다.';
const H13 = 'llama-server의 보안 관련 변경 사항이 있습니다.';
const H14 = '서버 측 요청 위조, 크로스 오리진 리소스 공유 및 DNS 재바인딩 문제가 해결되었습니다.';
const H16 = '클라이언트 연결 해제 또는 타임아웃 시 서버가 MCP 도구 호출을 취소하도록 수정되었습니다.';

const M_A = '릴리스 노트에 따르면 llama.h에서 llama_set_warmup과 35개의 더 이상 사용되지 않는 함수, defrag_thold 및 --defrag-thold가 제거되어 기존 코드를 사용하는 애플리케이션은 수정이 필요합니다.';
const M_B = 'MoE 모델의 expert가 GPU 메모리에 없을 때 CPU로 연산을 넘기는 기능은 하드웨어와 설정에 따라 결과가 달라질 수 있고, 이번 릴리스가 모든 모델의 속도 향상을 보장하지는 않으며 이전 버전과의 전체적인 성능 비교도 공개되지 않았습니다.';
const M_C = './include 내의 공개 C API에 대한 파괴적 변경이 있을 때 MAJOR 버전이 올라가며, 이것이 주요 버전 증가의 기준입니다.';

const realDraft = (): Draft => ({
  title: 'llama.cpp 릴리스에서 달라진 점',
  sections: [
    { role: 'intro', factIds: [], paragraphs: [[S(INTRO, ['S2'])]] },
    { role: 'concept', heading: '시맨틱 버저닝과 API 안정성', factIds: [], paragraphs: [[S(V5, [], ['F2']), S(V8, [], ['F1'])]] },
    { role: 'tradeoff', heading: '업그레이드 시 고려할 점과 한계', factIds: [], paragraphs: [[S(L29, ['S1']), S(L32), S(L34)]] },
    { role: 'opinion', heading: '엔지니어 관점에서의 정리', factIds: [], paragraphs: [[S(C35, ['S1']), S(C36, ['S1'])], [S(C37), S(C38)]] },
  ],
});
const at = (d: Draft, u: { s: number; p: number; q: number }) => d.sections[u.s].paragraphs[u.p][u.q].text;
const pairs = (d: Draft) => crossSectionRestatementCandidates(d).map((c) => [at(d, c.earlier), at(d, c.later)]);

describe('절 간 반복 후보 — 드문 토큰·내용어 겹침', () => {
  it('rareTokens: 식별자·플래그·수치+단위를 뽑는다', () => {
    const r = rareTokens(V8);
    expect(r.has('llama_set_warmup')).toBe(true);
    expect(r.has('--defrag-thold')).toBe(true);
    expect(r.has('35개')).toBe(true);
    expect(rareTokens('v1.0.0 릴리스에서 MAJOR 버전')).toEqual(new Set());
  });
  it('(a) 35개 함수 쌍: 표현이 달라도 llama_set_warmup·35개 공유로 후보', () => {
    expect(crossAnchoredRestatement(V8, L32).candidate).toBe(true);
    expect(pairs(realDraft())).toContainEqual([V8, L32]);
  });
  it('(b) 한계 절 ↔ 결론 "모든 모델의 속도 향상을 보장하지 않는다"가 후보(결론 면제 없음)', () => {
    expect(pairs(realDraft())).toContainEqual([L34, C37]);
  });
  it('(c) 버전 절 파괴적 변경 ↔ 결론 "주요 버전 증가…파괴적인 변경 사항이 있을 때"(마커 있는 문장)도 후보', () => {
    expect(pairs(realDraft())).toContainEqual([V5, C36]);
  });
  it('결론의 판단·요약 voice와 관련 없는 문장 쌍은 후보가 아니다', () => {
    const got = pairs(realDraft()).map((p) => p[1]);
    expect(got).not.toContain(C38);
    expect(got).not.toContain(C35);
    expect(got).not.toContain(L29);
    expect(got).not.toContain(INTRO);
  });
  it('추가↔제거처럼 반대 서술이면(숫자가 같아도) 앵커 후보가 아니다', () => {
    expect(crossAnchoredRestatement('35개의 함수와 llama_set_warmup, defrag_thold가 추가되었습니다.', '35개의 함수와 llama_set_warmup, defrag_thold가 제거되었습니다.').candidate).toBe(false);
  });
  it('앵커 후보의 ratio는 실제 겹침 값이고 anchored 필드로 우선순위를 표시한다', () => {
    const c = crossSectionRestatementCandidates(realDraft()).find((x) => at(realDraft(), x.later) === L32)!;
    expect(c.anchored).toBe(true);
    expect(c.ratio).toBeLessThan(1);
  });
  it('숫자가 다르거나 같은 절의 쌍은 후보가 아니다', () => {
    expect(crossAnchoredRestatement(V8, L32.replace('35개', '36개')).candidate).toBe(false);
    const same: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S(V8), S(L32)]] }] };
    expect(crossSectionRestatementCandidates(same)).toEqual([]);
  });
  it('결론의 판단 voice 첫 1문장은 면제, 두 번째부터는 후보(앞 절과 겹칠 때)', () => {
    expect(isJudgmentVoice(C38)).toBe(true);
    expect(isJudgmentVoice(C37)).toBe(false);
    const J1 = '이 릴리스가 모든 모델의 속도 향상을 보장하지 않는다는 점을 직접 확인해 봐야 한다고 생각합니다.';
    const J2 = '모든 모델의 속도 향상이 보장되지 않는 릴리스라는 점은 직접 확인해 봐야 한다고 생각합니다.';
    const d: Draft = { title: 't', sections: [
      { role: 'concept', factIds: [], paragraphs: [[S(L34)]] },
      { role: 'opinion', factIds: [], paragraphs: [[S(J1), S(J2)]] },
    ] };
    const later = crossSectionRestatementCandidates(d).map((c) => at(d, c.later));
    expect(later).not.toContain(J1);
    expect(later).toContain(J2);
  });
  it('voice 결론 면제: 판단 voice면 면제, 앞 절 사실을 되풀이한 평서문은 면제하지 않는다', () => {
    const FACT = '이 릴리스에서는 모든 모델에 대한 속도 향상이 보장되지 않으며 성능 비교도 공개되지 않았습니다.';
    const REPEAT = '이 릴리스는 모든 모델에 대한 속도 향상을 보장하지 않으며 성능 비교도 공개하지 않았습니다.';
    const JUDGE = '이 릴리스에서는 모든 모델에 대한 속도 향상과 성능 비교가 확인되지 않아 직접 확인해야 한다고 판단합니다.';
    const mk = (last: string): Draft => ({ title: 't', sections: [
      { role: 'concept', factIds: [], paragraphs: [[S(FACT)]] },
      { role: 'opinion', factIds: [], paragraphs: [[S(last)]] },
    ] });
    const vt = (d: Draft) => voiceDupCandidates(d).map((c) => at(d, c.later));
    expect(vt(mk(JUDGE))).toEqual([]);
    expect(vt(mk(REPEAT))).toContain(REPEAT);
  });
});

// ── 파이프라인(verifyDraft): 판정 → 병합 ────────────────────────────────────────
const URL1 = 'https://github.com/ggml-org/llama.cpp/releases/tag/v1.0.0';
const SRC_TEXT = [
  'llama.h: remove llama_set_warmup, 35 deprecated functions, defrag_thold and --defrag-thold (#30565)',
  'Breaking changes to the public C API in ./include mean a MAJOR version bump. Major version increases are triggered when the public C API has breaking changes.',
  'Applications using the removed code require changes. Speedups are not guaranteed for all models and no overall performance comparison with earlier versions is published.',
  'MoE expert offload to the CPU depends on hardware and settings.',
].join('\n\n');
const URL2 = 'https://huggingface.co/blog/ggml-org/llama-cpp-v1';
const SRC2_QUOTE = 'llama.cpp v1.0.0 documents API and ABI compatibility.';
const QUOTE = 'llama.h: remove llama_set_warmup, 35 deprecated functions, defrag_thold and --defrag-thold (#30565)';
function bundle(): ResearchBundle {
  return {
    category: 'local',
    topic: { title: 'llama.cpp v1.0.0', url: URL1, sourceId: 'github:ggml-org/llama.cpp', publishedAt: null },
    sources: [
      { url: URL1, title: 'Release v1.0.0', text: SRC_TEXT, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:ggml-org/llama.cpp' },
      { url: URL2, title: 'HF blog', text: SRC2_QUOTE, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:hf' },
    ],
    facts: [
      { claim: '함수 제거', quote: QUOTE, url: URL1, sourceTitle: 'Release v1.0.0', publishedAt: null },
      { claim: '파괴적 변경은 MAJOR', quote: 'Breaking changes to the public C API in ./include mean a MAJOR version bump.', url: URL1, sourceTitle: 'Release v1.0.0', publishedAt: null },
      { claim: '속도 보장 없음', quote: 'Speedups are not guaranteed for all models', url: URL1, sourceTitle: 'Release v1.0.0', publishedAt: null },
    ],
  };
}
const MERGES: Record<string, string> = { [V8]: `${M_A} [F1]`, [L34]: M_B, [V5]: `${M_C} [F2][S1]` };
function llmFor(judge: Record<string, 'delete' | 'merge' | 'keep'>) {
  return mockLlm((m) => {
    if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', ...(l[4].trim() === INTRO ? { quote: SRC2_QUOTE, sourceId: 'S2' } : { quote: QUOTE, sourceId: 'S1' }) })) });
    }
    if (sys(m).includes('하나로 병합하는 중')) {
      const body = usr(m);
      for (const [k, v] of Object.entries(MERGES)) if (body.includes(k)) return JSON.stringify({ action: 'rewrite', text: v });
      return 'nope';
    }
    // 문맥 이음: 앞 문장이 지워져 지시어로 시작하게 된 결론 문단("이 릴리스에서는 …")은 지시어를 뗀 문장으로 잇는다
    if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: `${C37.replace('이 릴리스에서는 ', '')} ${C38}` });
    if (sys(m).includes('절 단위 편집')) {
      const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
      return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((l) => l.replace(/^\d+\. /, ''))) });
    }
    if (sys(m).includes('재진술 검수자')) {
      const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
      return JSON.stringify({ results: lines.map((l) => ({ id: Number(l[1]), action: judge[l[3]] ?? 'keep' })) });
    }
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
    return undefined;
  });
}
const flat = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));
const count = (d: Draft, needle: string) => flat(d).filter((t) => t.includes(needle)).length;

describe('절 간 후보가 판정·병합 경로로 정리된다(t51RKIwn6Hk 실측)', () => {
  it('(a) 35개 함수 쌍은 1회만 남고 뒤 문장의 "수정이 필요" 정보는 병합으로 보존', async () => {
    const l = llmFor({ [L32]: 'delete' });
    const r = await verifyDraft(bundle(), realDraft(), persona, { llm: l, style: null });
    expect(r.status).toBe('passed');
    const out = flat(r.draft);
    expect(out).toContain(M_A);
    expect(out).not.toContain(L32);
    expect(out).not.toContain(V8);
    expect(count(r.draft, '35개')).toBe(1);
    expect(count(r.draft, 'llama_set_warmup')).toBe(1);
    const j = r.review.dedupTrace!.restate!.judged!.find((x) => x.later === L32)!;
    expect(j.earlier).toBe(V8);
    expect(j.outcome).toBe('merged');
    expect(j.why).toContain('삭제→병합'); // 뒤 문장에만 있는 정보(수정이 필요·애플리케이션)가 있어 병합
  });
  it('시간 부족(OptionalSkipped)이 쌍 판정·편집자 호출 안쪽 catch에 삼켜지지 않고 skippedStages에 표준 문구로 남는다(ai-social-stage-budget)', async () => {
    const base = llmFor({ [L32]: 'delete' });
    const throwing = (marker: string) => ({
      calls: base.calls,
      chat: (m: any, j?: boolean, o?: any) => {
        if (sys(m).includes(marker)) throw new OptionalSkipped('남은 시간 부족(테스트)');
        return base.chat(m, j, o);
      },
    });
    const r1 = await verifyDraft(bundle(), realDraft(), persona, { llm: throwing('재진술 검수자'), style: null });
    expect(r1.status).toBe('passed');
    const s1 = (r1.review.skippedStages ?? []).find((s) => s.stage === '절 안 재진술 정리');
    expect(s1?.reason).toMatch(/^시간 부족으로 선택 단계 건너뜀/);
    expect(r1.review.dedupTrace!.restate?.note ?? '').not.toContain('쌍 판정 실패');
    const r2 = await verifyDraft(bundle(), realDraft(), persona, { llm: throwing('마지막으로 읽는 편집자'), style: null });
    expect(r2.status).toBe('passed');
    expect((r2.review.skippedStages ?? []).find((s) => s.stage === '편집자 패스')?.reason).toMatch(/^시간 부족으로 선택 단계 건너뜀/);
  });
  it('(b) 결론의 "속도 향상 보장 안 됨" 사실 재진술이 정리되고,결론의 판단 voice 1문장은 유지된다', async () => {
    const l = llmFor({ [C37]: 'merge' });
    const r = await verifyDraft(bundle(), realDraft(), persona, { llm: l, style: null });
    const out = flat(r.draft);
    expect(out).toContain(M_B);
    expect(out).not.toContain(C37);
    expect(out).not.toContain(L34);
    expect(count(r.draft, '속도 향상')).toBe(1);
    expect(out).toContain(C38); // 판단·요약 voice 유지
    expect(r.review.dedupTrace!.restate!.judged!.find((x) => x.later === C37)!.outcome).toBe('merged');
  });
  it('(c) 결론 "주요 버전 증가는 …있을 때"(마커 문장)가 후보가 되어 조건을 담은 병합으로 정리', async () => {
    const l = llmFor({ [C36]: 'merge' });
    const r = await verifyDraft(bundle(), realDraft(), persona, { llm: l, style: null });
    const out = flat(r.draft);
    expect(out).toContain(M_C);
    expect(out).not.toContain(C36);
    expect(out).not.toContain(V5);
    expect(out).toContain(C35);
    expect(r.review.dedupTrace!.restate!.judged!.find((x) => x.later === C36)!.outcome).toBe('merged');
  });
  it('keep 판정이면 아무것도 바뀌지 않는다(후보 늘어도 삭제는 판정이 정한다)', async () => {
    const r = await verifyDraft(bundle(), realDraft(), persona, { llm: llmFor({}), style: null });
    expect(flat(r.draft)).toEqual(expect.arrayContaining([V5, V8, L32, L34, C36, C37, C38]));
  });
  it('예산 트림: 한 쌍만 판정할 수 있으면 앵커 후보(35개 함수 쌍)가 먼저 남는다', async () => {
    const l = llmFor({});
    const r = await verifyDraft(bundle(), realDraft(), persona, { llm: l, style: null, callsLeft: () => 9 });
    const judged = r.review.dedupTrace?.restate?.judged ?? [];
    expect(judged).toHaveLength(1);
    expect(judged[0]).toMatchObject({ later: L32, anchored: true });
    expect(r.review.dedupTrace!.restate!.note).toContain('호출 예산');
  });
  it('LLM 호출 증가: 절 간 후보 N개는 판정 1회(12쌍 묶음) + 병합 묶음당 1회 + 재평가', async () => {
    const base = llmFor({});
    await verifyDraft(bundle(), realDraft(), persona, { llm: base, style: null });
    const all = llmFor({ [L32]: 'merge', [C37]: 'merge', [C36]: 'merge' });
    await verifyDraft(bundle(), realDraft(), persona, { llm: all, style: null });
    const judgeCalls = (x: ReturnType<typeof llmFor>) => x.calls.filter((c) => sys(c.messages).includes('재진술 검수자')).length;
    // 절 간 후보 3쌍 + 기존 절 안 후보가 12쌍 이하면 판정 호출은 기존 1회(후보 0이던 글은 0→1)
    expect(judgeCalls(base)).toBeLessThanOrEqual(1);
    expect(all.calls.filter((c) => sys(c.messages).includes('하나로 병합하는 중')).length).toBe(3);
  });
});

// ── 편집자 delete 표식 검사(heading-echo·repeat) ──────────────────────────────────
const URLS = ['https://github.com/ggml-org/llama.cpp/releases/tag/v1.0.0', 'https://neurohive.io/en/news/llama-cpp-v1-stable-release-semver/', 'https://huggingface.co/blog/ggml-org/llama-cpp-v1'];
const edBundle = (): ResearchBundle => ({
  category: 'local',
  topic: { title: 'llama.cpp v1.0.0', url: URLS[0], sourceId: 'github:ggml-org/llama.cpp', publishedAt: null },
  sources: URLS.map((url, i) => ({ url, title: `src${i + 1}`, text: `source ${i + 1} text about llama-server security and release notes. `.repeat(3), images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: `s${i + 1}` })),
  facts: [
    { claim: '릴리스 보안', quote: 'llama-server security from release', url: URLS[0], sourceTitle: 'src1', publishedAt: null },
    { claim: '릴리스 보안 2', quote: 'llama-server security notes', url: URLS[0], sourceTitle: 'src1', publishedAt: null },
    { claim: 'DNS 재바인딩', quote: 'DNS rebinding fixed', url: URLS[1], sourceTitle: 'src2', publishedAt: null },
    { claim: '파괴적 변경', quote: 'breaking changes', url: URLS[2], sourceTitle: 'src3', publishedAt: null },
    { claim: '주요 버전', quote: 'major version bump', url: URLS[1], sourceTitle: 'src2', publishedAt: null },
  ],
});
const newReview = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 0, dedupTrace: { evals: 0, sections: [], merges: [] } });
const num = (d: Draft, text: string): number => d.sections.flatMap((s) => s.paragraphs.flat()).findIndex((x) => x.text === text) + 1;
const editorLlm = (issues: (d: Draft) => unknown[], d: Draft) => mockLlm((m) => (sys(m).includes('마지막으로 읽는 편집자') ? JSON.stringify({ issues: issues(d) }) : undefined));
const runEditor = async (d: Draft, l: ReturnType<typeof editorLlm>, b = edBundle()) => {
  const review = newReview();
  const draft = await finalEditorPass(d, buildCardRefs(b), persona, { llm: l }, undefined, { sources: b.sources }, review);
  return { draft, review };
};
const mk = (sections: Draft['sections']): Draft => ({ title: 'llama.cpp 릴리스에서 달라진 점', sections });
const sec = (role: string, heading: string | undefined, paragraphs: DraftSentence[][]) => ({ role, ...(heading ? { heading } : {}), factIds: [], paragraphs });

describe('편집자 delete 표식 검사 — heading-echo 표식 폐기·repeat 같은 출처', () => {
  const heading = '서버 보안 강화 및 새로운 엔드포인트';
  const echoDraft = (extra: DraftSentence[] = []) => mk([
    sec('intro', undefined, [[S(INTRO, ['S1'])]]),
    // 릴리스 노트(S1) 카드 F1·F2는 이 절 밖(V8 문장)에서도 인용됨
    sec('concept', '시맨틱 버저닝과 API 안정성', [[S(V8, [], ['F1'])]]),
    sec('concept', heading, [[S(H13, [], ['F1', 'F2']), S(H14, [], ['F3']), S(H16, [], ['F1'])], ...(extra.length ? [extra] : [])]),
  ]);
  it('(d) heading-echo "llama-server의 보안 관련 변경 사항이 있습니다": 근거 출처(릴리스 노트)가 다른 문장에 남으면 삭제 적용(표식 폐기)', async () => {
    const d = echoDraft();
    const l = editorLlm((x) => [{ kind: 'heading-echo', sentence: num(x, H13), action: 'delete', overlaps: [] }], d);
    const { draft, review } = await runEditor(d, l);
    expect(draft.sections[2].paragraphs.flat().map((x) => x.text)).toEqual([H14, H16]);
    const iss = review.editorPass!.issues[0];
    expect(iss.status).toBe('applied');
    expect(iss.markNote).toContain('F2'); // F1은 같은 절의 H16이 그대로 인용, F2(릴리스 노트)는 폐기
    expect(iss.reason).toBeUndefined();
  });
  it('heading-echo 표식의 출처가 글에서 사라지면(다른 문장에 인용 없음) 계속 거절', async () => {
    const d = mk([
      sec('intro', undefined, [[S(INTRO)]]),
      sec('concept', heading, [[S(H13, [], ['F1', 'F2']), S(H14, [], ['F3']), S(H16, [], ['F3'])]]),
    ]);
    const l = editorLlm((x) => [{ kind: 'heading-echo', sentence: num(x, H13), action: 'delete', overlaps: [] }], d);
    const { draft, review } = await runEditor(d, l);
    expect(draft.sections[1].paragraphs.flat().map((x) => x.text)).toContain(H13);
    expect(review.editorPass!.issues[0].status).toBe('rejected');
    expect(review.editorPass!.issues[0].reason).toContain('근거 표식이 남는 문장에 없음: F1,F2');
  });
  it('짧은 heading-echo라도 소제목·일반어로 설명되지 않는 고유 내용어("관리자 인증")가 있으면 거절', async () => {
    const ECHO = '관리자 인증 문제가 있습니다.';
    const d = mk([
      sec('intro', undefined, [[S(INTRO, ['S1'])]]),
      sec('concept', '시맨틱 버저닝과 API 안정성', [[S(V8, [], ['F1'])]]),
      sec('concept', heading, [[S(ECHO, [], ['F1']), S(H14, [], ['F3']), S(H16, [], ['F1'])]]),
    ]);
    const l = editorLlm((x) => [{ kind: 'heading-echo', sentence: num(x, ECHO), action: 'delete', overlaps: [] }], d);
    const { draft, review } = await runEditor(d, l);
    expect(draft.sections[2].paragraphs.flat().map((x) => x.text)).toContain(ECHO);
    expect(review.editorPass!.issues[0].reason).toContain('내용어가 남는 문장에 없음');
  });
  it('소제목 낱말과 앞 두 글자만 같은 고유 내용어("서버리스")는 면제되지 않아 거절', async () => {
    const ECHO = '서버리스 문제가 있습니다.';
    const d = mk([
      sec('intro', undefined, [[S(INTRO, ['S1'])]]),
      sec('concept', '시맨틱 버저닝과 API 안정성', [[S(V8, [], ['F1'])]]),
      sec('concept', heading, [[S(ECHO, [], ['F1']), S(H14, [], ['F3']), S(H16, [], ['F1'])]]),
    ]);
    const l = editorLlm((x) => [{ kind: 'heading-echo', sentence: num(x, ECHO), action: 'delete', overlaps: [] }], d);
    const { draft, review } = await runEditor(d, l);
    expect(draft.sections[2].paragraphs.flat().map((x) => x.text)).toContain(ECHO);
    expect(review.editorPass!.issues[0].reason).toContain('내용어가 남는 문장에 없음');
  });
  it('편집자 원래 reason은 표식 폐기 후에도 보존된다', async () => {
    const d = echoDraft();
    const l = editorLlm((x) => [{ kind: 'heading-echo', sentence: num(x, H13), action: 'delete', overlaps: [], reason: '소제목과 같은 말' }], d);
    const { review } = await runEditor(d, l);
    expect(review.editorPass!.issues[0]).toMatchObject({ status: 'applied', reason: '소제목과 같은 말' });
  });
  const R_EARLY = '이 정책에서 하위 호환성이 깨지는 변경은 주요 버전 상승으로 이어집니다.';
  const R_LATE = '하위 호환성이 깨지는 변경은 주요 버전 상승으로 이어집니다.';
  it('repeat delete: 겹치는 앞 문장이 같은 출처를 인용하면 표식(다른 카드)을 버리고 삭제', async () => {
    // F5(neurohive)는 뒤 문장에만 있지만 앞 문장이 같은 출처의 다른 카드 F3을 인용
    const d = mk([
      sec('intro', undefined, [[S(INTRO)]]),
      sec('concept', '버전 규칙', [[S(R_EARLY, [], ['F3'])]]),
      sec('opinion', '정리', [[S(R_LATE, [], ['F5']), S(C38)]]),
    ]);
    const l = editorLlm((x) => [{ kind: 'repeat', sentence: num(x, R_LATE), action: 'delete', overlaps: [num(x, R_EARLY)] }], d);
    const { draft, review } = await runEditor(d, l);
    expect(draft.sections[2].paragraphs.flat().map((x) => x.text)).toEqual([C38]);
    expect(review.editorPass!.issues[0].status).toBe('applied');
    expect(review.editorPass!.issues[0].markNote).toContain('F5');
  });
  it('repeat delete: 앞 문장이 다른 출처만 인용하면 표식 소실로 거절(출처가 사라지는 삭제 금지)', async () => {
    const d = mk([
      sec('intro', undefined, [[S(INTRO)]]),
      sec('concept', '버전 규칙', [[S(R_EARLY, [], ['F4'])]]), // huggingface
      sec('opinion', '정리', [[S(R_LATE, [], ['F5']), S(C38)]]), // neurohive: 글 어디에도 달리 인용 없음
    ]);
    const l = editorLlm((x) => [{ kind: 'repeat', sentence: num(x, R_LATE), action: 'delete', overlaps: [num(x, R_EARLY)] }], d);
    const { draft, review } = await runEditor(d, l);
    expect(draft.sections[2].paragraphs.flat().map((x) => x.text)).toContain(R_LATE);
    expect(review.editorPass!.issues[0].status).toBe('rejected');
    expect(review.editorPass!.issues[0].reason).toContain('근거 표식이 남는 문장에 없음: F5');
  });
});
