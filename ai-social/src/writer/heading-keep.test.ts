/** ai-social-heading-keep: 소제목 보존(삭제 대신 재생성·기본 소제목)·문장형 소제목 거절·heading-echo 넓은 삭제 (A3qiz17fMSw 실측 문장 그대로, LLM 모킹) */
import { describe, it, expect } from 'vitest';
import { acceptableHeading, finalEditorPass, isEchoWithCoveredRest, verifyDraft, type ReviewReport } from './verify.js';
import { validateOutline } from './outline.js';
import { defaultHeadingFor, isDefaultHeading, headingViolations, isSentenceLikeHeading, isViewpointHeading } from './quality.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });

// ── 실측 ───────────────────────────────────────────────────────────
const H_TRADE = '1.0.0 업그레이드 시의 호환성 및 성능 검증 부담';
const H_OPINION = '온프레미스 엔지니어의 시각';
const FIX_SENTENCE = '하위 개발자와 패키지 유지보수자를 위한 공식 호환성 계약을 설정했습니다';
const E1 = '서버 보안과 API 정리는 온프레미스 환경에서 직접 신경 써야 할 지점입니다.';
const E1_HEAD = '서버 보안과 API 정리';
const E2 = '메모리 효율과 추론 성능 측면에서는 FP8 KV 캐시와 MoE 전문가 캐시 관련 변경이 눈에 띕니다.';
const E2_HEAD = '메모리 효율과 추론 성능 관련 변경';
const ART = [
  'llama.cpp가 v1.0.0으로 올라가면서 온프레미스 인프라의 배포 환경에 어떤 영향이 있는지 확인해 보고 싶었습니다.',
  'FP8 KV 캐시는 -ctk/-ctv f8_e4m3 플래그와 함께 제공되며, 선택적으로 정적 텐서별 스케일을 지원합니다.',
  'MoE 캐시는 미스 시 CPU 점유율 정책을 사용하며 캐시된 전문가에 대해서는 CPU 대기가 없습니다.',
].join(' ');

describe('소제목 문장형 판정·관점형·기본 소제목', () => {
  it('문장형: 서술 어미로 끝나면 headingViolations 사유, 명사구는 통과', () => {
    expect(isSentenceLikeHeading(FIX_SENTENCE)).toBe(true);
    expect(headingViolations(FIX_SENTENCE)).toEqual([]); // 일반 규칙엔 없음(statement 페르소나·개요·compose는 BASE 동작)
    expect(headingViolations(H_TRADE)).toEqual([]);
    expect(headingViolations(H_OPINION)).toEqual([]);
    expect(isSentenceLikeHeading('호환성 확인 필요함')).toBe(true);
    expect(isSentenceLikeHeading('포함')).toBe(false);
  });
  it('수정 결과 채택(strict): 평서 ~다 끝·40자 초과는 문장형, 명사구는 채택, 원래와 같으면 거절', () => {
    expect(acceptableHeading('설치는 이렇게 흘러간다', '아무 소제목')).toBeNull();
    expect(acceptableHeading('가'.repeat(45), '아무 소제목')).toBe('가'.repeat(45)); // 길이 상한은 headingViolations(50자)와 같다
    expect(acceptableHeading('가'.repeat(51), '아무 소제목')).toBeNull();
    for (const h of ['예외 처리는 아직 손이 가요', '결국 남는 건 확인 습관이에요']) expect(acceptableHeading(h, 'x'), h).toBeNull(); // 해요체 어미 모두 같은 처리
    expect(acceptableHeading(FIX_SENTENCE, H_OPINION, true)).toBe(FIX_SENTENCE); // statement 스타일이면 문장형 허용
    // ~요는 용언 어미 패턴만(명사 ~요는 통과)
    for (const n of ['수요', '중요', '필요', '주요', '업그레이드 비용 소요', '핵심 요']) expect(isSentenceLikeHeading(n), n).toBe(false);
    expect(acceptableHeading('업그레이드 비용 소요', 'x')).toBe('업그레이드 비용 소요');
    for (const v of ['확인해야 해요', '좋네요', '쓰는 편이죠', '이게 맞지요']) expect(isSentenceLikeHeading(v), v).toBe(true);
    expect(isSentenceLikeHeading('예외 처리는 아직 손이 가요')).toBe(true);
    expect(acceptableHeading(FIX_SENTENCE, H_OPINION)).toBeNull();
    expect(acceptableHeading('호환성과 성능 검증 부담 [F1]', H_TRADE)).toBe('호환성과 성능 검증 부담');
    expect(acceptableHeading(H_OPINION, H_OPINION)).toBeNull();
  });
  it('관점형·기본 소제목', () => {
    expect(isViewpointHeading(H_OPINION)).toBe(true);
    expect(isViewpointHeading('업그레이드 시 걸리는 점')).toBe(true);
    expect(isViewpointHeading(H_TRADE)).toBe(false);
    for (const r of ['concept', 'how', 'usage', 'tradeoff', 'opinion']) expect(headingViolations(defaultHeadingFor(r)!), r).toEqual([]);
  });
});

describe('statement 페르소나 문장형 소제목은 개요에서 유지된다(QA 재현 입력)', () => {
  const raw = (heads: (string | undefined)[]) => ({ title: 'T', sections: heads.map((h, i) => ({ ...(h ? { heading: h } : {}), role: i === 0 ? 'intro' : 'concept', purpose: `p${i}`, factIds: [`F${i * 2 + 1}`, `F${i * 2 + 2}`] })) });
  it('~었어요/~해요/~이에요 소제목이 버려지지 않는다', () => {
    const heads = [undefined, '반복 작업은 하루 두 시간이었어요', '스크립트가 대신 처리해요', '예외 처리는 아직 손이 가요', '결국 남는 건 확인 습관이에요', '호환성 검증이 필요합니다'];
    const ids = new Set(Array.from({ length: 12 }, (_, i) => `F${i + 1}`));
    const o = validateOutline(raw(heads), ids, { requireStructure: false });
    expect(o.sections.map((x) => x.heading)).toEqual(heads);
    for (const h of heads.slice(1)) expect(headingViolations(h!), h).toEqual([]);
  });
});

describe('기본 소제목 — 역할 없음·표 밖 역할·소진', () => {
  it('표 밖 역할·역할 없음도 일반 기본 소제목을 받고 중복을 피한다', () => {
    expect(defaultHeadingFor('overview')).toBe('더 살펴볼 점');
    expect(defaultHeadingFor(undefined, ['더 살펴볼 점'])).toBe('덧붙이는 이야기');
    expect(headingViolations(defaultHeadingFor('overview'))).toEqual([]);
  });
  it('목록이 다 차면 절 첫 문장 앞 두 어절로 결정적 대안, 그것도 안 되면 첫 항목', () => {
    const all = ['걸리는 점과 한계', '남은 한계', '주의할 점', '더 살펴볼 점', '덧붙이는 이야기', '알아 둘 점'];
    expect(defaultHeadingFor('tradeoff', all, 'ggml 백엔드와 아키텍처 지원이 늘었습니다.')).toBe('ggml 백엔드와');
    expect(defaultHeadingFor('tradeoff', all)).toBe('걸리는 점과 한계');
  });
  it('verifyDraft: role 없는 둘째 절 소제목도 삭제되지 않는다', async () => {
    const good = S('릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', [], ['F1', 'F3']);
    const d: Draft = { title: 'Ollama 새 버전', sections: [{ factIds: ['F1', 'F2', 'F3'], paragraphs: [[good]] }, { heading: '압도적인 성능', factIds: ['F1', 'F2', 'F3'], paragraphs: [[S('호환성은 직접 확인해 보는 편이 좋겠습니다.')]] }] };
    const llm = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\] (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[3], cardIds: [], note: 'n', factual: l[3] === good.text, noNewClaim: true, verdict: l[3] === '압도적인 성능' ? 'unsupported' : 'supported' })) });
      }
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      return undefined;
    });
    const r = await verifyDraft(makeBundle(), d, persona, { llm });
    expect(r.status).toBe('passed');
    expect(r.draft.sections[1].heading).toBe('더 살펴볼 점');
  });
});

describe('verifyDraft — intro 아닌 절 소제목은 삭제되지 않는다', () => {
  const good = S('릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', [], ['F1', 'F3']);
  const LIMIT = '업그레이드 전에 호환성과 성능을 직접 확인해 보는 편이 좋겠습니다.';
  const WRAP = '정리하면 당장 바꾸기보다 문서와 변경 사항을 먼저 읽어 보는 쪽이 낫습니다.';
  const draft = (hTrade: string, hOpinion: string): Draft => ({
    title: 'Ollama 새 버전',
    sections: [
      { role: 'intro', factIds: ['F1', 'F2', 'F3'], paragraphs: [[good]] },
      { role: 'tradeoff', heading: hTrade, factIds: ['F1', 'F2', 'F3'], paragraphs: [[S(LIMIT)]] },
      { role: 'opinion', heading: hOpinion, factIds: ['F1', 'F2', 'F3'], paragraphs: [[S(WRAP)]] },
    ],
  });
  function llmWith(bad: Record<string, string>, fixer: () => string, calls: { fix: number } = { fix: 0 }) {
    return mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\] (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[3], cardIds: [], note: 'n', factual: l[3] === good.text, noNewClaim: true, verdict: bad[l[3]] ?? 'supported' })) });
      }
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (sys(m).includes('재진술 검수자')) return JSON.stringify({ results: [...usr(m).matchAll(/^(\d+)\.\nA: /gm)].map((l) => ({ id: Number(l[1]), action: 'keep' })) });
      if (sys(m).includes('고치는 중')) { calls.fix++; return fixer(); }
      if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: usr(m).split('[이을 문단]\n')[1]?.split('\n\n[사실 카드]')[0] ?? '' });
      return undefined;
    });
  }

  it('tradeoff 소제목이 overstated이고 재생성이 delete여도 기본 소제목이 남는다(headingGaps 없음)', async () => {
    const r = await verifyDraft(makeBundle(), draft(H_TRADE, '정리하며 보는 시각'), persona, { llm: llmWith({ [H_TRADE]: 'overstated' }, () => JSON.stringify({ action: 'delete' })) });
    expect(r.status).toBe('passed');
    const sec = r.draft.sections.find((x) => x.role === 'tradeoff')!;
    expect(sec.heading).toBe('걸리는 점과 한계');
    expect(r.review.headingGaps).toBeUndefined();
    expect(r.review.fixes.some((f) => f.before === H_TRADE && f.after === '걸리는 점과 한계')).toBe(true);
  });
  it('재생성이 명사구면 그 소제목을 채택한다(호출 1회)', async () => {
    const calls = { fix: 0 };
    const r = await verifyDraft(makeBundle(), draft(H_TRADE, '정리하며 보는 시각'), persona, { llm: llmWith({ [H_TRADE]: 'overstated' }, () => JSON.stringify({ action: 'rewrite', text: '호환성과 검증 부담' }), calls) });
    expect(r.draft.sections[1].heading).toBe('호환성과 검증 부담');
    expect(calls.fix).toBe(1);
  });
  it('opinion 소제목 fix가 문장형(…했습니다)이면 거절되고 기본 소제목, 명사구 소제목이 유지된다', async () => {
    const r = await verifyDraft(makeBundle(), draft('걸리는 점 정리', '압도적인 성능'), persona, { llm: llmWith({ '압도적인 성능': 'overstated' }, () => JSON.stringify({ action: 'rewrite', text: FIX_SENTENCE })) });
    expect(r.status).toBe('passed');
    const h = r.draft.sections[2].heading!;
    expect(h).not.toBe(FIX_SENTENCE);
    expect(h).toBe('정리하며');
    expect(isSentenceLikeHeading(h, true)).toBe(false);
  });
  it('같은 역할 절이 둘이고 둘 다 위반이면 기본 소제목이 겹치지 않는다', async () => {
    const d = draft('압도적인 성능', '정리하며 보는 시각');
    d.sections.splice(2, 0, { role: 'tradeoff', heading: '압도적인 속도', factIds: ['F1', 'F2', 'F3'], paragraphs: [[S('GPU 메모리가 작은 노트북에서는 큰 모델이 안 돌 수 있어 미리 따져 봐야 합니다.')]] });
    const r = await verifyDraft(makeBundle(), d, persona, { llm: llmWith({ '압도적인 성능': 'overstated', '압도적인 속도': 'overstated' }, () => JSON.stringify({ action: 'delete' })) });
    const hs = r.draft.sections.filter((x) => x.role === 'tradeoff').map((x) => x.heading);
    expect(hs).toHaveLength(2);
    expect(new Set(hs).size).toBe(2);
    expect(hs.every((h) => !!h && isDefaultHeading(h))).toBe(true);
    expect(defaultHeadingFor('tradeoff', ['걸리는 점과 한계'])).toBe('남은 한계');
  });
  it('판단 역할의 관점형 소제목("~의 시각")은 리뷰어 overstated여도 그대로 둔다(수정 호출 없음)', async () => {
    const calls = { fix: 0 };
    const r = await verifyDraft(makeBundle(), draft('걸리는 점 정리', H_OPINION), persona, { llm: llmWith({ [H_OPINION]: 'overstated' }, () => { throw new Error('호출되면 안 됨'); }, calls) });
    expect(r.status).toBe('passed');
    expect(r.draft.sections[2].heading).toBe(H_OPINION);
    expect(calls.fix).toBe(0);
  });
});

describe('isEchoWithCoveredRest — 넓은 heading-echo 판정', () => {
  it('실측 2문장: 남는 낱말이 일반 서술어이거나 글 다른 문장에 있는 낱말뿐', () => {
    expect(isEchoWithCoveredRest(E1, E1_HEAD, ART)).toBe(true);
    expect(isEchoWithCoveredRest(E2, E2_HEAD, ART)).toBe(true);
  });
  it('소제목 낱말로 시작하는 다른 낱말(서버리스)은 면제되지 않고, 수치는 토큰 단위로만 덮인다', () => {
    expect(isEchoWithCoveredRest('서버 보안과 API 정리는 서버리스가 눈에 띕니다.', E1_HEAD, '온프레미스 인프라 환경 이야기')).toBe(false);
    expect(isEchoWithCoveredRest('서버 보안과 API 정리는 8개 항목이 눈에 띕니다.', E1_HEAD, '18.4 버전 항목')).toBe(false);
    expect(isEchoWithCoveredRest('서버 보안과 API 정리는 8개 항목이 눈에 띕니다.', E1_HEAD, '총 8개 항목 항목')).toBe(true);
  });
  it('이름·수치·식별자가 글 다른 곳에 없으면 거절', () => {
    expect(isEchoWithCoveredRest('서버 보안과 API 정리는 mTLS 인증서 설정이 눈에 띕니다.', E1_HEAD, ART)).toBe(false);
    expect(isEchoWithCoveredRest('서버 보안과 API 정리는 포트 8443 설정이 눈에 띕니다.', E1_HEAD, `${ART} 포트`)).toBe(false);
    expect(isEchoWithCoveredRest(E2, E2_HEAD, '온프레미스 환경')).toBe(false); // FP8·KV·MoE가 다른 문장에 없음
    expect(isEchoWithCoveredRest('전혀 다른 이야기를 합니다.', E1_HEAD, ART)).toBe(false);
  });
});

describe('편집자 heading-echo delete — 실측 2문장 적용·정보 낱말 손실은 거절', () => {
  const URLS = ['https://github.com/ggml-org/llama.cpp/releases/tag/v1.0.0', 'https://neurohive.io/en/news/llama-cpp-v1-stable-release-semver/', 'https://huggingface.co/blog/ggml-org/llama-cpp-v1'];
  const bundle = (): ResearchBundle => ({
    category: 'local',
    topic: { title: 'llama.cpp v1.0.0', url: URLS[0], sourceId: 'github:ggml-org/llama.cpp', publishedAt: null },
    sources: URLS.map((url, i) => ({ url, title: `src${i + 1}`, text: `source ${i + 1} text about llama-server security.`.repeat(3), images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: `s${i + 1}` })),
    facts: [{ claim: 'a', quote: 'q', url: URLS[0], sourceTitle: 'src1', publishedAt: null }],
  });
  const newReview = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 0, dedupTrace: { evals: 0, sections: [], merges: [] } });
  const sec = (role: string, heading: string | undefined, paragraphs: DraftSentence[][]) => ({ role, ...(heading ? { heading } : {}), factIds: [], paragraphs });
  const INTRO = S('llama.cpp가 v1.0.0으로 올라가면서 온프레미스 인프라의 배포 환경에 어떤 영향이 있는지 확인해 보고 싶었습니다.', ['S1']);
  const F1 = S('FP8 KV 캐시는 -ctk/-ctv f8_e4m3 플래그와 함께 제공되며, 선택적으로 정적 텐서별 스케일을 지원합니다.', ['S1']);
  const F2 = S('MoE 캐시는 미스 시 CPU 점유율 정책을 사용하며 캐시된 전문가에 대해서는 CPU 대기가 없습니다.', ['S1']);
  const SEC_A = S('보안 쪽에서는 서버 요청 위조 방어가 추가되었습니다.', ['S1']);
  const run = async (d: Draft, target: string) => {
    const num = d.sections.flatMap((s) => s.paragraphs.flat()).findIndex((x) => x.text === target) + 1;
    const llm = mockLlm((m) => (sys(m).includes('마지막으로 읽는 편집자') ? JSON.stringify({ issues: [{ kind: 'heading-echo', sentence: num, action: 'delete', overlaps: [] }] }) : undefined));
    const review = newReview();
    const b = bundle();
    const out = await finalEditorPass(d, buildCardRefs(b), persona, { llm }, undefined, { sources: b.sources }, review);
    return { out, review };
  };
  const mk = (e: string, head: string, other: DraftSentence): Draft => ({ title: 'llama.cpp 릴리스에서 달라진 점', sections: [sec('intro', undefined, [[INTRO]]), sec('concept', '캐시 변경', [[F1, F2]]), sec('concept', head, [[S(e), other]])] });

  it('E1 "서버 보안과 API 정리는 … 직접 신경 써야 할 지점입니다." 삭제 적용', async () => {
    const { out, review } = await run(mk(E1, E1_HEAD, SEC_A), E1);
    expect(out.sections[2].paragraphs.flat().map((x) => x.text)).toEqual([SEC_A.text]);
    expect(review.editorPass!.issues[0].status).toBe('applied');
  });
  it('E2 "메모리 효율과 추론 성능 측면에서는 … 눈에 띕니다." 삭제 적용', async () => {
    const { out, review } = await run(mk(E2, E2_HEAD, SEC_A), E2);
    expect(out.sections[2].paragraphs.flat().map((x) => x.text)).toEqual([SEC_A.text]);
    expect(review.editorPass!.issues[0].status).toBe('applied');
  });
  it('글 다른 곳에 없는 식별자(mTLS)를 잃는 heading-echo 삭제는 거절', async () => {
    const LOSS = '서버 보안과 API 정리는 mTLS 인증서 설정이 눈에 띕니다.';
    const { out, review } = await run(mk(LOSS, E1_HEAD, SEC_A), LOSS);
    expect(out.sections[2].paragraphs.flat().map((x) => x.text)).toContain(LOSS);
    expect(review.editorPass!.issues[0].status).toBe('rejected');
  });
});
