/** ai-social-section-edit: 절 단위 편집 패스·한자·가나 섞임·README 핵심 항목 보강 (LLM 모킹) */
import { describe, it, expect } from 'vitest';
import { cjkMixReasons, isSoftReason } from './quality.js';
import { editSections, ensureReadmeEssentials, findReadmeEssentials, missingReadmeEssentials, parseSectionEditResponse, sectionEditLosses, sectionEditNewLinks, SECTION_EDIT_CALL_RESERVE, type ReviewReport } from './verify.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const README = [
  'Reason Network',
  "Your agents, talking to your teammates' agents. End-to-end encrypted, peer to peer.",
  'Install',
  'curl -fsSL https://reasonmachines.com/install.sh | bash -s -- network',
  'How it works',
  "Teammates' computers connect directly with iroh; if that fails, traffic goes through a relay that only sees encrypted bytes.",
  "That's Reason's, with computers finding each other through the address lookup of n0 (the company behind iroh), unless your team runs its own relay: then your computers contact nothing else, n0 included.",
  'Messages carry at most 10 text files. Each file is capped at 256KB.',
  'License',
  'MIT OR Apache-2.0 (LICENSE-MIT, LICENSE-APACHE); see NOTICE.',
  'Usage measurement',
  'Reports are associated with the reporting Reason account and engine, so they are usage\nmetadata, not anonymous data.',
].join('\n\n');
const URL1 = 'https://github.com/reason-machines/reason-network';

function bundle(readme = README): ResearchBundle {
  return {
    category: 'agents',
    topic: { title: 'Reason Network', url: URL1, sourceId: 'github:reason-machines/reason-network', publishedAt: null },
    sources: [{ url: URL1, title: 'Reason Network README', text: readme, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:reason-machines/reason-network' }],
    facts: [{ claim: 'P2P 직접 연결', quote: "Teammates' computers connect directly with iroh", url: URL1, sourceTitle: 'Reason Network README', publishedAt: null }],
  };
}

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });
const sec = (role: string, paragraphs: DraftSentence[][], heading?: string) => ({ role, ...(heading ? { heading } : {}), factIds: ['F1'], paragraphs });
const texts = (d: Draft, s: number) => d.sections[s].paragraphs.flat().map((x) => x.text);
const newReview = (): ReviewReport => ({ invalidCards: [], sentences: [], fixes: [], rounds: 0, dedupTrace: { evals: 0, sections: [], merges: [] } });

// 실측 글(DRQp9BKiaUY) 한계 절의 문장 그대로
const A = '자체 릴레이를 쓰지 않는 한 n0의 주소 조회 서비스에 의존합니다.';
const B = 'n0의 주소 조회 서비스는 자체 릴레이를 설정하지 않는 한 필수 전제 조건으로 작용합니다.';
const C = '문서상 iroh 기반 P2P 연결이 실패할 경우 암호화 릴레이를 경유하며, 이때 n0의 주소 조회에 의존하는 구조가 기본값입니다.';
const D = '자체 릴레이를 운영할 때만 n0를 포함한 외부 의존성을 완전히 차단할 수 있습니다.';
const C2 = '문서상 iroh 기반 P2P 연결이 실패할 경우 암호화 릴레이를 경유합니다.';

type Rv = { quote?: string; sourceId?: string; verdict?: string; noNewClaim?: boolean };
interface Opts {
  edit?: (m: any) => string;
  table?: Record<string, Rv>;
  essentials?: (m: any) => string;
}
function llm(o: Opts = {}) {
  return mockLlm((m) => {
    if (sys(m).includes('절 단위 편집')) return (o.edit ?? (() => { throw new Error('편집 호출 없음 기대'); }))(m);
    if (sys(m).includes('README 핵심 항목 보강')) return (o.essentials ?? (() => '{}'))(m);
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', ...(o.table?.[l[4].trim()] ?? {}) })) });
    }
    return undefined;
  });
}
const ctxOf = (b: ResearchBundle) => ({ sources: b.sources });
const run = (d: Draft, l: ReturnType<typeof llm>, review = newReview(), b = bundle(), extra: { callsLeft?: () => number } = {}) =>
  editSections(d, buildCardRefs(b), persona, { llm: l, ...extra }, undefined, ctxOf(b), review).then((draft) => ({ draft, review }));
const limitDraft = () => ({ title: 'Reason Network', sections: [sec('intro', [[S('왜 읽었나 궁금했습니다.')]]), sec('tradeoff', [[S(A, ['S1'])], [S(B, ['S1']), S(C, ['S1']), S(D, ['S1'])]])] }) as Draft;
const RV_C2: Record<string, Rv> = { [C2]: { quote: 'traffic goes through a relay that only sees encrypted bytes', sourceId: 'S1' } };

describe('parseSectionEditResponse', () => {
  it('paragraphs / sentences 형식을 읽고, 이상한 응답은 null', () => {
    expect(parseSectionEditResponse('{"paragraphs":[["a [F1]","b"],["c"]]}')).toEqual([['a [F1]', 'b'], ['c']]);
    expect(parseSectionEditResponse('{"sentences":["a","b"]}')).toEqual([['a', 'b']]);
    expect(parseSectionEditResponse('{"paragraphs":[["a"],[1]]}')).toEqual([['a']]);
    expect(parseSectionEditResponse('garbage')).toBeNull();
    expect(parseSectionEditResponse('{"paragraphs":"x"}')).toBeNull();
  });
});

describe('sectionEditLosses / sectionEditNewLinks', () => {
  it('재진술 삭제는 수치·조건·부정이 남은 문장에 있으면 손실이 아니다', () => {
    expect(sectionEditLosses([A, B, C, D], [A, C2, D])).toEqual([]);
  });
  it('삭제된 문장의 수치·조건을 잃으면 손실', () => {
    const l = sectionEditLosses(['각 파일은 256KB까지 허용됩니다.', '실패할 경우 릴레이를 씁니다.'], ['파일을 허용합니다.']);
    expect(l.join(' ')).toMatch(/256/);
    expect(l.join(' ')).toMatch(/조건/);
  });
  it('이때·새 조건 연결은 새 표현, 원래 있던 표현은 통과', () => {
    expect(sectionEditNewLinks([A, '연결이 실패하면 릴레이를 씁니다.'], [A, '연결이 실패하면 릴레이를 쓰며, 이때 n0에 의존합니다.']).join()).toMatch(/이때/);
    expect(sectionEditNewLinks([A, C], [A, C])).toEqual([]);
    expect(sectionEditNewLinks(['릴레이를 씁니다.', '주소를 조회합니다.'], ['릴레이를 쓰기 때문에 주소를 조회합니다.']).length).toBeGreaterThan(0);
  });
});

describe('editSections', () => {
  it('실측 한계 절: n0 의존 3연속 재진술이 1회만 남는다(applied, 문장 수 4→3)', async () => {
    const l = llm({ table: RV_C2, edit: () => JSON.stringify({ paragraphs: [[`${A} [S1]`], [`${C2} [S1]`, `${D} [S1]`]] }) });
    const { draft, review } = await run(limitDraft(), l);
    expect(texts(draft, 1)).toEqual([A, C2, D]);
    expect(texts(draft, 1).filter((t) => t.includes('n0의 주소 조회'))).toHaveLength(1);
    expect(draft.sections[1].paragraphs.flat().every((x) => x.srcIds?.[0] === 'S1')).toBe(true);
    expect(review.dedupTrace!.sectionEdit).toEqual([{ section: 2, status: 'applied', reasons: [], before: 4, after: 3 }]);
    // 1문장 절(도입)은 편집 호출 없음
    expect(l.calls.filter((c) => sys(c.messages).includes('절 단위 편집'))).toHaveLength(1);
  });

  it('프롬프트: 재진술 삭제·흐름·깨진 문장·새 조건 금지·표식 유지를 지시한다', async () => {
    let p = '';
    await run(limitDraft(), llm({ edit: (m) => { p = sys(m); return 'garbage'; } }));
    for (const w of ['같은 요지', '흐름', '깨진', '이때', '표식']) expect(p).toContain(w);
  });

  it('새 조건("이때 …에 의존")을 만들면 그 절 전체를 되돌리고 사유를 기록한다', async () => {
    const X = '자체 릴레이를 쓰지 않는 한 n0의 주소 조회에 의존합니다.';
    const Y = '연결이 실패하면 암호화 릴레이를 경유합니다.';
    const Y2 = '연결이 실패하면 암호화 릴레이를 경유하며, 이때 n0의 주소 조회에 의존합니다.';
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('how', [[S(X, ['S1']), S(Y, ['S1'])]])] };
    const { draft, review } = await run(d, llm({ edit: () => JSON.stringify({ paragraphs: [[`${X} [S1]`, `${Y2} [S1]`]] }) }));
    expect(texts(draft, 1)).toEqual([X, Y]);
    const rec = review.dedupTrace!.sectionEdit![0];
    expect(rec.status).toBe('reverted');
    expect(rec.reasons.join(' ')).toMatch(/이때/);
    expect([rec.before, rec.after]).toEqual([2, 2]);
  });

  it('원문에 없는 사실(수치)을 만들면 재검증에서 걸려 되돌린다', async () => {
    const Z = '연결이 실패하면 최대 5회 재시도한 뒤 암호화 릴레이를 경유합니다.';
    const X = 'n0 주소 조회를 씁니다.';
    const Y = '연결이 실패하면 암호화 릴레이를 경유합니다.';
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('how', [[S(X, ['S1']), S(Y, ['S1'])]])] };
    const { draft, review } = await run(d, llm({ edit: () => JSON.stringify({ paragraphs: [[`${X} [S1]`, `${Z} [S1]`]] }) }));
    expect(texts(draft, 1)).toEqual([X, Y]);
    expect(review.dedupTrace!.sectionEdit![0].status).toBe('reverted');
    expect(review.dedupTrace!.sectionEdit![0].reasons.join(' ')).toMatch(/재검증|기계 대조/);
  });

  it('리뷰어가 원문 대조에 실패시킨 편집문도 되돌린다', async () => {
    const l = llm({ table: { [C2]: { verdict: 'unsupported' } }, edit: () => JSON.stringify({ paragraphs: [[`${A} [S1]`], [`${C2} [S1]`, `${D} [S1]`]] }) });
    const { draft, review } = await run(limitDraft(), l);
    expect(texts(draft, 1)).toEqual([A, B, C, D]);
    expect(review.dedupTrace!.sectionEdit![0]).toMatchObject({ status: 'reverted', before: 4, after: 4 });
  });

  it('표식 있는 사실 문장의 수치·조건을 잃는 편집은 되돌린다', async () => {
    const F1 = '메시지에는 최대 10개의 텍스트 파일을 첨부할 수 있습니다.';
    const F2 = '각 파일은 256KB까지 허용됩니다.';
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('usage', [[S(F1, ['S1']), S(F2, ['S1'])]])] };
    const { draft, review } = await run(d, llm({ edit: () => JSON.stringify({ paragraphs: [['메시지에는 텍스트 파일을 첨부할 수 있습니다. [S1]']] }) }));
    expect(texts(draft, 1)).toEqual([F1, F2]);
    expect(review.dedupTrace!.sectionEdit![0].reasons.join(' ')).toMatch(/정보 손실.*(10|256)/);
  });

  it('원래 절에 없던 표식·문장 증가·명령 줄·한자 섞임은 되돌린다', async () => {
    const mk = (out: unknown) => run(limitDraft(), llm({ table: RV_C2, edit: () => JSON.stringify(out) }));
    const orig = [A, B, C, D];
    const stray = await mk({ paragraphs: [[`${A} [S1]`, `${C2} [F1]`, `${D} [S1]`]] });
    expect(texts(stray.draft, 1)).toEqual(orig);
    expect(stray.review.dedupTrace!.sectionEdit![0].reasons.join()).toMatch(/표식 F1/);
    const grow = await mk({ paragraphs: [[`${A} [S1]`, `${B} [S1]`, `${C} [S1]`, `${D} [S1]`, '한 문장 더 있습니다.']] });
    expect(grow.review.dedupTrace!.sectionEdit![0].reasons.join()).toMatch(/늘어남/);
    const cmd = await mk({ paragraphs: [[`${A} [S1]`], ['$ curl -fsSL https://reasonmachines.com/install.sh | bash']] });
    expect(cmd.review.dedupTrace!.sectionEdit![0].status).toBe('reverted');
    const han = await mk({ paragraphs: [[`${A} [S1]`], [`문서상 iroh 기반 P2P 연결이 실패할 경우 암호化 릴레이를 경유합니다. [S1]`, `${D} [S1]`]] });
    expect(han.review.dedupTrace!.sectionEdit![0].reasons.join()).toMatch(/한자/);
  });

  it('역할 보호: tradeoff 절의 voice 문장이 모두 사라지면 되돌린다, 절이 비어도 되돌린다', async () => {
    const V1 = '이 부분은 직접 확인이 필요해 보입니다.';
    const V2 = '직접 확인해 봐야 알 것 같습니다.';
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('tradeoff', [[S(V1), S(D, ['S1'])]]), sec('opinion', [[S(V2)]])] };
    const l = llm({ edit: () => JSON.stringify({ paragraphs: [[`${D} [S1]`]] }) });
    const { draft: out, review } = await run(d, l);
    expect(texts(out, 1)).toEqual([V1, D]);
    expect(review.dedupTrace!.sectionEdit![0].reasons.join()).toMatch(/voice/);
    const empty = await run(d, llm({ edit: () => JSON.stringify({ paragraphs: [] }) }));
    expect(texts(empty.draft, 1)).toEqual([V1, D]);
    expect(empty.review.dedupTrace!.sectionEdit![0].status).toBe('reverted');
  });

  it('파싱 실패·LLM 오류면 원본 유지(throw 없음, 글 상태 유지)', async () => {
    const before = limitDraft();
    const bad = await run(before, llm({ edit: () => 'garbage' }));
    expect(bad.draft).toEqual(before);
    expect(bad.review.dedupTrace!.sectionEdit![0]).toMatchObject({ status: 'reverted', reasons: ['편집 응답을 읽지 못함'] });
    const err = await run(before, llm({ edit: () => { throw new Error('timeout'); } }));
    expect(err.draft).toEqual(before);
    expect(err.review.dedupTrace!.sectionEdit![0].reasons[0]).toMatch(/편집 호출 실패.*timeout/);
  });

  it('RunAborted(예산·시간 초과)는 삼키지 않고 전파한다', async () => {
    const abort = Object.assign(new Error('x'), { name: 'RunAborted' });
    await expect(run(limitDraft(), llm({ edit: () => { throw abort; } }))).rejects.toBe(abort);
  });

  it('호출 예산이 남은 몫보다 적으면 편집을 건너뛴다(LLM 호출 0)', async () => {
    const l = llm();
    const { draft, review } = await run(limitDraft(), l, newReview(), bundle(), { callsLeft: () => SECTION_EDIT_CALL_RESERVE - 1 });
    expect(l.calls).toHaveLength(0);
    expect(draft).toEqual(limitDraft());
    expect(review.dedupTrace!.sectionEdit![0]).toMatchObject({ status: 'skipped' });
  });

  it('바뀐 게 없으면 unchanged이고 재평가 호출이 없다', async () => {
    const l = llm({ edit: () => JSON.stringify({ paragraphs: [[`${A} [S1]`], [`${B} [S1]`, `${C} [S1]`, `${D} [S1]`]] }) });
    const { review } = await run(limitDraft(), l);
    expect(review.dedupTrace!.sectionEdit![0].status).toBe('unchanged');
    expect(l.calls.filter((c) => sys(c.messages).includes('팩트체크 리뷰어'))).toHaveLength(0);
  });

  it('명령 줄 문단은 건드리지 않고 그 앞뒤 구간만 편집한다', async () => {
    const cmd: DraftSentence = { text: '$ curl -fsSL https://reasonmachines.com/install.sh | bash -s -- network', cardIds: [], srcIds: ['S1'], code: true };
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('usage', [[S(A, ['S1']), S(B, ['S1'])], [cmd]])] };
    const l = llm({ edit: () => JSON.stringify({ paragraphs: [[`${A} [S1]`]] }) });
    const { draft } = await run(d, l);
    expect(texts(draft, 1)).toEqual([A, cmd.text]);
    expect(draft.sections[1].paragraphs[1][0].code).toBe(true);
  });
});

describe('cjkMixReasons (한자·가나 섞임, soft)', () => {
  it('"포트를 하나만 열어转发하려면"을 검출하고 soft 사유라 삭제되지 않는다', () => {
    const r = cjkMixReasons('방화벽에서 포트를 하나만 열어转发하려면 설정 파일에 값을 넣으면 됩니다.');
    expect(r).toHaveLength(1);
    expect(r[0]).toContain('转发');
    expect(isSoftReason(r[0])).toBe(true);
    expect(cjkMixReasons('ひらがなとカタカナ가 섞인 한국어 문장입니다.').length).toBe(1);
  });
  it('코드 스팬·URL·마커·원문에 그대로 있는 표기·한글 없는 문장은 제외', () => {
    expect(cjkMixReasons('설정은 `转发` 값으로 합니다 그리고 값을 넣습니다.')).toEqual([]);
    expect(cjkMixReasons('자세한 내용은 https://example.com/转发 에서 봅니다.')).toEqual([]);
    expect(cjkMixReasons('프로젝트 이름은 小红书 라고 합니다 정말로요.', 'the 小红书 app')).toEqual([]);
    expect(cjkMixReasons('转发')).toEqual([]);
  });
});

describe('README 핵심 항목', () => {
  const draftWith = (extra: DraftSentence[][] = []): Draft => ({ title: 't', sections: [sec('intro', [[S('왜 읽었나.')]]), sec('usage', [[S('설치와 사용을 봅니다.', ['S1'])], ...extra]), sec('tradeoff', [[S('걸리는 점이 있습니다.')]]), sec('opinion', [[S('제 생각입니다.')]])] });
  const cmdLine = 'curl -fsSL https://reasonmachines.com/install.sh | bash -s -- network';

  it('README에서 설치 명령(한 줄 전체)·라이선스·익명 아님 문장을 뽑는다', () => {
    const e = findReadmeEssentials(bundle().sources);
    expect(e.map((x) => x.kind).sort()).toEqual(['caution', 'install', 'license']);
    expect(e.find((x) => x.kind === 'install')!.text).toBe(cmdLine);
    expect(e.find((x) => x.kind === 'license')!.text).toContain('MIT OR Apache-2.0');
    expect(e.find((x) => x.kind === 'caution')!.text).toMatch(/not anonymous data/);
    // README가 아니면 없음, 인라인 코드 스팬 속 명령은 필수로 보지 않음
    expect(findReadmeEssentials([{ ...bundle().sources[0], url: 'https://blog.example/post', sourceId: 'rss:x' }])).toEqual([]);
    expect(findReadmeEssentials([{ ...bundle().sources[0], text: 'Use `curl -fsSL https://x.sh/install.sh | bash` today.\n\nLicense\nMIT' }]).map((x) => x.kind)).toEqual(['license']);
  });

  it('본문에 이미 있는 항목은 빠진 목록에서 빠진다', () => {
    const e = findReadmeEssentials(bundle().sources);
    const full = draftWith([[{ text: `$ ${cmdLine}`, cardIds: [], srcIds: ['S1'], code: true }], [S('라이선스는 MIT 또는 Apache-2.0입니다.', ['S1']), S('사용량 리포트는 익명이 아닙니다.', ['S1'])]]);
    expect(missingReadmeEssentials(full, e)).toEqual([]);
    expect(missingReadmeEssentials(draftWith(), e).map((x) => x.kind).sort()).toEqual(['caution', 'install', 'license']);
  });

  it('라이선스·주의 문장이 없으면 보강 호출 1회, 있으면 0회. 설치 명령은 원문 줄 그대로 LLM 없이 넣는다', async () => {
    const LIC = '라이선스는 MIT 또는 Apache-2.0입니다.';
    const CAU = '사용량 리포트는 계정과 연결되어 익명이 아닙니다.';
    const b = bundle();
    const table: Record<string, Rv> = { [LIC]: { quote: 'MIT OR Apache-2.0', sourceId: 'S1' }, [CAU]: { quote: 'not anonymous data', sourceId: 'S1' } };
    let prompts = '';
    const l = llm({ table, essentials: (m) => { prompts = usr(m); return JSON.stringify({ license: `${LIC} [S1]`, caution: `${CAU} [S1]` }); } });
    const review = newReview();
    const out = await ensureReadmeEssentials(draftWith(), buildCardRefs(b), persona, { llm: l }, undefined, ctxOf(b), review);
    expect(l.calls.filter((c) => sys(c.messages).includes('README 핵심 항목 보강'))).toHaveLength(1);
    expect(prompts).toContain('MIT OR Apache-2.0');
    const all = out.sections.flatMap((s) => s.paragraphs.flat());
    expect(all.find((x) => x.code)?.text).toBe(`$ ${cmdLine}`);
    expect(all.map((x) => x.text)).toContain(LIC);
    expect(out.sections[2].paragraphs.flat().map((x) => x.text)).toContain(CAU); // 주의 문장은 tradeoff 절
    expect(review.essentials?.added).toHaveLength(3);
    expect(missingReadmeEssentials(out, findReadmeEssentials(b.sources))).toEqual([]);
    // 이미 다 있으면 호출 0회
    const l2 = llm();
    const same = await ensureReadmeEssentials(out, buildCardRefs(b), persona, { llm: l2 }, undefined, ctxOf(b), newReview());
    expect(l2.calls).toHaveLength(0);
    expect(same).toBe(out);
  });

  it('라이선스만 빠졌으면 라이선스 한 문장만 요청하고, 원문 대조를 못 넘으면 넣지 않고 gap 기록', async () => {
    const b = bundle();
    const base = draftWith([[{ text: `$ ${cmdLine}`, cardIds: [], srcIds: ['S1'], code: true }, S('사용량 리포트는 익명이 아닙니다.', ['S1'])]]);
    const BAD = '라이선스는 GPL-3.0입니다.';
    const l = llm({ table: { [BAD]: { verdict: 'unsupported', quote: 'nope' } }, essentials: (m) => { expect(usr(m)).not.toContain('install:'); return JSON.stringify({ license: `${BAD} [S1]` }); } });
    const review = newReview();
    const out = await ensureReadmeEssentials(base, buildCardRefs(b), persona, { llm: l }, undefined, ctxOf(b), review);
    expect(l.calls.filter((c) => sys(c.messages).includes('README 핵심 항목 보강'))).toHaveLength(1);
    expect(out.sections.flatMap((s) => s.paragraphs.flat()).map((x) => x.text)).not.toContain(BAD);
    expect(review.essentials?.gap?.join()).toMatch(/license/);
  });

  it('주의 항목에 요청 취지(익명 아님)가 없는 문장은 넣지 않고 gap에 기록한다', async () => {
    const b = bundle();
    const base = draftWith([[{ text: `$ ${cmdLine}`, cardIds: [], srcIds: ['S1'], code: true }, S('라이선스는 MIT 또는 Apache-2.0입니다.', ['S1'])]]);
    const WRONG = '사용량 리포트는 계정과 연결됩니다.';
    const l = llm({ table: { [WRONG]: { quote: 'associated with the reporting Reason account', sourceId: 'S1' } }, essentials: () => JSON.stringify({ caution: `${WRONG} [S1]` }) });
    const review = newReview();
    const out = await ensureReadmeEssentials(base, buildCardRefs(b), persona, { llm: l }, undefined, ctxOf(b), review);
    expect(out.sections.flatMap((s) => s.paragraphs.flat()).map((x) => x.text)).not.toContain(WRONG);
    expect(review.essentials?.added).toBeUndefined();
    expect(review.essentials?.gap?.join()).toMatch(/caution.*취지/);
  });

  it('보강 응답이 깨져도 글은 그대로(throw 없음)', async () => {
    const b = bundle();
    const base = draftWith();
    const review = newReview();
    const out = await ensureReadmeEssentials(base, buildCardRefs(b), persona, { llm: llm({ essentials: () => 'garbage' }) }, undefined, ctxOf(b), review);
    expect(review.essentials?.gap?.join()).toContain('읽지 못함');
    expect(out.sections.flatMap((s) => s.paragraphs.flat()).some((x) => x.code)).toBe(true); // 설치 명령은 LLM 없이 들어감
  });
});

describe('RunBudget.callsLeft', () => {
  it('남은 LLM 호출 수를 센다', async () => {
    const { RunBudget } = await import('./budget.js');
    const b = new RunBudget({ deadlineMs: 60_000, maxLlmCalls: 3 });
    const w = b.wrapLlm({ chat: async () => 'x' });
    expect(b.callsLeft()).toBe(3);
    await w.chat([]);
    expect(b.callsLeft()).toBe(2);
  });
});

describe('회차 2: 표식 보존·README 다중 출처·예산·소제목 한자·단위 토큰', () => {
  const b2 = (): ResearchBundle => {
    const b = bundle();
    b.facts = [
      { claim: '직접 연결', quote: "Teammates' computers connect directly with iroh", url: URL1, sourceTitle: 'Reason Network README', publishedAt: null },
      { claim: '릴레이', quote: 'traffic goes through a relay that only sees encrypted bytes', url: URL1, sourceTitle: 'Reason Network README', publishedAt: null },
      { claim: '서버', quote: 'only sees encrypted bytes', url: URL1, sourceTitle: 'Reason Network README', publishedAt: null },
    ];
    return b;
  };
  const d3 = (): Draft => ({ title: 't', sections: [sec('intro', [[S('a')]]), sec('how', [[S('각 컴퓨터에는 작은 데몬이 실행됩니다.', [], ['F1']), S('메시지는 열려 있는 세션으로 바로 전달됩니다.', [], ['F2']), S('서버는 메시지 내용을 읽을 수 없습니다.', [], ['F3'])]])] });
  const marks = (d: Draft) => d.sections[1].paragraphs.flat().map((x) => x.cardIds.join(','));

  it('표식 있는 사실 문장을 그냥 지우면 그 절을 되돌린다(표식 [F1] 소실)', async () => {
    const l = llm({ edit: () => JSON.stringify({ paragraphs: [['메시지는 열려 있는 세션으로 바로 전달됩니다. [F2]', '서버는 메시지 내용을 읽을 수 없습니다. [F3]']] }) });
    const { draft, review } = await run(d3(), l, newReview(), b2());
    expect(marks(draft)).toEqual(['F1', 'F2', 'F3']);
    const rec = review.dedupTrace!.sectionEdit![0];
    expect(rec.status).toBe('reverted');
    expect(rec.reasons.join(' ')).toMatch(/표식 소실 F1/);
  });

  it('병합하며 표식 하나를 잃으면 되돌린다', async () => {
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('how', [[S('Iroh로 직접 연결합니다.', [], ['F1']), S('그게 실패하면 릴레이를 씁니다.', [], ['F2'])]])] };
    const l = llm({ edit: () => JSON.stringify({ paragraphs: [['Iroh로 직접 연결하고, 그게 실패하면 릴레이를 씁니다. [F1]']] }) });
    const { draft, review } = await run(d, l, newReview(), b2());
    expect(marks(draft)).toEqual(['F1', 'F2']);
    expect(review.dedupTrace!.sectionEdit![0].reasons.join(' ')).toMatch(/F2/);
  });

  it('[F1][F2]를 둘 다 붙인 병합은 재평가를 통과하면 applied(바뀐 문장으로 리뷰어 재평가)', async () => {
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('how', [[S('Iroh로 직접 연결합니다.', [], ['F1']), S('그게 실패하면 릴레이를 씁니다.', [], ['F2'])]])] };
    const l = llm({ edit: () => JSON.stringify({ paragraphs: [['Iroh로 직접 연결하고, 그게 실패하면 릴레이를 씁니다. [F1][F2]']] }) });
    const { draft, review } = await run(d, l, newReview(), b2());
    expect(draft.sections[1].paragraphs.flat()).toHaveLength(1);
    expect(draft.sections[1].paragraphs.flat()[0].cardIds.sort()).toEqual(['F1', 'F2']);
    expect(review.dedupTrace!.sectionEdit![0].status).toBe('applied');
    expect(l.calls.filter((c) => sys(c.messages).includes('팩트체크 리뷰어')).length).toBeGreaterThan(0);
  });

  it('표식 옮겨 붙은 병합문이 리뷰어 재평가를 못 넘으면 되돌린다', async () => {
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('how', [[S('Iroh로 직접 연결합니다.', [], ['F1']), S('그게 실패하면 릴레이를 씁니다.', [], ['F2'])]])] };
    const M = 'Iroh로 직접 연결하고, 그게 실패하면 릴레이를 씁니다.';
    const l = llm({ table: { [M]: { verdict: 'unsupported' } }, edit: () => JSON.stringify({ paragraphs: [[`${M} [F1][F2]`]] }) });
    const { draft, review } = await run(d, l, newReview(), b2());
    expect(draft.sections[1].paragraphs.flat()).toHaveLength(2);
    expect(review.dedupTrace!.sectionEdit![0].status).toBe('reverted');
  });

  it('순수 voice(표식 없는) 문장 삭제는 허용', async () => {
    const d: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('opinion', [[S('저는 이 방식이 흥미롭다고 봅니다.'), S('이 방식은 꽤 흥미롭다고 생각합니다.'), S('다만 확인이 필요합니다.')]])] };
    const l = llm({ edit: () => JSON.stringify({ paragraphs: [['저는 이 방식이 흥미롭다고 봅니다.', '다만 확인이 필요합니다.']] }) });
    const { draft, review } = await run(d, l, newReview(), b2());
    expect(texts(draft, 1)).toHaveLength(2);
    expect(review.dedupTrace!.sectionEdit![0].status).toBe('applied');
  });

  it('프롬프트: 지시어로 잇기 대신 새 연결어 금지·순서와 합치기로 흐름', async () => {
    let p = '';
    await run(limitDraft(), llm({ edit: (m) => { p = sys(m); return 'garbage'; } }));
    expect(p).not.toContain('지시어로 이으세요');
    expect(p).toMatch(/따라서·그래서·이때·이 경우·그 결과/);
    expect(p).toContain('문장 순서');
  });

  it('재평가 직전 필요 호출 수가 남은 예산보다 많으면 바뀐 절을 되돌린다', async () => {
    let n = 0;
    const l = llm({ table: RV_C2, edit: () => JSON.stringify({ paragraphs: [[`${A} [S1]`], [`${C2} [S1]`, `${D} [S1]`]] }) });
    const { draft, review } = await run(limitDraft(), l, newReview(), bundle(), { callsLeft: () => (n++ === 0 ? 100 : 0) });
    expect(texts(draft, 1)).toEqual([A, B, C, D]);
    expect(review.dedupTrace!.sectionEdit![0].reasons.join()).toMatch(/예산/);
  });

  it('README 출처가 둘이면 출처별 키로 받고, 같은 문장 중복은 넣지 않으며 added에는 실제 넣은 것만', async () => {
    const A1 = 'https://github.com/a/proj-a';
    const B1 = 'https://github.com/b/proj-b';
    const mk = (url: string, id: string, text: string) => ({ url, title: id, text, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: id });
    const b: ResearchBundle = {
      category: 'agents', topic: { title: 't', url: A1, sourceId: 'github:a/proj-a', publishedAt: null }, facts: [],
      sources: [mk(A1, 'github:a/proj-a', 'License\n\nMIT License (see the LICENSE-MIT file)'), mk(B1, 'github:b/proj-b', 'License\n\nApache-2.0 License (see the LICENSE-APACHE file)')],
    };
    const base: Draft = { title: 't', sections: [sec('intro', [[S('a')]]), sec('usage', [[S('두 도구를 비교합니다.', ['S1'])]]), sec('opinion', [[S('봐야겠습니다.')]])] };
    const L1 = '첫 도구의 라이선스는 MIT입니다.';
    const L2 = '둘째 도구의 라이선스는 Apache-2.0입니다.';
    const rv = (q: string, sourceId = 'S1'): Rv => ({ quote: q, sourceId });
    // 출처별 키로 답하면 둘 다 들어간다
    let prompt = '';
    const l = llm({ table: { [L1]: rv('MIT License (see the LICENSE-MIT file)'), [L2]: rv('Apache-2.0 License (see the LICENSE-APACHE file)', 'S2') }, essentials: (m) => { prompt = usr(m); return JSON.stringify({ license_S1: `${L1} [S1]`, license_S2: `${L2} [S2]` }); } });
    const review = newReview();
    const out = await ensureReadmeEssentials(base, buildCardRefs(b), persona, { llm: l }, undefined, { sources: b.sources }, review);
    expect(prompt).toContain('license_S1');
    expect(prompt).toContain('license_S2');
    expect(out.sections.flatMap((s) => s.paragraphs.flat()).map((x) => x.text).filter((t) => t.includes('라이선스'))).toEqual([L1, L2]);
    expect(review.essentials?.added).toEqual([L1, L2]);
    // 종류 키 하나로만 답하면 같은 문장을 두 번 넣지 않는다
    const l2 = llm({ table: { [L1]: rv('MIT License (see the LICENSE-MIT file)') }, essentials: () => JSON.stringify({ license: `${L1} [S1]` }) });
    const review2 = newReview();
    const out2 = await ensureReadmeEssentials(base, buildCardRefs(b), persona, { llm: l2 }, undefined, { sources: b.sources }, review2);
    const hits = out2.sections.flatMap((s) => s.paragraphs.flat()).filter((x) => x.text === L1);
    expect(hits).toHaveLength(1);
    expect(review2.essentials?.added).toEqual([L1]);
    expect(review2.essentials?.gap?.join()).toMatch(/license@S2/);
  });

  it('설치 명령은 install 단어·설치 절 코드 블록을 우선한다', () => {
    const t = 'Why\n\nnpm i some-dependency\n\nGet started\n\nnpm install -g proj\n\nDevelopment\n\nnpm install';
    const src = { url: 'https://github.com/a/p', title: 'R', text: t, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:a/p' };
    expect(findReadmeEssentials([src]).find((x) => x.kind === 'install')?.text).toBe('npm install -g proj');
    const t2 = 'Docs\n\nnpm i helper-lib\n\nInstall\n\ncurl -fsSL https://x.example/install.sh | bash';
    expect(findReadmeEssentials([{ ...src, text: t2 }]).find((x) => x.kind === 'install')?.text).toContain('install.sh');
  });

  it('숫자+단위(256KB)가 원문에 같은 표기로 있으면 기계 대조를 통과한다', async () => {
    const { machineCheck } = await import('./verify.js');
    expect(machineCheck('파일 하나는 256KB까지입니다.', ['Each file is capped at 256KB.'])).toEqual([]);
    expect(machineCheck('파일 하나는 256 KB까지입니다.', ['capped at 256KB'])).toEqual([]);
    expect(machineCheck('파일 하나는 256KB까지입니다.', ['capped at 256MB'])).not.toEqual([]);
  });

  it('소제목의 한자·가나 섞임도 soft 사유(고쳐 쓰기만)로 잡는다', () => {
    const r = cjkMixReasons('연결 구조와 转发 방식', '');
    expect(r.length).toBeGreaterThan(0);
    expect(isSoftReason(r[0])).toBe(true);
  });
});
