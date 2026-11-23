/** ai-social-final-editor: 글 전체 편집자 검토·소제목 에코 넓은 판정·동의어 정규화·제목 틀 반복 (LLM 모킹) */
import { describe, it, expect } from 'vitest';
import {
  findRepeatedTitleFrame, isLooseHeadingEcho, normalizeSynonyms, restatementScore, stripHeadingEchoes, titleFrameTokens, titleOfRecent,
} from './quality.js';
import { fixRepeatedTitleFrame } from './title-frame.js';
import {
  addedQualifiers, choiceFlipReasons, reviewTitle, mergeLosses, sectionEditNewLinks, editorWordsLost, finalEditorPass, FINAL_EDIT_CALL_RESERVE, isMetaSentence, parseEditorResponse, sectionRestatementCandidates, contentWordsLost, type ReviewReport,
} from './verify.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const README = [
  'Reason Network',
  "Teammates' computers connect directly with iroh; if that fails, traffic goes through a relay that only sees encrypted bytes.",
  'How it works',
  '1. Sign in, and you have a network.\n2. Your other computers join by signing in with the same account. Run the same line there; it lands on your network.',
  'Messages carry at most 10 text files. Each file is capped at 256KB.',
  'Usage measurement',
  'Reports are associated with the reporting Reason account and engine, so they are usage metadata, not anonymous data. Set DO_NOT_TRACK=1 to keep data local.',
].join('\n\n');
const URL1 = 'https://github.com/reason-machines/reason-network';
const bundle = (): ResearchBundle => ({
  category: 'agents',
  topic: { title: 'Reason Network', url: URL1, sourceId: 'github:reason-machines/reason-network', publishedAt: null },
  sources: [{ url: URL1, title: 'Reason Network README', text: README, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:reason-machines/reason-network' }],
  facts: [{ claim: 'P2P 직접 연결', quote: "Teammates' computers connect directly with iroh", url: URL1, sourceTitle: 'Reason Network README', publishedAt: null }],
});

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });
const sec = (role: string, paragraphs: DraftSentence[][], heading?: string) => ({ role, ...(heading ? { heading } : {}), factIds: ['F1'], paragraphs });
const newReview = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 0, dedupTrace: { evals: 0, sections: [], merges: [] } });
const texts = (d: Draft, s: number) => d.sections[s].paragraphs.flat().map((x) => x.text);

// tRuImKk5E4c 실측 글의 문장
const META = '에이전트 간 통신의 책임 범위를 구분하여 정리합니다.';
const INTRO = 'Reason Machines가 코딩 에이전트용 오픈소스 메시징 레이어를 공개했다는 소식에서 출발했습니다.';
const JOIN = '같은 계정으로 로그인하거나 같은 설치 명령어를 실행하면 해당 네트워크에 합류합니다.';
const JOIN2 = '같은 계정으로 로그인하고 같은 설치 명령어를 실행하면 해당 네트워크에 합류합니다.';
const LIMIT_X = '원격 수락은 에이전트 핸드오프를 수립하지 않으며, 메시지 전달과 에이전트의 작업 완전 인수는 별개입니다.';
const REP_A = '리포트는 보고하는 Reason 계정과 엔진에 연결되어 사용 메타데이터로 취급되며, 로컬 저장을 원한다면 DO_NOT_TRACK 환경 변수를 설정해야 합니다.';
const REP_A2 = '리포트는 보고하는 Reason 계정과 엔진에 연결되어 익명 데이터가 아닌 사용량 메타데이터로 취급되며, 로컬 저장을 원한다면 DO_NOT_TRACK 환경 변수를 설정해야 합니다.';
const REP_B = '보고서는 보고한 Reason 계정과 엔진에 연결되므로 익명 데이터가 아닌 사용량 메타데이터입니다.';
const LIMIT_ECHO = '단점과 한계는 명확한 제약 사항들에서 드러납니다.';

const fixture = (): Draft => ({
  title: 'Reason Network',
  sections: [
    sec('intro', [[S(INTRO, ['S1']), S(META)]], '들어가며'),
    sec('how', [[S(JOIN, ['S1']), S('메시지는 최대 10개의 텍스트 파일을 첨부할 수 있습니다.', ['S1'])]], '설치와 기본 사용 흐름'),
    sec('tradeoff', [[S(LIMIT_X), S(REP_A, ['S1']), S(REP_B, ['S1']), S('최종 판단은 직접 확인해서 내려야 합니다.')]], '단점과 한계'),
  ],
});
const num = (d: Draft, text: string): number => d.sections.flatMap((s) => s.paragraphs.flat()).findIndex((x) => x.text === text) + 1;

type Rv = { quote?: string; sourceId?: string; verdict?: string; noNewClaim?: boolean };
function llm(editor: (m: any) => string, table: Record<string, Rv> = {}) {
  return mockLlm((m) => {
    if (sys(m).includes('마지막으로 읽는 편집자')) return editor(m);
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', quote: 'Run the same line there', sourceId: 'S1', ...(table[l[4].trim()] ?? {}) })) });
    }
    return undefined;
  });
}
const run = (d: Draft, l: ReturnType<typeof llm>, extra: { callsLeft?: () => number } = {}) => {
  const review = newReview();
  const b = bundle();
  return finalEditorPass(d, buildCardRefs(b), persona, { llm: l, ...extra }, undefined, { sources: b.sources }, review).then((draft) => ({ draft, review }));
};
const status = (r: ReviewReport) => r.editorPass!.issues.map((i) => `${i.kind}:${i.status}`);

describe('parseEditorResponse / isMetaSentence', () => {
  it('issues 객체·배열을 읽고 형식이 틀린 항목은 건너뛰며, 못 읽으면 null', () => {
    const ok = parseEditorResponse('{"issues":[{"kind":"meta","sentence":2,"action":"delete"},{"kind":"zzz","sentence":1,"action":"delete"},{"kind":"repeat","sentence":0,"action":"delete"},{"kind":"repeat","sentence":5,"action":"delete","overlaps":[3,"x"]}]}');
    expect(ok!.map((i) => [i.kind, i.sentence, i.overlaps])).toEqual([['meta', 2, []], ['repeat', 5, [3]]]);
    expect(parseEditorResponse('[{"kind":"grammar","sentence":3,"action":"replace","text":"a"}]')).toHaveLength(1);
    expect(parseEditorResponse('{"issues":[]}')).toEqual([]);
    expect(parseEditorResponse('garbage')).toBeNull();
    expect(parseEditorResponse('{"x":1}')).toBeNull();
  });
  it('글 자체를 말하는 문장만 meta, 수치·명령이 있거나 내용 문장은 아니다', () => {
    expect(isMetaSentence(META)).toBe(true);
    expect(isMetaSentence('이 글에서는 릴레이 구조를 살펴보겠습니다.')).toBe(true);
    expect(isMetaSentence('릴레이는 암호화된 데이터만 봅니다.')).toBe(false);
    expect(isMetaSentence('파일은 256KB까지 정리합니다.')).toBe(false);
    // 내용을 담은 문장(절·부정·조건)은 meta가 아니다
    expect(isMetaSentence('자체 릴레이를 쓰면 외부와 통신하지 않는다는 점을 살펴보겠습니다.')).toBe(false);
    expect(isMetaSentence('릴레이가 끊기면 진행 중인 메시지가 사라진다고 정리합니다.')).toBe(false);
  });

  it('조건 변형: 결합↔선택 전환은 원문 인용이 뒷받침할 때만', () => {
    expect(choiceFlipReasons([JOIN2], [JOIN]).length).toBe(1);
    expect(choiceFlipReasons([JOIN], [JOIN2]).length).toBe(1);
    expect(choiceFlipReasons([JOIN2], [JOIN], 'sign in with the same account or run the same line')).toEqual([]);
    expect(choiceFlipReasons([JOIN2], [JOIN], 'sign in with the same account and run the same line')).toHaveLength(1);
    expect(choiceFlipReasons([JOIN], [JOIN2], 'Your other computers join by signing in with the same account. Run the same line there')).toEqual([]);
    expect(choiceFlipReasons([JOIN], [JOIN2], 'sign in or run the same line')).toHaveLength(1);
    expect(choiceFlipReasons([JOIN2], [JOIN2 + ' 추가'])).toEqual([]);
    expect(sectionEditNewLinks([JOIN2], [JOIN]).join()).toMatch(/조건 변형/);
  });

  it('편집자: 내용 있는 meta 지적은 일반 delete 검사로 거절, 정상 하고→하거나 replace 거절', async () => {
    const CONTENT = '자체 릴레이를 쓰면 외부와 통신하지 않는다는 점을 살펴보겠습니다.';
    const d = fixture();
    d.sections[2].paragraphs[0].push(S(CONTENT));
    const nC = num(d, CONTENT), nJ = num(d, JOIN);
    const d2 = fixture();
    d2.sections[1].paragraphs[0][0] = S(JOIN2, ['S1']);
    const r = await run(d, llm(() => JSON.stringify({ issues: [{ kind: 'meta', sentence: nC, action: 'delete' }] })));
    expect(r.review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
    expect(texts(r.draft, 2)).toContain(CONTENT);
    const r2 = await run(d2, llm(() => JSON.stringify({ issues: [{ kind: 'condition', sentence: nJ, action: 'replace', text: `${JOIN} [S1]`, quote: 'Your other computers join by signing in with the same account. Run the same line there' }] })));
    expect(r2.review.editorPass!.issues[0].status).toBe('rejected');
    expect(r2.review.editorPass!.issues[0].reason).toMatch(/조건 변형/);
  });

  it('heading-echo 삭제 예외는 절의 비코드 문장 2개 이상일 때만', async () => {
    const code: DraftSentence = { text: 'curl -fsSL https://reasonmachines.com/install.sh | bash', cardIds: [], code: true };
    const d: Draft = { title: 't', sections: [sec('intro', [[S(INTRO, ['S1'])]]), sec('how', [[S('설치와 기본 사용 흐름입니다.')], [code]], '설치와 기본 사용 흐름')] };
    const r = await run(d, llm(() => JSON.stringify({ issues: [{ kind: 'heading-echo', sentence: 2, action: 'delete' }] })));
    expect(r.review.editorPass!.issues[0].status).toBe('rejected');
  });
});

describe('finalEditorPass', () => {
  it('meta 삭제 · condition 원문 근거 replace · repeat(리포트/보고서) replace+delete를 적용한다', async () => {
    const d = fixture();
    const nMeta = num(d, META), nJoin = num(d, JOIN), nA = num(d, REP_A), nB = num(d, REP_B);
    const l = llm(() => JSON.stringify({ issues: [
      { kind: 'meta', sentence: nMeta, action: 'delete', reason: '글을 설명하는 문장' },
      { kind: 'condition', sentence: nJoin, action: 'replace', text: `${JOIN2} [S1]`, quote: 'Your other computers join by signing in with the same account. Run the same line there' },
      { kind: 'repeat', sentence: nA, action: 'replace', text: `${REP_A2} [S1]`, overlaps: [nB] },
      { kind: 'repeat', sentence: nB, action: 'delete', overlaps: [nA] },
    ] }));
    const { draft, review } = await run(d, l);
    expect(texts(draft, 0)).toEqual([INTRO]);
    expect(texts(draft, 1)[0]).toBe(JOIN2);
    expect(draft.sections[1].paragraphs[0][0].srcIds).toEqual(['S1']);
    expect(texts(draft, 2)).toEqual([LIMIT_X, REP_A2, '최종 판단은 직접 확인해서 내려야 합니다.']);
    expect(status(review).sort()).toEqual(['condition:applied', 'meta:applied', 'repeat:applied', 'repeat:applied']);
    expect(review.editorPass!.issues.every((i) => i.status === 'applied')).toBe(true);
    expect(review.editorPass!.calls).toBe(1);
    expect(review.editorPass!.issues.find((i) => i.kind === 'condition')!.evidence).toContain('same account');
    // 편집자 프롬프트: 출처 원문은 데이터 블록, 지시문은 system에만
    const call = l.calls.find((c) => sys(c.messages).includes('마지막으로 읽는 편집자'))!;
    expect(usr(call.messages)).toContain('<원문 S1');
    expect(usr(call.messages)).not.toContain('delete');
    expect(sys(call.messages)).not.toContain('<원문 S1');
    // 근거 표식은 하나도 잃지 않는다
    const marks = (x: Draft) => new Set(x.sections.flatMap((s) => s.paragraphs.flat().flatMap((y) => y.srcIds ?? [])));
    expect([...marks(d)].every((m) => marks(draft).has(m))).toBe(true);
  });

  it('근거 없는 condition 지적 · 표식 잃는 delete · 새 사실 replace는 그 지적만 거절한다', async () => {
    const d = fixture();
    const nMeta = num(d, META), nJoin = num(d, JOIN), nA = num(d, REP_A), nX = num(d, LIMIT_X);
    const NEWFACT = '같은 계정으로 로그인하고 같은 설치 명령어를 실행하면 5분 안에 해당 네트워크에 합류합니다.';
    const l = llm(
      () => JSON.stringify({ issues: [
        { kind: 'condition', sentence: nJoin, action: 'replace', text: `${JOIN2} [S1]`, quote: 'invites are single-use only tokens' }, // 원문에 없는 인용
        { kind: 'repeat', sentence: nA, action: 'delete', overlaps: [nX] }, // 표식(S1) 잃음
        { kind: 'grammar', sentence: num(d, '최종 판단은 직접 확인해서 내려야 합니다.'), action: 'replace', text: '최종 판단은 직접 확인해서 내려야 한다고 10분 안에 정해야 합니다.' }, // 수치 추가 → 리뷰어가 거절
        { kind: 'meta', sentence: nMeta, action: 'delete' }, // 정상
        { kind: 'misplaced', sentence: nX, action: 'move', toSection: 99 },
      ] }),
      { '최종 판단은 직접 확인해서 내려야 한다고 10분 안에 정해야 합니다.': { verdict: 'unsupported', noNewClaim: false } }
    );
    void NEWFACT;
    const { draft, review } = await run(d, l);
    const st = review.editorPass!.issues;
    const by = (k: string) => st.find((i) => i.kind === k)!;
    expect(st.map((i) => `${i.kind}:${i.status}`).sort()).toEqual(['condition:rejected', 'grammar:rejected', 'meta:applied', 'misplaced:rejected', 'repeat:rejected']);
    expect(by('condition').reason).toMatch(/원문 인용/);
    expect(by('repeat').reason).toMatch(/표식/);
    expect(by('grammar').reason).toMatch(/재검증/);
    expect(by('misplaced').reason).toMatch(/절 번호/);
    expect(texts(draft, 0)).toEqual([INTRO]); // 정상 지적은 그대로 적용
    expect(texts(draft, 1)[0]).toBe(JOIN); // 거절된 replace는 원문 유지
    expect(texts(draft, 2)).toContain(REP_A);
  });

  it('delete: 내용어를 잃으면 거절, 활용형·동의어 차이는 잃은 것이 아니다', async () => {
    const d = fixture();
    const nA = num(d, REP_A), nB = num(d, REP_B), nX = num(d, LIMIT_X);
    const l = llm(() => JSON.stringify({ issues: [
      { kind: 'repeat', sentence: nB, action: 'delete', overlaps: [nX] }, // B 표식 S1이 X에 없음 → 거절
      { kind: 'repeat', sentence: nB, action: 'delete', overlaps: [nA] }, // 같은 문장 중복 지적 → 거절
    ] }));
    const r1 = await run(d, l);
    expect(r1.review.editorPass!.issues.map((i) => i.status)).toEqual(['rejected', 'rejected']);
    expect(texts(r1.draft, 2)).toContain(REP_B);
    // B를 A에서 삭제하려면 익명·사용량이 A에 있어야 한다(원래 A는 '익명'이 없다) → 내용어 손실로 거절
    const r2 = await run(d, llm(() => JSON.stringify({ issues: [{ kind: 'repeat', sentence: nB, action: 'delete', overlaps: [nA] }] })));
    expect(r2.review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
    expect(r2.review.editorPass!.issues[0].reason).toMatch(/내용어|정보 손실/);
    expect(editorWordsLost('보고서는 보고한 계정에 연결되므로 사용량입니다.', '리포트는 보고하는 계정에 연결되어 사용량 메타데이터입니다.')).toEqual([]);
    expect(contentWordsLost('리포트는 계정에 연결됩니다.', '보고서는 계정에 연결됩니다.')).toEqual([]);
  });

  it('move는 문장을 바꾸지 않고 위치만 옮기며, 절이 비거나 명령 줄은 거절', async () => {
    const d = fixture();
    const nLast = num(d, '최종 판단은 직접 확인해서 내려야 합니다.');
    const nInstall = num(d, '메시지는 최대 10개의 텍스트 파일을 첨부할 수 있습니다.');
    const solo: Draft = { title: 't', sections: [sec('intro', [[S('하나뿐인 문장입니다.')]]), sec('how', [[S('a 문장입니다.'), S('b 문장입니다.')]])] };
    const code: DraftSentence = { text: 'curl -fsSL https://reasonmachines.com/install.sh | bash', cardIds: [], code: true };
    const withCode: Draft = { title: 't', sections: [sec('intro', [[S(INTRO, ['S1'])]]), sec('how', [[code], [S(JOIN, ['S1']), S('다른 문장입니다.')]])] };
    const l1 = llm(() => JSON.stringify({ issues: [{ kind: 'misplaced', sentence: nInstall, action: 'move', toSection: 3, after: nLast }] }));
    const r1 = await run(d, l1);
    expect(texts(r1.draft, 1)).not.toContain('메시지는 최대 10개의 텍스트 파일을 첨부할 수 있습니다.');
    expect(texts(r1.draft, 2).at(-1)).toBe('메시지는 최대 10개의 텍스트 파일을 첨부할 수 있습니다.');
    expect(r1.draft.sections[2].paragraphs.flat().find((x) => x.text.startsWith('메시지는 최대'))!.srcIds).toEqual(['S1']);
    const r2 = await run(solo, llm(() => JSON.stringify({ issues: [{ kind: 'misplaced', sentence: 1, action: 'move', toSection: 2 }] })));
    expect(r2.review.editorPass!.issues[0].reason).toMatch(/역할 보호/);
    expect(texts(r2.draft, 0)).toEqual(['하나뿐인 문장입니다.']);
    const r3 = await run(withCode, llm(() => JSON.stringify({ issues: [{ kind: 'grammar', sentence: 2, action: 'replace', text: 'x' }] })));
    expect(r3.review.editorPass!.issues[0].reason).toMatch(/명령 줄/);
  });

  it('tradeoff 절의 마지막 voice 문장 삭제는 역할 보호로 거절', async () => {
    const d: Draft = { title: 't', sections: [sec('intro', [[S(INTRO, ['S1'])]]), sec('tradeoff', [[S(LIMIT_X, ['S1']), S('이 글은 한계를 정리합니다.')]], '단점과 한계')] };
    const { draft, review } = await run(d, llm(() => JSON.stringify({ issues: [{ kind: 'meta', sentence: 3, action: 'delete' }] })));
    expect(review.editorPass!.issues[0].reason).toMatch(/역할 보호/);
    expect(texts(draft, 1)).toHaveLength(2);
  });

  it('응답 파싱 실패·호출 오류면 원본 유지', async () => {
    const d = fixture();
    const r1 = await run(d, llm(() => 'garbage'));
    expect(r1.draft).toEqual(d);
    expect(r1.review.editorPass).toMatchObject({ ran: true, calls: 1, issues: [] });
    expect(r1.review.editorPass!.note).toMatch(/읽지 못함/);
    const r2 = await run(d, llm(() => { throw new Error('boom'); }));
    expect(r2.draft).toEqual(d);
    expect(r2.review.editorPass!.note).toMatch(/호출 실패/);
  });

  it('호출 예산이 모자라면 호출 없이 건너뛴다', async () => {
    const d = fixture();
    const l = llm(() => { throw new Error('호출 없음 기대'); });
    const { draft, review } = await run(d, l, { callsLeft: () => FINAL_EDIT_CALL_RESERVE - 1 });
    expect(draft).toEqual(d);
    expect(l.calls).toHaveLength(0);
    expect(review.editorPass).toMatchObject({ ran: false });
  });

  it('긴 글(70문장 초과)은 절 경계에서 2회로 나눠 검토하고 번호는 글 전체 기준', async () => {
    const many = (n: number, p: string) => Array.from({ length: n }, (_, i) => S(`${p} ${i + 1}번째 서로 다른 문장입니다 ${'가나다라마바사아자차'[i % 10]}.`));
    const d: Draft = { title: 't', sections: [sec('intro', [many(40, '앞')]), sec('how', [many(40, '뒤')])] };
    const seen: string[] = [];
    const l = llm((m) => { seen.push(usr(m)); return '{"issues":[]}'; });
    const { review } = await run(d, l);
    expect(review.editorPass!.calls).toBe(2);
    expect(seen[0]).toContain('[절 1');
    expect(seen[0]).not.toContain('[절 2');
    expect(seen[1]).toContain('[절 2');
    expect(seen[1]).toContain('41. ');
  });
});

describe('소제목 에코 넓은 판정 · 동의어', () => {
  const H = '단점과 한계';
  it('소제목 낱말 + 일반 낱말뿐이면 에코, 새 내용어(릴레이 의존)가 있으면 유지', () => {
    expect(isLooseHeadingEcho(LIMIT_ECHO, H)).toBe(true);
    expect(isLooseHeadingEcho('단점과 한계는 릴레이 의존에서 나옵니다.', H)).toBe(false);
    expect(isLooseHeadingEcho('단점과 한계는 256KB 제한에서 드러납니다.', H)).toBe(false);
    expect(isLooseHeadingEcho('원격 수락은 핸드오프를 수립하지 않습니다.', H)).toBe(false);
  });
  it('stripHeadingEchoes: 섹션 첫 문장이 넓은 에코면 지우고, 근거 표식이 있거나 유일한 문장이면 유지', () => {
    const a = [[{ text: LIMIT_ECHO, cardIds: [] }, { text: LIMIT_X, cardIds: [] }]];
    expect(stripHeadingEchoes(a as any, H)).toEqual([LIMIT_ECHO]);
    expect(a[0]).toHaveLength(1);
    const keep = [[{ text: LIMIT_ECHO, cardIds: [], srcIds: ['S1'] }, { text: LIMIT_X, cardIds: [] }]];
    expect(stripHeadingEchoes(keep as any, H)).toEqual([]);
    const lone = [[{ text: LIMIT_ECHO, cardIds: [] }]];
    expect(stripHeadingEchoes(lone as any, H)).toEqual([]);
    const relay = [[{ text: '단점과 한계는 릴레이 의존에서 나옵니다.', cardIds: [] }, { text: LIMIT_X, cardIds: [] }]];
    expect(stripHeadingEchoes(relay as any, H)).toEqual([]);
  });
  it('normalizeSynonyms는 리포트/보고서·사용량/이용량을 대표형으로 모은다', () => {
    expect(normalizeSynonyms('리포트는 이용량 메타 데이터')).toBe('보고서는 사용량 메타데이터');
  });
  it('재진술 점수·후보: 리포트↔보고서 쌍이 후보가 된다(동의어 정규화)', () => {
    const a = '리포트는 보고하는 계정과 엔진에 연결된 사용량 메타데이터로 취급됩니다.';
    const b = '보고서는 보고하는 계정과 엔진에 연결된 사용량 메타데이터로 취급됩니다.';
    expect(restatementScore(a, b).candidate).toBe(true);
    const d: Draft = { title: 't', sections: [sec('tradeoff', [[S(a), S(b)]])] };
    expect(sectionRestatementCandidates(d)).toHaveLength(1);
  });
});

describe('제목 틀 반복', () => {
  const recent = ['MCP를 읽다가 권한 모델이 눈에 걸린다 - 본문 발췌', 'Ollama 0.12, 무엇이 달라졌나'];
  it('틀 낱말(읽다가·걸린다)이 둘 이상 겹치면 같은 틀, 다른 틀이면 아님', () => {
    expect(titleFrameTokens('Reason Network를 읽다가 에이전트 간 통신의 경계가 눈에 걸린다')).toEqual(expect.arrayContaining(['읽다가', '걸린다']));
    expect(findRepeatedTitleFrame('Reason Network를 읽다가 에이전트 간 통신의 경계가 눈에 걸린다', recent)).toBe('MCP를 읽다가 권한 모델이 눈에 걸린다');
    expect(findRepeatedTitleFrame('에이전트끼리 메시지를 주고받는다면 릴레이는 누가 보나?', recent)).toBeNull();
    expect(findRepeatedTitleFrame('Reason Network 설치 가이드', [])).toBeNull();
    expect(titleOfRecent('A 제목 - 본문')).toBe('A 제목');
  });
  const ok = async () => [] as string[];
  it('같은 틀이면 제목만 다시 짓고(1회), 못 지으면 원래 제목 유지(soft)', async () => {
    const t = 'Reason Network를 읽다가 에이전트 간 통신의 경계가 눈에 걸린다';
    const l = mockLlm((m) => (sys(m).includes('제목을 다시 짓습니다') ? JSON.stringify({ title: 'Reason Network, 에이전트끼리 어떻게 말을 거나' }) : undefined));
    const r = await fixRepeatedTitleFrame(t, '본문', recent, persona, { llm: l }, ok);
    expect(r.title).toBe('Reason Network, 에이전트끼리 어떻게 말을 거나');
    expect(r.record).toMatchObject({ before: t, after: r.title });
    expect(l.calls).toHaveLength(1);
    expect(usr(l.calls[0].messages)).toContain('<최근제목>');
    // 새 제목도 같은 틀 / 응답 불량 / 호출 오류 → 원래 제목 유지
    for (const resp of [JSON.stringify({ title: 'MCP를 읽다가 보안이 눈에 걸린다' }), 'garbage', JSON.stringify({ title: '[머리표] 제목' })]) {
      const rr = await fixRepeatedTitleFrame(t, '본문', recent, persona, { llm: mockLlm(() => resp) }, ok);
      expect(rr.title).toBe(t);
      expect(rr.record!.after).toBeUndefined();
      expect(rr.record!.note).toBeTruthy();
    }
    const boom = await fixRepeatedTitleFrame(t, '본문', recent, persona, { llm: mockLlm(() => { throw new Error('x'); }) }, ok);
    expect(boom.title).toBe(t);
    // 리뷰어 판정(과장 등)에 걸리면 원래 제목 유지 · 판정 경로가 없으면 재생성하지 않음
    const lg = mockLlm(() => JSON.stringify({ title: 'Reason Network, 업계 최고의 메시징 레이어' }));
    const bad = await fixRepeatedTitleFrame(t, '본문', recent, persona, { llm: lg }, async () => ['근거 없는 과장']);
    expect(bad.title).toBe(t);
    expect(bad.record!.note).toMatch(/리뷰어 판정/);
    expect((await fixRepeatedTitleFrame(t, '본문', recent, persona, { llm: lg })).title).toBe(t);
    // 틀이 다르면 호출 없음
    const none = mockLlm(() => { throw new Error('호출 없음 기대'); });
    expect((await fixRepeatedTitleFrame('설치 가이드', '본문', recent, persona, { llm: none })).record).toBeUndefined();
  });
});

describe('회차 3 보강', () => {
  it('choiceFlipReasons: 선택어를 가진 원 문장 여러 개를 그대로·순서만 바꿔 돌려주면 전환 0', () => {
    const a = 'A 또는 B를 지원합니다.', b = 'C 또는 D를 지원합니다.';
    expect(choiceFlipReasons([a, b], [a, b])).toEqual([]);
    expect(choiceFlipReasons([a, b], [b, a])).toEqual([]);
    expect(sectionEditNewLinks([a, b], [a, b])).toEqual([]);
    // 실측 구간: 설치 및 주요 명령어 / 설치와 설정 형태(문장마다 또는·거나)
    const s1 = '로그인은 Google, GitHub, Apple 또는 이메일로 할 수 있습니다.';
    const s2 = '지원 클라이언트는 Claude Code, Codex 또는 Cursor입니다. [S1]';
    const s3 = '설정은 파일을 고치거나 명령으로 바꿀 수 있습니다.';
    expect(choiceFlipReasons([s1, s2, s3], [s1, s2, s3])).toEqual([]);
    // 한 문장만 지운 편집도 오탐 없음
    expect(choiceFlipReasons([s1, s2, s3], [s1, s3])).toEqual([]);
    // 바뀐 문장만 비교: 새로 생긴 선택은 여전히 거절, 기존 하고→하거나 거절 유지
    expect(choiceFlipReasons([a, JOIN2], [a, JOIN])).toHaveLength(1);
    expect(choiceFlipReasons([JOIN2], [JOIN])).toHaveLength(1);
  });
  it('editSections식 병합: 선택어 문장 둘을 합쳐 선택어 하나로 줄이는 것은 전환이 아니다', () => {
    expect(choiceFlipReasons(['A 또는 B를 지원합니다.', 'C 또는 D를 지원합니다.'], ['A, B 또는 C를 지원합니다.'])).toEqual([]);
  });
  it('제목 틀 재생성은 호출 예산이 모자라면 호출 없이 건너뛴다(note)', async () => {
    const t = 'Reason Network를 읽다가 에이전트 간 통신의 경계가 눈에 걸린다';
    const l = mockLlm(() => { throw new Error('호출 없음 기대'); });
    const recent = ['MCP를 읽다가 권한 모델이 눈에 걸린다'];
    const r = await fixRepeatedTitleFrame(t, '본문', recent, persona, { llm: l, callsLeft: () => 0 }, async () => []);
    expect(r.title).toBe(t);
    expect(r.record!.note).toMatch(/예산 부족/);
    expect(l.calls).toHaveLength(0);
  });
  it('isMetaSentence: 수량·영문 고유명이 있으면 내용 문장', () => {
    expect(isMetaSentence('핵심 기능 네 가지를 소개합니다.')).toBe(false);
    expect(isMetaSentence('Reason Network의 주요 기능을 소개합니다.')).toBe(false);
    expect(isMetaSentence('이 글에서는 릴레이 구조를 살펴보겠습니다.')).toBe(true);
  });
  it('condition replace: quote가 대상 문장과 무관한 원문 구간이면 방향 근거로 인정하지 않는다', async () => {
    const d = fixture();
    d.sections[1].paragraphs[0][0] = S(JOIN2); // 표식 없는 voice 문장
    const n = num(d, JOIN2);
    const bad = await run(d, llm(() => JSON.stringify({ issues: [{ kind: 'condition', sentence: n, action: 'replace', text: JOIN, quote: 'Set DO_NOT_TRACK=1 to keep data local.' }] })));
    expect(bad.review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
    expect(bad.review.editorPass!.issues[0].reason).toMatch(/근거 출처|관련 구간/);
  });
});

describe('회차 4 보강', () => {
  const sourceWith = (extra: string) => ({ ...bundle(), sources: [{ ...bundle().sources[0], text: `${README}\n\n${extra}` }] });
  const runWith = (b: ResearchBundle, d: Draft, l: ReturnType<typeof llm>) => {
    const review = newReview();
    return finalEditorPass(d, buildCardRefs(b), persona, { llm: l }, undefined, { sources: b.sources }, review).then((draft) => ({ draft, review }));
  };
  const flipDraft = (): Draft => ({ title: 't', sections: [sec('intro', [[S(INTRO, ['S1'])]]), sec('how', [[S(JOIN2, ['S1']), S('메시지는 최대 10개의 텍스트 파일을 첨부할 수 있습니다.', ['S1'])]])] });

  it('표식 있는 문장도 같은 원문의 무관한 or 구절 quote는 거절한다', async () => {
    const b = sourceWith('License: MIT OR Apache-2.0\n\nLogin works with Google, GitHub, Apple or email.');
    for (const quote of ['License: MIT OR Apache-2.0']) {
      const { review, draft } = await runWith(b, flipDraft(), llm(() => JSON.stringify({ issues: [{ kind: 'condition', sentence: 2, action: 'replace', text: `${JOIN} [S1]`, quote }] })));
      expect(review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
      expect(review.editorPass!.issues[0].reason).toMatch(/근거 출처|관련 구간/);
      expect(texts(draft, 1)[0]).toBe(JOIN2);
    }
  });
  it('실측 근거(로그인하고 … 실행하면)는 [S1] 표식 문장으로도 통과한다', async () => {
    const d = flipDraft();
    d.sections[1].paragraphs[0][0] = S(JOIN, ['S1']);
    const { review, draft } = await runWith(bundle(), d, llm(() => JSON.stringify({ issues: [{ kind: 'condition', sentence: 2, action: 'replace', text: `${JOIN2} [S1]`, quote: 'Your other computers join by signing in with the same account. Run the same line there' }] })));
    expect(review.editorPass!.issues[0]).toMatchObject({ status: 'applied' });
    expect(texts(draft, 1)[0]).toBe(JOIN2);
  });
  it('move: 이동 후 원래 절에 비코드 문장이 남지 않으면 거절(명령 줄만 남는 절)', async () => {
    const code: DraftSentence = { text: 'curl -fsSL https://reasonmachines.com/install.sh | bash', cardIds: [], code: true };
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a 문장입니다.'), S('b 문장입니다.')]]), sec('how', [[code], [S('산문 하나입니다.'), S('산문 둘입니다.')]]), sec('concept', [[S('c 문장입니다.')]])] };
    const l = llm(() => JSON.stringify({ issues: [
      { kind: 'misplaced', sentence: 4, action: 'move', toSection: 3 },
      { kind: 'misplaced', sentence: 5, action: 'move', toSection: 3 },
    ] }));
    const r = await run(d, l);
    expect(r.review.editorPass!.issues.map((i) => i.status)).toEqual(['applied', 'rejected']);
    expect(r.review.editorPass!.issues[1].reason).toMatch(/비코드/);
    expect(texts(r.draft, 1)).toEqual(['curl -fsSL https://reasonmachines.com/install.sh | bash', '산문 둘입니다.']);
  });
  it('FINAL_EDIT_MAX_ISSUES(14)는 구간마다가 아니라 글 전체 합계', async () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => S(`문장 ${i + 1} 입니다 ${'가나다라마'.repeat(1)}.`));
    const d: Draft = { title: 't', sections: [sec('intro', [mk(40)]), sec('how', [mk(40)])] };
    const issue = (n: number) => ({ kind: 'meta', sentence: n, action: 'delete' });
    const l = llm((m) => JSON.stringify({ issues: Array.from({ length: 14 }, (_, i) => issue(usr(m).includes('[절 2') ? 41 + i : 1 + i)) }));
    const r = await run(d, l);
    expect(r.review.editorPass!.calls).toBe(2);
    expect(r.review.editorPass!.issues).toHaveLength(14);
  });
  it('한정어 추가 검출: 256KB까지 → 256KB만, 항상·반드시·only 추가', async () => {
    expect(addedQualifiers(['각 파일은 256KB까지입니다.'], '각 파일은 256KB만 됩니다.').join()).toMatch(/한정어 추가/);
    expect(addedQualifiers(['설정을 바꿉니다.'], '설정을 항상 바꿉니다.').join()).toMatch(/단정어 추가/);
    expect(addedQualifiers(['Files are capped.'], 'Only files are capped.')).toHaveLength(1);
    expect(addedQualifiers(['팀원만 쓸 수 있다.'], '접속은 팀원만 가능하다.')).toEqual([]);
    expect(addedQualifiers(['모든 파일은 256KB까지입니다.'], '모든 파일은 256KB까지입니다.')).toEqual([]);
    expect(sectionEditNewLinks(['각 파일은 256KB까지입니다.'], ['각 파일은 256KB만 됩니다.']).join()).toMatch(/한정어 추가/);
    const d: Draft = { title: 't', sections: [sec('intro', [[S('각 파일은 256KB까지입니다.', ['S1']), S('다른 문장입니다.')]])] };
    const r = await run(d, llm(() => JSON.stringify({ issues: [{ kind: 'grammar', sentence: 1, action: 'replace', text: '각 파일은 256KB만 됩니다. [S1]' }] })));
    expect(r.review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
    expect(r.review.editorPass!.issues[0].reason).toMatch(/한정어 추가/);
    expect(mergeLosses(['각 파일은 256KB까지입니다.'], '각 파일은 256KB까지입니다.', { collapse: false })).toEqual([]);
  });

  it('meta 기계 예외 delete도 삭제 후 비코드 문장이 없으면 거절', async () => {
    const code: DraftSentence = { text: 'curl -fsSL https://x/install.sh | bash', cardIds: [], code: true };
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a 문장입니다.'), S('b 문장입니다.')]]), sec('how', [[code, S('이 글에서는 설치 절차를 정리합니다.')]])] };
    const r = await run(d, llm(() => JSON.stringify({ issues: [{ kind: 'meta', sentence: 4, action: 'delete' }] })));
    expect(r.review.editorPass!.issues[0]).toMatchObject({ status: 'rejected' });
    expect(r.review.editorPass!.issues[0].reason).toMatch(/비코드/);
    expect(texts(r.draft, 1)).toHaveLength(2);
  });
  it('isMetaSentence: 명사 주어(이/가) 내용 문장은 false, 글 자체 설명은 true', () => {
    for (const t of ['시스템이 데이터를 분석합니다.', '팀이 구조를 정리합니다.', '릴레이가 암호화된 바이트를 정리합니다.']) expect(isMetaSentence(t)).toBe(false);
    expect(isMetaSentence(META)).toBe(true);
  });
  it('SYNONYM: 컴퓨터와 기기를 한 낱말로 합치지 않는다', () => {
    expect(normalizeSynonyms('컴퓨터와 기기가 다르다')).toBe('컴퓨터와 기기가 다르다');
  });
  it('reviewTitle 직접: 새 수치 제목·문장형 제목 거절, 정상 제목 통과', async () => {
    const b = bundle();
    const d = fixture();
    const l = llm(() => '{}');
    const rt = (t: string) => reviewTitle(b, d, t, { llm: l });
    expect((await rt('Reason 9.9가 바꾼 메시징')).join()).toMatch(/9\.9/);
    expect((await rt('Reason Network를 살펴보았습니다')).join()).toMatch(/문장형/);
    expect(await rt('Reason Network는 어떻게 동작하나')).toEqual([]);
  });
});
