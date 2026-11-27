/** ai-social-closing-register: 끝나지 않은 조각 문장(연결어미·명사 끝) 판정·평가 단계 교정·발행 직전 안전망·음슴체 0개 보장 */
import { describe, expect, it } from 'vitest';
import { CLOSING_GUIDE, DEFAULT_BLOG_STYLE } from '../personas/blog-styles.js';
import { classifyEnding, findStyleViolations, isFragmentSentence, unitKey } from './quality.js';
import { conformRegister, finalRegisterSweep, findFragmentSentences, fixRegister, removeFragmentSentences } from './register-fix.js';
import { finalGate, verifyDraft } from './verify.js';
import { buildCardRefs, type Draft } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const S = (text: string, cardIds: string[] = [], extra: object = {}) => ({ text, cardIds, ...extra });
const FRAG = '최종 판단은 직접 확인해서.';
const mk = (...paras: ReturnType<typeof S>[][]): Draft => ({ title: 't', sections: [{ role: 'opinion', factIds: [], paragraphs: paras }] });
const texts = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flatMap((p) => p.map((x) => x.text)));

describe('CLOSING_GUIDE·교정 프롬프트에 미완결 따옴표 인용이 없다', () => {
  it('따옴표로 인용한 연결어미 조각 예시가 없다', () => {
    for (const g of Object.values(CLOSING_GUIDE)) expect(g).not.toMatch(/"[^"]*(?:해서|하고|하며|하지만|는데)"/);
  });
});

// QA 회차 1 프로브: 말투와 무관하게 완결 종결어미로 끝나지 않는 조각
const FRAGMENTS = [
  FRAG, '최종 판단은 독자 몫.', '결론은 비용.', '확인 결과.',
  '문서를 먼저 읽고.', '설치해 두고.', '여기까지 하고.', '한 번 더 해 보고.',
  '확인해 봐서.', '버전이 오래돼서.', '쓰다 보니.', '확인해 봤더니.',
  '설정을 바꾸면.', '서버가 느리다면.', '먼저 확인하려면.', '설치하고 나서.',
  '직접 확인하고.', '성능은 좋지만.', '설정을 확인하면.', '값을 확인해서', '그런데.', '써 보니.',
  '그래서 직접 확인하는.', '문서가 말하는 범위 안에서만.', '이 부분은 아직 확인 중.',
  // 회차 3 QA #4: URL 포함·혼합 명사 끝 조각
  '자세한 내용은 https://example.com/a 에서 확인하고.', '지원 범위는 macOS와 Linux.', '결론은 세 가지.', '가격은 $5.', '문서는 "README".',
  // 회차 2 QA #2: 영문·숫자·인용·괄호로 끝난 조각
  '지원 버전은 v1.0.0.', '지원하는 모델은 GPT-4.', '최종 판단은 "직접 확인".', '최종 판단은 독자 몫(v2).', '최종 판단은 독자 몫 (참고).', '결론은 "비용"',
];
// 평서체·해체 완결 종결(QA 회차 2 #1) — 오탐 0
// QA 회차 3 구어 세트(완결): 반말·해체·옛말투. 연결어미로 볼 수 있는 ~던데·~더라고, 부사형과 구분 안 되는 ~하게, ~이만은 조각으로 남긴다(근거: handoff)
const COLLOQUIAL_COMPLETE = [
  '오늘은 여기까지 할래.', '내일 다시 해 볼래.', '이건 내가 확인해 볼게.', '다음에 또 올게.', '이 정도면 다 됐어.', '좋아.', '그래.', '맞아.', '한번 해 보세.',
  '이리 한번 해 보소.', '이제 알겠구먼.', '그건 좀 어때.', '내일 다시 오마.', '같이 가세.', '이제 알겠구려.', '그만 하오.', '정말 그렇소.', '괜찮아.', '나도 몰라.',
  '그건 아니야.', '있어.', '없어.', '다 같아.', '꽤 많아.', '너무 어려워.', '이건 쉬워.', '정말 빨라.', '조금 느려.', '벌써 했어.', '어제 봤어.', '이미 갔어.',
  '그럴 줄 알았어.', '이제 슬슬 시작할까.', '그건 좀 이상한가.', '어디 한번 먹어 봐.', '그것 좀 줘.', '글쎄.', '그러게.', '이래.', '저래.', '그럴 수도 있지.',
  '맛있게 먹어라.', '네가 직접 써 보렴.', '네가 해 보려무나.', '곧 끝나려나.',
];
const DA_COMPLETE = [
  '직접 써 보니 확실히 빨랐더라.', '예전엔 이렇게 동작하더라.', '조만간 정식으로 풀리리라.', '한 번 직접 확인해 보아라.', '이 부분은 내가 확인해 줄게.',
  '이게 정말 최선이냐.', '결국 해야 하는 일이야.', '그래, 알겠어.', '그럴걸.', '이건 좀 다르군.', '같이 읽어 보자.', '그 정도는 해 보마.',
];
const COMPLETE = [
  '최종 판단은 직접 확인해서 내리시기 바랍니다.', '직접 확인해서 판단합니다.', '정상 문장입니다.', '그래서 직접 확인해 봤는데, 결과는 좋았습니다.',
  '자동 저장을 지원하는 기능이 있습니다.', '확인하는 김에 설정도 바꿨습니다.', '설치하고 나서 재시작하면 됩니다.', '서버가 느리다면 로그부터 보세요.',
  '결과는 꽤 좋아요.', '이 설정은 기본값이거든요.', '직접 해 보니 편하네요.', '그렇지.', '이건 좀 다르군요.', '효과는 확실합니다!',
  '무엇을 확인해서?', '이것도 가능한가요?', '맛있는 라면입니다.', '화면이 바뀝니다.',
  '`npm test`', '서버는 "열려 있습니다."', '버전은 v1.0.0입니다.', '`lms chat`을 실행합니다.', '`npm test`로 확인합니다.', '"안녕하세요"', '결과는 "정상입니다".',
  '자세한 내용은 문서를 참고하세요(v2).', '문제 1: 메모리 플래그 충돌', '1단계: 파일 열기', '설정 파일 열기?',
  '· 문서를 먼저 읽어서.', '① 설치해서.', '- 설정을 바꿔서.', '1. 문서를 읽고.', '※ 참고로 확인해서.', '제목: 확인하는',
  '참고: 공식 문서를 읽고.', '$ npm install foo 하고', '![이미지 설명 확인해서](a.png)',
];

describe('isFragmentSentence (완결 종결어미로 끝나지 않으면 조각)', () => {
  it.each(FRAGMENTS)('조각: %s', (t) => expect(isFragmentSentence(t)).toBe(true));
  it.each(COMPLETE)('완결·제외: %s', (t) => expect(isFragmentSentence(t)).toBe(false));
  it.each(DA_COMPLETE)('평서체·해체 완결: %s', (t) => expect(isFragmentSentence(t)).toBe(false));
  it.each(COLLOQUIAL_COMPLETE)('구어 완결: %s', (t) => expect(isFragmentSentence(t)).toBe(false));
  it.each([
    '공식 문서는 https://example.com/a입니다.', '자세한 내용은 https://example.com/a에서 확인합니다.', '설치 가이드는 https://example.com/docs/install를 참고하세요.',
    '공식 문서는 https://example.com/a예요.', '출처는 https://example.com/a이에요.', '여기에 올라와 있어요 https://example.com/a 확인했어요.',
    '자세한 내용은 https://example.com/a에서 볼 수 있습니다.', '이 링크(https://example.com/a)를 참고합니다.',
  ])('URL 직후 한글 서술어가 있는 정상문은 완결(회차 5 #1): %s', (t) => expect(isFragmentSentence(t)).toBe(false));
  it.each(['공식 문서는 https://example.com/a.', '자세한 내용은 https://example.com/a', '자세한 내용은 https://example.com/a에서 확인하고.'])('URL 끝·URL 뒤 연결어미 조각은 계속 조각: %s', (t) => expect(isFragmentSentence(t)).toBe(true));
  it.each(['설치하니까.', '확인하니까.', '바꾸니까.', '값이 크길래.', '설치했길래.', '이게 더 빠르기에.', '있으니까.'])('연결어미 ~니까·~길래·~기에는 조각(회차 5 #2): %s', (t) => expect(isFragmentSentence(t)).toBe(true));
  it.each(['오늘은 여기까지 할까.', '이제 슬슬 볼래.', '갈까요?', '지금 갈까.', '정말 가도 될까요.', '설치하시겠습니까', '지금 시작합니까.', '이게 맞습니까.', '이것이 맞나요.', '내일 갈래.', '나중에 올래.'])('정상 ~까·~ㄹ래·ㅂ니까는 완결: %s', (t) => expect(isFragmentSentence(t)).toBe(false));
  it.each(['예전엔 이랬다던데.', '이렇게 쓰더라고.', '결과는 아직 모르는데.', '천천히 하게.', '독자.', '분야.', '이해.'])('연결어미·명사 조각으로 유지: %s', (t) => expect(isFragmentSentence(t)).toBe(true));
  it('음슴체는 조각이 아니라 말투 위반으로 따로 분류된다', () => {
    for (const t of ['효과가 있을 듯.', '한 번 확인해 봄.', '차이가 꽤 큼.', '옵션이 필요함.', '아쉬움.']) {
      expect(isFragmentSentence(t)).toBe(false);
      expect(classifyEnding(t)).toBe('eumseum');
    }
  });
  it('코드 줄은 제외', () => {
    expect(findFragmentSentences(mk([S('npm 설치해서', [], { code: true })]))).toEqual([]);
  });
});

describe('평가 단계 위반(findStyleViolations)', () => {
  const style = { register: 'hapsyo' as const, emoji: 'none' as const, laughter: 'none' as const };
  it('조각 문장은 말투 비율과 무관하게 위반으로 올라온다', () => {
    const d = mk([S('정상입니다.'), S(FRAG)]);
    const v = findStyleViolations(d, style);
    expect(v.get(unitKey(0, 0, 1))?.[0]).toContain('조각');
    expect(v.has(unitKey(0, 0, 0))).toBe(false);
  });
  it.each(['hapsyo', 'haeyo', 'da'] as const)('음슴체 1문장도 %s 페르소나에서는 위반', (register) => {
    const d = mk([S('정상입니다.'), S('효과가 있을 듯.')]);
    expect(findStyleViolations(d, { ...style, register }).get(unitKey(0, 0, 1))?.[0]).toContain('음슴체');
  });
  it('음슴체 페르소나는 음슴체 위반이 없다', () => {
    expect(findStyleViolations(mk([S('옵션이 필요함.')]), { ...style, register: 'eumseum' }).size).toBe(0);
  });
});

describe('conformRegister: 조각은 거절(null)', () => {
  it('고쳐 쓴 문장이 조각이면 null, 완결이면 그대로', () => {
    expect(conformRegister(FRAG, 'hapsyo')).toBeNull();
    expect(conformRegister('최종 판단은 독자 몫.', 'hapsyo')).toBeNull();
    expect(conformRegister('최종 판단은 "직접 확인".', 'hapsyo')).toBeNull(); // 인용 끝 조각도 거절(회차 3 #3)
    expect(conformRegister("지원 버전은 '1.0'.", 'hapsyo')).toBeNull();
    expect(conformRegister('최종 판단은 직접 확인해서 내리시기 바랍니다.', 'hapsyo')).toBe('최종 판단은 직접 확인해서 내리시기 바랍니다.');
  });
});

describe('finalRegisterSweep(발행 직전 결정적 안전망)', () => {
  it('조각 삭제 + 음슴체 기계 교정, 빈 문단·섹션은 걷고 kept에는 넣지 않는다', () => {
    const d: Draft = {
      title: 't',
      sections: [
        { role: 'concept', factIds: [], paragraphs: [[S('옵션이 필요함.'), S('정상입니다.')]] },
        { role: 'opinion', factIds: [], paragraphs: [[S(FRAG)]] },
      ],
    };
    const review: any = {};
    finalRegisterSweep(d, 'hapsyo', review);
    expect(texts(d)).toEqual(['옵션이 필요합니다.', '정상입니다.']);
    expect(d.sections).toHaveLength(1);
    expect(review.registerFix.removedFragments).toEqual([FRAG]);
    expect(review.registerFix.kept).toEqual([]);
  });
  it('깨끗한 글은 review를 건드리지 않는다', () => {
    const d = mk([S('정상입니다.'), S('$ npm test', [], { code: true })]);
    const review: any = {};
    finalRegisterSweep(d, 'hapsyo', review);
    expect(review.registerFix).toBeUndefined();
  });
  it('조각만 지우고 정상 문장은 지우지 않는다. 조각 바로 뒤가 지시어 문장이면 삭제하지 않고 발행 차단 사유로 돌려준다', () => {
    const d = mk([S('설정은 세 단계입니다.'), S('마지막 단계는 직접 확인해서.', ['F1']), S('그 단계가 가장 중요합니다.'), S('이런 점도 있습니다.'), S('보안 옵션도 있습니다.')]);
    const review: any = { fixes: [] };
    const reasons = finalRegisterSweep(d, 'hapsyo', review);
    expect(texts(d)).toEqual(['설정은 세 단계입니다.', '그 단계가 가장 중요합니다.', '이런 점도 있습니다.', '보안 옵션도 있습니다.']);
    expect(review.registerFix.removedFragments).toEqual(['마지막 단계는 직접 확인해서.']);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toContain('그 단계가');
    // #5: review.fixes에도 삭제 기록(근거 카드 포함)
    expect(review.fixes).toEqual([{ before: '마지막 단계는 직접 확인해서.', after: null, reasons: [expect.stringContaining('F1')] }]);
  });
  it('지시 대상이 글 앞부분인 정상 문장(조각 뒤가 아님)은 그대로 남고 사유도 없다', () => {
    const d = mk([S('이 글에서는 설정을 정리합니다.'), S('그 단계가 가장 중요합니다.')], [S(FRAG)], [S('보안 옵션도 있습니다.')]);
    const reasons = finalRegisterSweep(d, 'hapsyo', {});
    expect(texts(d)).toEqual(['이 글에서는 설정을 정리합니다.', '그 단계가 가장 중요합니다.', '보안 옵션도 있습니다.']);
    expect(reasons).toEqual([]);
  });
  it('조각 뒤 문장이 접속어(그런데)·코드 줄이면 사유 없음', () => {
    const d = mk([S(FRAG), S('그런데 설정은 그대로입니다.')], [S(FRAG), S('$ npm test', [], { code: true }), S('그 결과가 중요합니다.')]);
    expect(finalRegisterSweep(d, 'hapsyo', {})).toEqual([]);
  });
  it('removeFragmentSentences는 코드 줄을 지우지 않는다', () => {
    expect(removeFragmentSentences(mk([S('npm 설치해서', [], { code: true })])).removed).toEqual([]);
  });
  it('eumseumOnly: 문체 프로필 없는 글의 평서체는 변환하지 않고 음슴체만 변환', () => {
    const d = mk([S('옵션이 필요하다.'), S('옵션이 필요함.')]);
    finalRegisterSweep(d, 'hapsyo', {}, { eumseumOnly: true });
    expect(texts(d)).toEqual(['옵션이 필요하다.', '옵션이 필요합니다.']);
  });
});

describe('fixRegister: 표에 없는 음슴체도 LLM 끝맺음 교정(endingOnlyChange 검사)', () => {
  it('"~듯"·"~큼"은 LLM이 끝맺음만 바꾸면 채택, 그 밖은 원문 유지', async () => {
    const d = mk([S('효과가 있을 듯.'), S('차이가 꽤 큼.')]);
    const llm = { chat: async () => JSON.stringify({ fixes: [{ n: 1, text: '효과가 있을 듯합니다.' }, { n: 2, text: '차이가 아주 큽니다.' }] }) };
    const r = await fixRegister(d, 'hapsyo', { llm } as any);
    expect(r.fixed.map((f) => f.how)).toEqual(['llm']);
    expect(texts(d)[0]).toBe('효과가 있을 듯합니다.');
    expect(texts(d)[1]).toBe('차이가 꽤 큼.');
  });
});

describe('finalGate 말투 검사', () => {
  const cards = new Map();
  it('음슴체·조각이 남으면 사유를 기록해 폐기, 음슴체 페르소나는 음슴체 허용', () => {
    const d = mk([S('효과가 있을 듯.'), S(FRAG)]);
    const r = finalGate(d, cards, { register: 'hapsyo' }).join('|');
    expect(r).toContain('말투 위반: 음슴체');
    expect(r).toContain('끝나지 않은 조각');
    expect(finalGate(mk([S('옵션이 필요함.')]), cards, { register: 'eumseum' }).join('|')).not.toContain('말투 위반');
    expect(finalGate(d, cards).join('|')).not.toContain('말투 위반');
  });
});

// ── 전체 파이프라인: 실측형 초안(opinion 문단이 조각) ────────────────────
const SRC = [
  'llama.cpp v1.0.0 release notes',
  'Official release tags are created only when the internal ggml copy matches the released ggml copy.',
  'For MoE models, experts not in GPU memory can be offloaded to the CPU. This release does not guarantee speedups for all models.',
].join('\n\n');
const U1 = 'https://github.com/ggml-org/llama.cpp/releases/tag/v1.0.0';
const U2 = 'https://blog.example.dev/llama-v1';
const bundle = (): ResearchBundle => ({
  category: 'local',
  topic: { title: 'llama.cpp v1.0.0', url: U1, sourceId: 'g', publishedAt: null },
  sources: [
    { url: U1, title: 't', text: SRC, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'g' },
    { url: U2, title: 'b', text: 'llama.cpp v1.0.0 blog\n\nThe release does not guarantee speedups for all models.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'b' },
  ],
  facts: [
    { claim: 'a', quote: 'Official release tags are created only when the internal ggml copy matches the released ggml copy.', url: U1, sourceTitle: 't', publishedAt: null },
    { claim: 'b', quote: 'experts not in GPU memory can be offloaded to the CPU', url: U1, sourceTitle: 't', publishedAt: null },
    { claim: 'c', quote: 'The release does not guarantee speedups for all models.', url: U2, sourceTitle: 't', publishedAt: null },
  ],
});
const style = { ...DEFAULT_BLOG_STYLE, register: 'hapsyo' as const };
const pipelineDraft = (opinion: ReturnType<typeof S>[]): Draft => ({
  title: 'llama.cpp v1.0.0',
  sections: [
    { role: 'intro', heading: '들어가며', factIds: ['F1', 'F2', 'F3'], paragraphs: [[S('llama.cpp v1.0.0 릴리스 노트는 ggml 사본 일치 조건을 안내합니다.', ['F1'])]] },
    { role: 'tradeoff', heading: '한계', factIds: ['F2', 'F3'], paragraphs: [[S('이번 릴리스가 모든 모델의 속도 향상을 보장하지는 않습니다.', ['F3']), S('직접 검증한 수치는 아니라서 조심스럽습니다.')]] },
    { role: 'opinion', heading: '정리', factIds: ['F2'], paragraphs: [opinion] },
  ],
});
function pipelineLlm(fix: (m: any) => string) {
  return mockLlm((m) => {
    const s = sys(m);
    if (s.includes('검수에서 지적된 문장 하나를 고치는 중')) return fix(m);
    if (s.includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (s.includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', quote: 'experts not in GPU memory can be offloaded to the CPU', sourceId: 'S1' })) });
    }
    if (s.includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
    if (s.includes('중복 검수자')) return JSON.stringify({ groups: [] });
    return '{}';
  });
}
const body = (d: Draft) => d.sections.flatMap((x) => x.paragraphs.flat()).map((x) => x.text);

describe('파이프라인: 조각 문장은 평가 단계에서 재검증을 거쳐 교정·삭제된다', () => {
  it('opinion 문단이 조각 한 문장이어도 완결문으로 고쳐 쓰고 재검증을 통과하면 passed', async () => {
    const d = pipelineDraft([S(FRAG)]);
    const l = pipelineLlm(() => JSON.stringify({ action: 'rewrite', text: '최종 판단은 직접 확인해서 내리시기 바랍니다.' }));
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style, callsLeft: () => 5000 });
    expect(r.reasons).toEqual([]);
    expect(r.status).toBe('passed');
    expect(body(r.draft)).toContain('최종 판단은 직접 확인해서 내리시기 바랍니다.');
    expect(body(r.draft).some(isFragmentSentence)).toBe(false);
    expect(r.draft.sections.some((x) => x.role === 'opinion')).toBe(true);
    expect(r.review.fixes.some((f) => f.before === FRAG)).toBe(true); // 재평가(리뷰어)를 거친 평가 단계 수정으로 기록
  });

  it('고쳐 쓰기가 또 조각이면 거절되고 그 문장만 가지치기 삭제(다른 의견 문장이 있으면 글은 passed)', async () => {
    const d = pipelineDraft([S('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.'), S(FRAG)]);
    const l = pipelineLlm(() => JSON.stringify({ action: 'rewrite', text: '최종 판단은 독자 몫.' }));
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style, callsLeft: () => 5000 });
    expect(r.status).toBe('passed');
    expect(body(r.draft)).not.toContain(FRAG);
    expect(body(r.draft)).not.toContain('최종 판단은 독자 몫.');
    expect(body(r.draft)).toContain('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.');
  });

  it('정상 합니다체 글은 조각 검사로 달라지지 않는다(폐기·수정 없음)', async () => {
    const d = pipelineDraft([S('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.')]);
    const l = pipelineLlm(() => { throw new Error('수정 호출 금지'); });
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style, callsLeft: () => 5000 });
    expect(r.status).toBe('passed');
    expect(r.review.fixes.filter((f) => f.reasons.some((x) => x.includes('문체 프로필')))).toEqual([]);
    expect(r.review.registerFix?.removedFragments).toBeUndefined();
  });

  it('음슴체(~듯)도 평가 단계에서 합니다체로 고쳐 쓰인다', async () => {
    const d = pipelineDraft([S('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.'), S('이번 변경은 효과가 있을 듯.')]);
    const l = pipelineLlm(() => JSON.stringify({ action: 'rewrite', text: '이번 변경은 효과가 있을 듯합니다.' }));
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style, callsLeft: () => 5000 });
    expect(r.status).toBe('passed');
    expect(body(r.draft)).toContain('이번 변경은 효과가 있을 듯합니다.');
    expect(body(r.draft).some((t) => classifyEnding(t) === 'eumseum')).toBe(false);
  });
});

describe('문체 프로필이 없는 페르소나(style: null)도 발행 직전 조각·음슴체 차단(회차 3 #6)', () => {
  it('조각은 안전망이 삭제하고, 해요체 문장은 건드리지 않는다', async () => {
    const d = pipelineDraft([S('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.'), S('옵션은 꽤 많아요.'), S(FRAG)]);
    const l = pipelineLlm(() => { throw new Error('수정 호출 금지'); });
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style: null, callsLeft: () => 5000 });
    expect(r.status).toBe('passed');
    expect(body(r.draft)).not.toContain(FRAG);
    expect(body(r.draft)).toContain('옵션은 꽤 많아요.');
    expect(r.review.registerFix?.removedFragments).toEqual([FRAG]);
    expect(r.review.fixes.some((f) => f.before === FRAG && f.after === null)).toBe(true);
  });
  it('조각 바로 뒤가 지시어 문장이면 지우지 않고 폐기 사유로 기록한다', async () => {
    const d = pipelineDraft([S('직접 검증하지 않은 수치보다는 문서화된 사양과 보안 옵션을 우선시해야 합니다.'), S(FRAG), S('이 부분이 가장 중요합니다.')]);
    const l = pipelineLlm(() => { throw new Error('수정 호출 금지'); });
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style: null, callsLeft: () => 5000 });
    expect(r.status).not.toBe('passed');
    expect(r.reasons.join('|')).toContain('지시 대상');
  });
});

describe('같은 사실 병합문이 조각이면 병합을 거절한다(원 문장 유지)', () => {
  const S1 = '릴리스 태그는 내부 ggml 사본이 릴리스된 사본과 같을 때만 만들어집니다.';
  const S2 = '공식 태그가 붙는 시점은 ggml 사본이 일치하는지로만 정해집니다.';
  it('병합 결과가 연결어미로 끊겼으면 두 문장 모두 남는다', async () => {
    const d: Draft = { title: 'llama.cpp v1.0.0', sections: [
      { role: 'intro', heading: '들어가며', factIds: ['F1', 'F2', 'F3'], paragraphs: [[S('llama.cpp v1.0.0 릴리스 노트는 ggml 사본 일치 조건을 안내합니다.', ['F1'])]] },
      { role: 'tradeoff', heading: '태그 조건과 한계', factIds: ['F1', 'F2', 'F3'], paragraphs: [[S(S1, ['F1']), S(S2, ['F3'])], [S('MoE 모델의 expert는 GPU 메모리에 없을 때 CPU로 넘길 수 있습니다.', ['F2'])]] },
      { role: 'opinion', heading: '정리', factIds: ['F3'], paragraphs: [[S('모든 모델의 속도 향상을 보장하지 않는다는 점이 아쉽습니다.', ['F3'])]] },
    ] };
    const l = mockLlm((m) => {
      const s = sys(m); const u = usr(m);
      if (s.includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (s.includes('팩트체크 리뷰어')) {
        const lines = [...u.matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        const i1 = lines.findIndex((x) => x[4].trim() === S1); const i2 = lines.findIndex((x) => x[4].trim() === S2);
        return JSON.stringify({ reviews: lines.map((x, k) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', factual: x[3] !== '없음', noNewClaim: true, cardIds: [], note: 'n', ...(k === i2 && i1 >= 0 ? { sameAs: Number(lines[i1][1]) } : {}) })) });
      }
      if (s.includes('중복 검수자')) return JSON.stringify({ groups: [] });
      if (s.includes('하나로 병합하는 중')) return JSON.stringify({ action: 'rewrite', text: '릴리스 태그는 내부 ggml 사본이 같을 때만 붙고 시점도 일치하는지로만 정해져서 [F1]' });
      if (s.includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      return '{}';
    });
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style, callsLeft: () => 5000 });
    expect(l.calls.some((c) => sys(c.messages).includes('하나로 병합하는 중'))).toBe(true); // 병합을 시도했고
    expect(body(r.draft)).toEqual(expect.arrayContaining([S1, S2])); // 조각 병합문은 적용되지 않았다
    expect(body(r.draft).some(isFragmentSentence)).toBe(false);
  });
});

describe('buildCardRefs import 사용 확인', () => {
  it('카드 맵 생성', () => expect(buildCardRefs(bundle()).size).toBeGreaterThan(0));
});
