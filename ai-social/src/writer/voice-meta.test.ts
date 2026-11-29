/** ai-social-voice-meta: 편집자 meta delete의 overlaps 없는 허용 · 남의 경향 일반화 unsupported · 내용 없는 언급 문장 (pfDlGcIHonQ 실측 문장) */
import { describe, it, expect } from 'vitest';
import { finalEditorPass, isEmptyEvaluationMeta, isMetaShapedVoice, isResearchProcessMeta, isMeaningAnnounceMeta, isMentionOnlySentence, isOthersGeneralization, stripDanglingListLeads, verifyDraft, type ReviewReport } from './verify.js';
import { DEFAULT_BLOG_STYLE } from '../personas/blog-styles.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const SRC = [
  'Ollama v0.40.0 runs models on MLX by default on Apple Silicon.',
  'Models whose architecture MLX does not support keep running on the previous llama.cpp path.',
  'The Ollama blog also mentions GPU Neural Accelerators on M5 chips for faster prompt processing.',
].join('\n\n');
const URL1 = 'https://modelfit.io/blog/ollama-0-40-0-mlx-default-apple-silicon/';
const bundle = (): ResearchBundle => ({
  category: 'local',
  topic: { title: 'Ollama v0.40.0', url: URL1, sourceId: 'x:y', publishedAt: null },
  sources: [{ url: URL1, title: 'Ollama v0.40.0', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'x:y' }],
  facts: [
    { claim: 'MLX 기본', quote: 'Ollama v0.40.0 runs models on MLX by default on Apple Silicon.', url: URL1, sourceTitle: 'Ollama v0.40.0', publishedAt: null },
    { claim: '미지원 아키텍처', quote: 'Models whose architecture MLX does not support keep running on the previous llama.cpp path.', url: URL1, sourceTitle: 'Ollama v0.40.0', publishedAt: null },
    { claim: 'M5 가속', quote: 'The Ollama blog also mentions GPU Neural Accelerators on M5 chips for faster prompt processing.', url: URL1, sourceTitle: 'Ollama v0.40.0', publishedAt: null },
  ],
});

// pfDlGcIHonQ 실측 문장
const INTRO1 = 'Ollama v0.40.0이 Apple Silicon에서 MLX를 기본 런타임으로 전환했다는 소식을 접했습니다.';
const READ_META = "단순한 속도 업그레이드인지, 아니면 아키텍처 라우팅 변경인지 확인하기 위해 자료에서 관련 내용을 정리하며 문서에 적힌 '변경'의 실체가 무엇인지 확인합니다.";
const ANNOUNCE = "v0.40.0에서 '기본 전환'이 의미하는 바는 명확합니다.";
const BOUNDARY = '이 부분은 문서상으로는 명확한 경계선이 그어져 있는 것으로 보입니다.';
const TREND = "여기서 좀 걸리는 것은 많은 사용자들이 '새로운 런타임'을 '더 적은 메모리 사용'과 동일시하는 경향입니다.";
const MANY = '이 변경의 영향을 받지 않는 사용자들이 생각보다 많다는 점을 문서에서 확인할 수 있습니다.';
const MENTION = '참고로 Ollama 블로그는 M5 칩에서의 GPU Neural Accelerators 활용도 언급합니다.';
const CONCL = '최종 판단은 자신의 장비에서 직접 확인해서 내려야 합니다.';
const FACT13 = 'Gemma 4 12B 모델에서 NVFP4는 4비트 양자화(q4_K_M)의 품질 손실을 약 절반으로 줄이면서도 성능을 유지하는 것으로 문서에 나와 있습니다.';
const FACT_A = 'MLX 런타임이 아직 지원하지 않는 아키텍처의 모델은 이전 경로(llama.cpp)에서 계속 실행됩니다.';
const FACT_B = 'NVFP4는 모델 가중치의 지역적 동적 범위를 더 밀접하게 추적합니다.';

const S = (text: string, cardIds: string[] = []): DraftSentence => ({ text, cardIds });
const sec = (role: string, paragraphs: DraftSentence[][], heading?: string) => ({ role, ...(heading ? { heading } : {}), factIds: ['F1', 'F2', 'F3'], paragraphs });
const newReview = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 0, dedupTrace: { evals: 0, sections: [], merges: [] } });
const texts = (d: Draft, s: number) => d.sections[s].paragraphs.flat().map((x) => x.text);
const num = (d: Draft, text: string): number => d.sections.flatMap((x) => x.paragraphs.flat()).findIndex((x) => x.text === text) + 1;
const style = { ...DEFAULT_BLOG_STYLE, register: 'hapsyo' as const };

const fixture = (): Draft => ({
  title: 'Ollama v0.40.0 MLX 기본 전환',
  sections: [
    sec('intro', [[S(INTRO1), S(READ_META)]], '들어가며'),
    sec('concept', [[S(FACT_A, ['F2']), S(BOUNDARY)], [S(FACT_B, ['F1']), S(FACT13, ['F1'])]], 'MLX가 기본값이 된다는 것의 의미'),
    sec('tradeoff', [[S('속도 개선은 아직 확인할 수 없습니다.'), S(TREND), S(MANY)]], '검증되지 않은 메모리 절약'),
    sec('opinion', [[S('라우팅 변경으로 보는 편이 맞습니다.'), S(CONCL)]], '엔지니어의 관점'),
  ],
});

function llm(editor: (m: any) => string) {
  return mockLlm((m) => {
    if (sys(m).includes('마지막으로 읽는 편집자')) return editor(m);
    return undefined;
  });
}
const run = (d: Draft, l: ReturnType<typeof llm>) => {
  const review = newReview();
  const b = bundle();
  return finalEditorPass(d, buildCardRefs(b), persona, { llm: l }, style, { sources: b.sources }, review).then((draft) => ({ draft, review }));
};
const metaIssue = (d: Draft, t: string) => ({ kind: 'meta', sentence: num(d, t), action: 'delete', reason: '메타' });

describe('편집자 meta delete: overlaps 없이 허용', () => {
  it('실측 메타(읽기 메타·경계선 빈 평가·경향 일반화)는 overlaps 없이 삭제', async () => {
    const d = fixture();
    const l = llm(() => JSON.stringify({ issues: [metaIssue(d, READ_META), metaIssue(d, BOUNDARY), metaIssue(d, TREND)] }));
    const { draft, review } = await run(d, l);
    expect(texts(draft, 0)).not.toContain(READ_META);
    expect(texts(draft, 1)).not.toContain(BOUNDARY);
    expect(texts(draft, 2)).not.toContain(TREND);
    expect(review.editorPass!.issues.filter((i) => i.status === 'applied').length).toBeGreaterThanOrEqual(3);
  });

  it('사실 문장(마커·새 수치·이름)을 meta로 지적하면 계속 거절', async () => {
    const d = fixture();
    const l = llm(() => JSON.stringify({ issues: [metaIssue(d, FACT13), metaIssue(d, FACT_A)] }));
    const { draft, review } = await run(d, l);
    expect(texts(draft, 1)).toContain(FACT13);
    expect(texts(draft, 1)).toContain(FACT_A);
    expect(review.editorPass!.issues.every((i) => i.status === 'rejected')).toBe(true);
  });

  it('마커 없는 voice라도 글 어디에도 없는 새 이름·수치가 있으면 거절', async () => {
    const d = fixture();
    const NEW = '이 부분은 문서상으로는 Zorblax 3.7의 경계선이 명확한 것으로 보입니다.';
    d.sections[1].paragraphs[0][1] = S(NEW);
    const l = llm(() => JSON.stringify({ issues: [metaIssue(d, NEW)] }));
    const { draft } = await run(d, l);
    expect(texts(draft, 1)).toContain(NEW);
  });

  it('메타 형태 문장도 글 어디에도 없는 새 토큰이 있으면 거절(사실 토큰 가드)', async () => {
    const NEW = '이 부분은 문서상으로는 Zorblax 3.7의 경계선이 명확한 것으로 보입니다.';
    expect(isMetaShapedVoice(NEW)).toBe(true);
    const d = fixture();
    d.sections[1].paragraphs[0][1] = S(NEW);
    const { draft } = await run(d, llm(() => JSON.stringify({ issues: [metaIssue(d, NEW)] })));
    expect(texts(draft, 1)).toContain(NEW);
  });

  it('역할 보호 유지: opinion 절 마지막 voice 문장은 meta 지적이어도 남음 (결론 마지막 voice)', async () => {
    const d = fixture();
    d.sections[3].paragraphs = [[S(CONCL)]];
    d.sections[3].paragraphs[0].unshift(S(FACT_B, ['F1']));
    const l = llm(() => JSON.stringify({ issues: [metaIssue(d, CONCL)] }));
    const { draft, review } = await run(d, l);
    expect(texts(draft, 3)).toContain(CONCL);
    expect(review.editorPass!.issues[0].reason).toMatch(/역할 보호/);
  });

  it('절이 비게 되는 삭제는 계속 거절', async () => {
    const d = fixture();
    d.sections[1].paragraphs = [[S(BOUNDARY)]];
    const l = llm(() => JSON.stringify({ issues: [metaIssue(d, BOUNDARY)] }));
    const { draft } = await run(d, l);
    expect(texts(draft, 1)).toEqual([BOUNDARY]);
  });
});

describe('편집자 meta 경로: 메타 형태 한정', () => {
  it('판단 voice("라우팅 변경으로 보는 편이 맞습니다.")는 meta로 오지적해도 거절', async () => {
    const JUDGE = '라우팅 변경으로 보는 편이 맞습니다.';
    const d = fixture();
    d.sections[1].paragraphs = [[S(FACT_A, ['F2']), S(JUDGE), S('업데이트 절차를 다시 확인하게 만듭니다.')]];
    const l = llm(() => JSON.stringify({ issues: [metaIssue(d, JUDGE)] }));
    const { draft } = await run(d, l);
    expect(texts(draft, 1)).toContain(JUDGE);
  });

  it('예고 문장(의미 예고)은 편집자 경로에서 overlaps 없이 삭제', async () => {
    const d = fixture();
    d.sections[1].paragraphs = [[S(ANNOUNCE), S(FACT_A, ['F2']), S(FACT_B, ['F1'])]];
    const l = llm(() => JSON.stringify({ issues: [metaIssue(d, ANNOUNCE)] }));
    const { draft } = await run(d, l);
    expect(texts(draft, 1)).not.toContain(ANNOUNCE);
  });

  it('메타 형태 판정 목록', () => {
    expect(isResearchProcessMeta(READ_META)).toBe(true);
    expect(isEmptyEvaluationMeta(BOUNDARY)).toBe(true);
    expect(isEmptyEvaluationMeta('라우팅 변경으로 보는 편이 맞습니다.')).toBe(false);
    expect(isMetaShapedVoice(TREND)).toBe(true);
    expect(isMetaShapedVoice('업데이트 절차를 다시 확인하게 만듭니다.')).toBe(false);
  });
});

describe('의미 예고 메타', () => {
  it('실측 예고 문장은 true, 내용 문장은 false', () => {
    expect(isMeaningAnnounceMeta(ANNOUNCE)).toBe(true);
    expect(isMeaningAnnounceMeta("'기본 전환'이 의미하는 바는 단순합니다.")).toBe(true);
    expect(isMeaningAnnounceMeta("'기본 전환'이 의미하는 바는 업데이트 후 런너가 바뀐다는 것입니다.")).toBe(false);
    expect(isMeaningAnnounceMeta('이 변경이 의미하는 바는 명확하지 않습니다.')).toBe(false);
  });

  it('뒤에 문장이 이어지면 기계 삭제(역할 보호·마커 유지)', () => {
    const d = fixture();
    d.sections[1].paragraphs = [[S(INTRO1 + ' 그 의미를 봅니다.'), S(ANNOUNCE), S(FACT_A, ['F2'])]];
    // 도입 절의 자료 확인 과정 메타(READ_META)도 기계 삭제 대상(ai-social-meta-leak)이라 먼저 확인하고, 이후 케이스는 도입 절을 단순하게 둔다
    expect(stripDanglingListLeads(d)).toEqual([READ_META, ANNOUNCE]);
    const plain = (x: Draft) => { x.sections[0].paragraphs = [[S(INTRO1)]]; return x; };
    const d2 = plain(fixture());
    d2.sections[1].paragraphs = [[S(ANNOUNCE, ['F1']), S(FACT_A, ['F2'])]];
    expect(stripDanglingListLeads(d2)).toEqual([]);
    const d3 = plain(fixture());
    d3.sections[1].paragraphs = [[S(ANNOUNCE), { text: '$ ollama run gemma', cardIds: [], code: true }]];
    expect(stripDanglingListLeads(d3)).toEqual([]);
  });

  it('편집자 경로: 바로 뒤가 명령 줄이면 예고 문장도 유지', async () => {
    const d = fixture();
    d.sections[1].paragraphs = [[S(FACT_A, ['F2']), S(ANNOUNCE), { text: '$ ollama run gemma', cardIds: [], code: true }]];
    const { draft } = await run(d, llm(() => JSON.stringify({ issues: [metaIssue(d, ANNOUNCE)] })));
    expect(texts(draft, 1)).toContain(ANNOUNCE);
  });
});

describe('남의 인식·경향·다수 일반화', () => {
  it('실측 2문장은 true, 글쓴이 의견·원문 사실·수치 문장은 false', () => {
    expect(isOthersGeneralization(TREND)).toBe(true);
    expect(isOthersGeneralization(MANY)).toBe(true);
    expect(isOthersGeneralization('보통 사용자는 기본값을 그대로 씁니다.')).toBe(true);
    expect(isOthersGeneralization('대부분 메모리가 줄어든다고 생각합니다.')).toBe(true);
    expect(isOthersGeneralization('최종 판단은 자신의 장비에서 직접 확인해서 내려야 합니다.')).toBe(false);
    expect(isOthersGeneralization(BOUNDARY)).toBe(false);
    expect(isOthersGeneralization('저는 메모리 절약 효과가 있다고 생각합니다.')).toBe(false);
    expect(isOthersGeneralization(FACT_A)).toBe(false);
  });

  it('verifyDraft: 리뷰어가 supported·noNewClaim으로 통과시켜도 근거 quote가 없으면 unsupported 위반(수정 불가면 삭제), 원문 quote가 있으면 통과', async () => {
    const run2 = async (quote: string | undefined) => {
      const d: Draft = { title: 'Ollama v0.40.0', sections: [sec('concept', [[S(FACT_A, ['F2']), S(MANY)]], '영향 범위')] };
      const b = bundle();
      const l = mockLlm((m) => {
        if (sys(m).includes('팩트체크 리뷰어')) {
          const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
          return JSON.stringify({ reviews: lines.map((l2) => ({ i: Number(l2[1]), sentence: l2[4].trim(), verdict: 'supported', noNewClaim: true, factual: l2[3] !== '없음', cardIds: l2[3] === '없음' ? [] : l2[3].split(','), note: 'n', ...(quote && l2[3] === '없음' ? { quote, sourceId: 'S1' } : {}) })) });
        }
        if (sys(m).includes('검수에서 지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'delete' });
        if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
        return '{}';
      });
      return verifyDraft(b, d, persona, { llm: l, style });
    };
    const bad = await run2(undefined);
    expect(JSON.stringify(bad.review)).toContain('남의 인식·경향·다수 일반화');
    expect(bad.draft.sections.flatMap((x) => x.paragraphs.flat()).map((x) => x.text)).not.toContain(MANY);
    const ok = await run2('Models whose architecture MLX does not support keep running on the previous llama.cpp path.');
    expect(JSON.stringify(ok.review)).not.toContain('남의 인식·경향·다수 일반화');
  });
});

describe('내용 없는 언급 문장', () => {
  it('실측 문장은 true, 내용을 전하는 인용·일반 문장은 false', () => {
    expect(isMentionOnlySentence(MENTION)).toBe(true);
    expect(isMentionOnlySentence('참고로 문서는 업데이트 절차도 언급합니다.')).toBe(true);
    expect(isMentionOnlySentence('참고로 새 런타임은 메모리 사용도 언급합니다.')).toBe(true);
    expect(isMentionOnlySentence('한편 새 런타임은 메모리 사용도 거론합니다.')).toBe(true);
    expect(isMentionOnlySentence('참고로 Ollama 블로그는 M5 칩에서 GPU Neural Accelerators를 활용한다고 언급합니다.')).toBe(false);
    expect(isMentionOnlySentence('Ollama 블로그는 M5 칩에서 프롬프트 처리가 빨라진다고 언급합니다.')).toBe(false);
    expect(isMentionOnlySentence('이 문서는 설치 절차와 업데이트 방법을 다룹니다.')).toBe(false);
    expect(isMentionOnlySentence('참고로 이 문서는 설치 절차와 업데이트 방법을 다룹니다.')).toBe(true);
    expect(isMentionOnlySentence(FACT_A)).toBe(false);
  });

  it('verifyDraft: 언급 문장은 위반으로 잡혀 수정 경로(내용 한 문장)로 정리됨', async () => {
    const d: Draft = { title: 'Ollama v0.40.0', sections: [sec('concept', [[S(FACT_A, ['F2']), S(MENTION, ['F3'])]], '그 밖의 소식')] };
    const b = bundle();
    const NEW = 'M5 칩에서는 GPU Neural Accelerators로 프롬프트 처리가 빨라진다고 합니다. [F3]';
    let fixUser = '';
    const l = mockLlm((m) => {
      if (sys(m).includes('검수에서 지적된 문장 하나를 고치는 중')) { fixUser += usr(m); return JSON.stringify({ action: 'rewrite', text: NEW }); }
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: true, cardIds: x[3] === '없음' ? [] : x[3].split(','), note: 'n', quote: 'The Ollama blog also mentions GPU Neural Accelerators on M5 chips for faster prompt processing.', sourceId: 'S1' })) });
      }
      return '{}';
    });
    const r = await verifyDraft(b, d, persona, { llm: l, style });
    expect(fixUser).toContain('내용 없는 언급 문장');
    const body = r.draft!.sections.flatMap((x) => x.paragraphs.flat()).map((x) => x.text);
    expect(body).not.toContain(MENTION);
  });
});
