/** ai-social-meta-register: 읽기 리드 메타 기계 삭제 + 뒤 문장 이음 접속어 제거 · 편집자 replace·리뷰 수정의 말투를 코드 register로 (t51RKIwn6Hk 실측 문장) */
import { describe, it, expect } from 'vitest';
import { finalEditorPass, paragraphFirstTexts, stripOrphanedLeadConnectives, isReadingLeadMeta, isSourceReadingMeta, stripDanglingListLeads, stripLeadConnective, registerRuleText, verifyDraft, type ReviewReport } from './verify.js';
import { conformRegister } from './register-fix.js';
import { DEFAULT_BLOG_STYLE } from '../personas/blog-styles.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const SRC = [
  'llama.cpp v1.0.0 release notes',
  'Official release tags are created only when the internal ggml copy matches the released ggml copy.',
  'For MoE models, experts not in GPU memory can be offloaded to the CPU. This release does not guarantee speedups for all models.',
].join('\n\n');
const URL1 = 'https://github.com/ggml-org/llama.cpp/releases/tag/v1.0.0';
const bundle = (): ResearchBundle => ({
  category: 'local',
  topic: { title: 'llama.cpp v1.0.0', url: URL1, sourceId: 'github:ggml-org/llama.cpp', publishedAt: null },
  sources: [{ url: URL1, title: 'llama.cpp v1.0.0', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:ggml-org/llama.cpp' }],
  facts: [
    { claim: 'ggml 사본 일치 조건', quote: 'Official release tags are created only when the internal ggml copy matches the released ggml copy.', url: URL1, sourceTitle: 'llama.cpp v1.0.0', publishedAt: null },
    { claim: 'MoE expert CPU 오프로드', quote: 'experts not in GPU memory can be offloaded to the CPU', url: URL1, sourceTitle: 'llama.cpp v1.0.0', publishedAt: null },
  ],
});

// t51RKIwn6Hk 실측 문장
const INTRO = 'llama.cpp가 v1.0.0을 릴리스하며 API와 ABI 호환성 계약을 명시했습니다. 온프레미스 인프라를 운영하다 보니, 버전 숫자 하나로 하위 호환성 여부를 판단할 수 있게 된 점이 가장 눈에 띄었습니다.';
const INTRO_FEEL = '온프레미스 인프라를 운영하다 보니, 버전 숫자 하나로 하위 호환성 여부를 판단할 수 있게 된 점이 가장 눈에 띄었습니다.';
const LEAD = 'ggml 사본 일치 조건과 성능 관련 문서를 보니 몇 가지 걸리는 점이 있습니다.';
const AFTER = '또한 MoE 모델의 expert가 GPU 메모리에 없을 때 CPU로 연산을 넘기는 기능은 하드웨어와 설정에 따라 결과가 달라질 수 있고, 이번 릴리스가 모든 모델의 속도 향상을 보장하지는 않는다는 점도 명시되어 있습니다.';
const AFTER_STRIPPED = AFTER.replace(/^또한 /, '');
const BEFORE = '공식 릴리스 태그는 내부 ggml 사본이 릴리스된 ggml 사본과 동일할 때만 생성됩니다.';
const WISH = '직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.';
const WISH_EUM = '직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 함';
const WISH_NP = '직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다'; // 마침표 없는 입력은 마침표 없이 변환

const S = (text: string, cardIds: string[] = []): DraftSentence => ({ text, cardIds });
const sec = (role: string, paragraphs: DraftSentence[][], heading?: string) => ({ role, ...(heading ? { heading } : {}), factIds: ['F1', 'F2'], paragraphs });
const newReview = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 0, dedupTrace: { evals: 0, sections: [], merges: [] } });
const texts = (d: Draft, s: number) => d.sections[s].paragraphs.flat().map((x) => x.text);
const num = (d: Draft, text: string): number => d.sections.flatMap((x) => x.paragraphs.flat()).findIndex((x) => x.text === text) + 1;
const style = { ...DEFAULT_BLOG_STYLE, register: 'hapsyo' as const };

const fixture = (): Draft => ({
  title: 'llama.cpp v1.0.0',
  sections: [
    sec('intro', [[S(INTRO)]], '들어가며'),
    sec('concept', [[S(BEFORE, ['F1'])], [S(LEAD), S(AFTER, ['F2'])]], '업그레이드 시 고려할 점과 한계'),
    sec('opinion', [[S('문서에는 성능 향상 보장이 없다고 적혀 있습니다.'), S(WISH)]], '엔지니어 관점에서의 정리'),
  ],
});

function llm(editor: (m: any) => string) {
  return mockLlm((m) => {
    if (sys(m).includes('마지막으로 읽는 편집자')) return editor(m);
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', quote: 'This release does not guarantee speedups for all models.', sourceId: 'S1' })) });
    }
    return undefined;
  });
}
const run = (d: Draft, l: ReturnType<typeof llm>) => {
  const review = newReview();
  const b = bundle();
  return finalEditorPass(d, buildCardRefs(b), persona, { llm: l }, style, { sources: b.sources }, review).then((draft) => ({ draft, review }));
};

describe('읽기 리드 메타', () => {
  it('실측 리드 메타는 true, 도입 소감·내용 문장은 false', () => {
    expect(isReadingLeadMeta(LEAD)).toBe(true);
    expect(isSourceReadingMeta(LEAD)).toBe(true);
    expect(isReadingLeadMeta('릴리스 노트를 읽어 보니 눈에 띄는 점이 있습니다.')).toBe(true);
    expect(isReadingLeadMeta('공식 문서를 살펴보니 짚을 점이 몇 가지 있습니다.')).toBe(true);
    expect(isReadingLeadMeta(INTRO_FEEL)).toBe(false);
    expect(isReadingLeadMeta('문서를 보니 라이선스 변경이 가장 걸립니다.')).toBe(false);
    expect(isReadingLeadMeta('문서를 보니 35개 항목에서 걸리는 점이 있습니다.')).toBe(false);
    expect(isReadingLeadMeta('이 정책은 문서를 보니 걸리는 점이 있습니다.')).toBe(false);
    expect(isReadingLeadMeta('문서를 보니 걸리는 점이 없습니다.')).toBe(false);
  });

  it('기계 삭제 + 뒤 문장의 "또한" 제거, 도입 소감은 보존', () => {
    const d = fixture();
    const base = paragraphFirstTexts(d);
    expect(stripDanglingListLeads(d)).toEqual([LEAD]);
    const changed = stripOrphanedLeadConnectives(d, base);
    expect(texts(d, 1)).toEqual([BEFORE, AFTER_STRIPPED]);
    expect(changed).toEqual([{ before: AFTER, after: AFTER_STRIPPED }]);
    expect(texts(d, 0)).toEqual([INTRO]); // 도입 소감 유지
  });

  it('역할 보호: tradeoff 절의 마지막 voice 문장이면 지우지 않음 / 근거 표식이 있으면 지우지 않음', () => {
    const d = fixture();
    d.sections[1].role = 'tradeoff';
    d.sections[1].paragraphs = [[S(LEAD), S(AFTER, ['F2'])]];
    // voice 문장이 LEAD 하나뿐(AFTER는 사실 문장)이므로 역할 보호
    expect(stripDanglingListLeads(d)).toEqual([]);
    const d2 = fixture();
    d2.sections[1].paragraphs[1][0] = S(LEAD, ['F1']);
    expect(stripDanglingListLeads(d2)).toEqual([]);
  });

  it('finalEditorPass 끝에서 기계 삭제되고 review.fixes·검수 판정에 이음 접속어 제거가 기록됨(LLM 지적 없음)', async () => {
    const d = fixture();
    const review = newReview();
    review.sentences = [{ sentence: AFTER, verdict: 'supported' } as any];
    const b = bundle();
    const l = llm(() => JSON.stringify({ issues: [] }));
    const out = await finalEditorPass(d, buildCardRefs(b), persona, { llm: l }, style, { sources: b.sources }, review);
    expect(texts(out, 1)).toEqual([BEFORE, AFTER_STRIPPED]);
    expect(review.editorPass!.machineRemoved).toEqual([LEAD]);
    expect(review.sentences[0].sentence).toBe(AFTER_STRIPPED);
    expect(review.fixes.some((f) => f.before === AFTER && f.after === AFTER_STRIPPED)).toBe(true);
  });

  it('편집자 delete로 지운 문장 뒤의 "또한"도 제거', async () => {
    const d = fixture();
    const META = '이 글에서는 업그레이드 조건을 정리합니다.';
    d.sections[2].paragraphs = [[S(META), S('또한 ' + WISH)]];
    const l = llm(() => JSON.stringify({ issues: [{ kind: 'meta', sentence: num(d, META), action: 'delete' }] }));
    const { draft } = await run(d, l);
    expect(texts(draft, 2)).toEqual([WISH]);
  });

  it('stripLeadConnective: 접속어만 제거, 빈 문장·표식 시작이면 유지', () => {
    const x = S('그리고 서버가 시작됩니다.');
    expect(stripLeadConnective(x)).toEqual({ before: '그리고 서버가 시작됩니다.', after: '서버가 시작됩니다.' });
    expect(stripLeadConnective(S('한편, 별도 옵션이 있습니다.'))!.after).toBe('별도 옵션이 있습니다.');
    expect(stripLeadConnective(S('또한'))).toBeNull();
    expect(stripLeadConnective(S('또한 [F1]'))).toBeNull();
    expect(stripLeadConnective(S('또다시 시도합니다.'))).toBeNull();
  });
});

describe('편집자 replace·리뷰 수정의 말투', () => {
  it('conformRegister: 합니다체 대상 음슴체는 합니다체로 교정, 이미 맞으면 그대로', () => {
    expect(conformRegister(WISH_EUM, 'hapsyo')).toBe(WISH_NP);
    expect(conformRegister('API 안정화 정책은 하위 개발자를 위한 공식 호환성 계약으로 제공됨', 'hapsyo')).toBe('API 안정화 정책은 하위 개발자를 위한 공식 호환성 계약으로 제공됩니다');
    expect(conformRegister(WISH, 'hapsyo')).toBe(WISH);
    // 경계: 띄어쓰기 없는 "해야함"은 띄워서, 명사 "수임"은 변환하지 않음
    expect(conformRegister('문서화된 사양을 우선시해야함', 'hapsyo')).toBe('문서화된 사양을 우선시해야 합니다');
    expect(conformRegister('대표의 수임', 'hapsyo')).toBeNull();
    expect(conformRegister('이 서버는 중요한 기반임', 'hapsyo')).toBe('이 서버는 중요한 기반입니다');
  });

  it('편집자 grammar replace가 음슴체를 만들면 합니다체로 교정해 적용(음슴체 문장이 본문에 남지 않음)', async () => {
    const d = fixture();
    d.sections[2].paragraphs = [[S('문서에는 성능 향상 보장이 없다고 적혀 있습니다.'), S('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시 해야 합니다.')]];
    const target = texts(d, 2)[1];
    const l = llm(() => JSON.stringify({ issues: [{ kind: 'grammar', sentence: num(d, target), action: 'replace', text: WISH_EUM }] }));
    const { draft, review } = await run(d, l);
    expect(texts(draft, 2)).not.toContain(WISH_EUM);
    expect(texts(draft, 2).every((t) => !/해야 함[.]?$/.test(t))).toBe(true);
    const iss = review.editorPass!.issues.find((i) => i.kind === 'grammar')!;
    expect(iss.status).toBe('applied');
    expect(iss.after).toBe(WISH_NP);
    expect(texts(draft, 2)[1]).toBe(WISH_NP);
  });

  it('교정할 수 없는 끝맺음(해요체 등 비허용 변환)이면 거절', async () => {
    const d = fixture();
    d.sections[2].paragraphs = [[S('문서에는 성능 향상 보장이 없다고 적혀 있습니다.'), S('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시 해야 합니다.')]];
    const target = texts(d, 2)[1];
    const l = llm(() => JSON.stringify({ issues: [{ kind: 'grammar', sentence: num(d, target), action: 'replace', text: '직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 해요.' }] }));
    const { draft, review } = await run(d, l);
    expect(texts(draft, 2)[1]).toBe(target);
    expect(review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
    expect(review.editorPass!.issues[0].reason).toMatch(/말투 불일치/);
  });

  it('편집자 프롬프트에 코드 register 규칙이 들어간다', async () => {
    const d = fixture();
    const l = llm(() => JSON.stringify({ issues: [] }));
    await run(d, l);
    const editorSys = l.calls.map((c) => sys(c.messages)).find((x) => x.includes('마지막으로 읽는 편집자'))!;
    expect(editorSys).toContain(registerRuleText('hapsyo'));
    expect(registerRuleText('hapsyo')).toMatch(/음슴체.*우선/);
  });

  it('리뷰 수정(fix) 프롬프트에 코드 register 규칙이 옛 tone(음슴체) 문구보다 우선하도록 들어가고, 음슴체 수정 결과는 합니다체로 교정된다', async () => {
    const oldTone = { ...persona, tone: '음슴체(~함/~임)', systemPrompt: '당신은 테스터입니다. 말투는 음슴체(~함, ~임)로 씁니다.' } as typeof persona;
    const d: Draft = {
      title: 'llama.cpp v1.0.0',
      sections: [
        sec('intro', [[S('llama.cpp가 v1.0.0을 릴리스했습니다.', ['F1'])]], '들어가며'),
        sec('concept', [[S('릴리스 태그는 내부 ggml 사본이 릴리스된 ggml 사본과 같을 때만 만들어집니다.', ['F1']), S('이 정책은 온프레미스 인프라 관리에 도움이 됩니다.')]], '태그 조건'),
        sec('opinion', [[S('문서상으로는 성능 향상이 보장되지 않습니다.', ['F2'])]], '정리'),
      ],
    };
    let fixSys = '';
    const l = mockLlm((m) => {
      if (sys(m).includes('검수에서 지적된 문장 하나를 고치는 중')) {
        fixSys = sys(m);
        return JSON.stringify({ action: 'rewrite', text: '이 정책은 하위 개발자를 위한 공식 호환성 계약으로 제공됨 [F1]' });
      }
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: /온프레미스/.test(x[4]) ? 'unsupported' : 'supported', noNewClaim: true, factual: true, cardIds: [], note: 'n', quote: 'Official release tags are created only when the internal ggml copy matches the released ggml copy.', sourceId: 'S1' })) });
      }
      return '{}'; // 의견·한계 보강 등 이 테스트와 무관한 호출은 빈 응답
    });
    const r = await verifyDraft(bundle(), d, oldTone, { llm: l, style });
    expect(fixSys).toContain(registerRuleText('hapsyo'));
    const body = r.draft ? r.draft.sections.flatMap((x) => x.paragraphs.flat()).map((x) => x.text) : [];
    expect(body.some((t) => /제공됨[.]?$/.test(t))).toBe(false);
    expect(r.review.fixes.some((f) => /제공됩니다/.test(f.after ?? ''))).toBe(true);
  });
});

describe('같은 사실 병합문의 말투(QA #1)', () => {
  const A = URL1;
  const B = 'https://blog.example.dev/llama-v1';
  const mb = (): ResearchBundle => ({
    category: 'local',
    topic: { title: 'llama.cpp v1.0.0', url: A, sourceId: 'g', publishedAt: null },
    sources: [
      { url: A, title: 't', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'g' },
      { url: B, title: 'b', text: 'llama.cpp v1.0.0 blog\n\nThe release does not guarantee speedups for all models.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'b' },
    ],
    facts: [
      { claim: 'a', quote: 'Official release tags are created only when the internal ggml copy matches the released ggml copy.', url: A, sourceTitle: 't', publishedAt: null },
      { claim: 'b', quote: 'experts not in GPU memory can be offloaded to the CPU', url: A, sourceTitle: 't', publishedAt: null },
      { claim: 'c', quote: 'The release does not guarantee speedups for all models.', url: B, sourceTitle: 't', publishedAt: null },
    ],
  });
  const S1 = '릴리스 태그는 내부 ggml 사본이 릴리스된 사본과 같을 때만 만들어집니다.';
  const S2 = '공식 태그가 붙는 시점은 ggml 사본이 일치하는지로만 정해집니다.';
  const MERGED = '릴리스 태그는 내부 ggml 사본이 릴리스된 사본과 같을 때만 붙고, 공식 태그 시점도 ggml 사본이 일치하는지로만 정해지며, 이번 릴리스의 속도 향상은 보장되지 않는다.';
  it('병합문 끝맺음이 허용 목록 밖("~않는다")이어도 병합은 적용되고 내용이 사라지지 않는다', async () => {
    const d: Draft = { title: 'llama.cpp v1.0.0, 릴리스 태그 조건과 MoE 오프로드', sections: [
      { role: 'intro', heading: 'llama.cpp v1.0.0 릴리스', factIds: ['F1', 'F2', 'F3'], paragraphs: [[S('llama.cpp v1.0.0 릴리스 노트는 ggml 사본 일치 조건을 안내합니다.', ['F1'])]] },
      { role: 'tradeoff', heading: '태그 조건과 성능 한계', factIds: ['F1', 'F2', 'F3'], paragraphs: [[S(S1, ['F1']), S(S2, ['F3'])], [S('MoE 모델의 expert는 GPU 메모리에 없을 때 CPU로 넘길 수 있습니다.', ['F2'])]] },
      { role: 'opinion', heading: '엔지니어 관점', factIds: ['F3'], paragraphs: [[S('모든 모델의 속도 향상을 보장하지 않는다는 점이 아쉽습니다.', ['F3'])]] },
    ] };
    const l = mockLlm((m) => {
      const s = sys(m); const u = usr(m);
      if (s.includes('사실 확인 검수자')) return JSON.stringify({ results: [...new Set([...u.matchAll(/F\d+/g)].map((x) => x[0]))].map((id) => ({ id, supported: true })) });
      if (s.includes('팩트체크 리뷰어')) {
        const lines = [...u.matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        const i1 = lines.findIndex((x) => x[4].trim() === S1); const i2 = lines.findIndex((x) => x[4].trim() === S2);
        return JSON.stringify({ reviews: lines.map((x, k) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', factual: x[3] !== '없음', noNewClaim: true, cardIds: [], note: 'n', ...(k === i2 && i1 >= 0 ? { sameAs: Number(lines[i1][1]) } : {}) })) });
      }
      if (s.includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (s.includes('하나로 병합하는 중')) return JSON.stringify({ action: 'rewrite', text: MERGED + ' [F1]' });
      if (s.includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return '{}';
    });
    const r = await verifyDraft(mb(), d, persona, { llm: l, style, callsLeft: () => 5000 });
    const body = r.draft.sections.flatMap((x) => x.paragraphs.flat()).map((x) => x.text);
    // 병합문이 합니다체로 교정돼 최종 본문에 있고, review.merges 기록도 같은 끝맺음이다
    const MERGED_HAPSYO = MERGED.replace(/않는다\.$/, '않습니다.');
    expect(body).toContain(MERGED_HAPSYO);
    expect(body.some((t) => /않는다\.$/.test(t) && t.includes('보장되지'))).toBe(false);
    expect(r.review.merges!.length).toBeGreaterThan(0);
    expect(r.review.merges![0].merged).toContain('보장되지 않습니다.');
    expect(r.review.merges![0].merged).not.toContain('않는다');
  });
});

describe('이음 접속어 공통 정리(삭제 경로 무관)', () => {
  it('병합 drop(applyFixes)·다듬기 중복 제거 등으로 문단 첫 문장이 된 "또한"을 gated에서 정리, 원래 문단 첫 "또한"은 유지', async () => {
    const d: Draft = { title: 'llama.cpp v1.0.0', sections: [
      { role: 'intro', heading: '들어가며', factIds: ['F1', 'F2'], paragraphs: [[S('llama.cpp v1.0.0 릴리스 노트는 ggml 사본 일치 조건을 안내합니다.', ['F1'])]] },
      { role: 'concept', heading: '태그 조건', factIds: ['F1', 'F2'], paragraphs: [
        [S('릴리스 태그는 내부 ggml 사본이 릴리스된 사본과 같을 때만 만들어집니다.', ['F1'])],
        [S('릴리스 태그는 내부 ggml 사본이 릴리스된 사본과 같을 때만 만들어집니다.', ['F1']), S('또한 MoE 모델의 expert는 GPU 메모리에 없을 때 CPU로 넘길 수 있습니다.', ['F2'])],
      ] },
      { role: 'tradeoff', heading: '한계', factIds: ['F3'], paragraphs: [[S('이번 릴리스가 모든 모델의 속도 향상을 보장하지는 않습니다.', ['F3']), S('직접 검증한 수치는 아니라서 조심스럽습니다.')]] },
      { role: 'opinion', heading: '정리', factIds: ['F2'], paragraphs: [[S('또한 이 조건은 릴리스 노트에 적혀 있습니다.', ['F1']), S('직접 돌려본 수치가 없어서 조심스럽게 봅니다.'), S('문서화된 사양을 먼저 보겠습니다.')]] },
    ] };
    const l = mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', quote: 'experts not in GPU memory can be offloaded to the CPU', sourceId: 'S1' })) });
      }
      return '{}';
    });
    const b2 = bundle();
    b2.sources.push({ url: 'https://blog.example.dev/llama-v1', title: 'b', text: 'llama.cpp v1.0.0 blog\n\nThe release does not guarantee speedups for all models.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'b' });
    b2.facts.push({ claim: 'c', quote: 'The release does not guarantee speedups for all models.', url: 'https://blog.example.dev/llama-v1', sourceTitle: 't', publishedAt: null });
    const r = await verifyDraft(b2, d, persona, { llm: l, style });
    const body = r.draft.sections.flatMap((x) => x.paragraphs.flat()).map((x) => x.text);
    expect(r.reasons).toEqual([]);
    expect(body).toContain('MoE 모델의 expert는 GPU 메모리에 없을 때 CPU로 넘길 수 있습니다.');
    expect(body).not.toContain('또한 MoE 모델의 expert는 GPU 메모리에 없을 때 CPU로 넘길 수 있습니다.');
    // 원래부터 문단 첫 문장이던 "또한"은 건드리지 않는다
    expect(body).toContain('또한 이 조건은 릴리스 노트에 적혀 있습니다.');
  });

  it('stripOrphanedLeadConnectives: 기준선에 있던 문단 첫 문장은 유지, 없던 문장만 정리', () => {
    const d = fixture();
    d.sections[1].paragraphs = [[S('또한 가나다라마바사.')], [S('또한 아자차카타파하.')]];
    const base = new Set(['또한 가나다라마바사.']);
    const ch = stripOrphanedLeadConnectives(d, base);
    expect(ch).toEqual([{ before: '또한 아자차카타파하.', after: '아자차카타파하.' }]);
    expect(texts(d, 1)).toEqual(['또한 가나다라마바사.', '아자차카타파하.']);
  });
});
