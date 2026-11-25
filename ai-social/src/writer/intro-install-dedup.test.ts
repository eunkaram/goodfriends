/** ai-social-intro-install-dedup: 도입 소제목 제거·메타 소제목 거절 · 절 안 재진술 쌍(명령 줄 건너편) 후보·편집 힌트·쌍 판정 (LLM 모킹) */
import { describe, it, expect } from 'vitest';
import { headingViolations, isMetaHeading, restatementScore, RESTATE_MIN_DICE, RESTATE_MIN_OVERLAP } from './quality.js';
import { validateOutline } from './outline.js';
import { buildComposeSystemPrompt } from './compose.js';
import { getBlogStyle } from '../personas/blog-styles.js';
import { contentWordsLost, estimateRestateCalls, renderSectionEditHints, sectionRestatementCandidates, verifyDraft } from './verify.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { Draft, DraftSentence } from './write-types.js';
import type { ResearchBundle } from './types.js';

// 실측 글(DbTaetn6bjk) 설치 절 문장 그대로
const LEAD = '터미널에서 직접 가입하는 절차를 README에서 확인했습니다.';
const A = 'curl 명령어를 실행하면 브라우저가 열리고 Google, GitHub, Apple 또는 이메일로 Reason 계정에 로그인하면 네트워크가 생성됩니다.';
const CMD = '$ curl -fsSL https://reasonmachines.com/install.sh | bash -s -- network';
const B = '해당 명령어 실행 시 브라우저가 열리고 Reason 계정으로 로그인하면 네트워크가 생성됩니다.';
const C = '이 과정에서 현재 컴퓨터의 코딩 에이전트들이 설정됩니다.';
const C_FIXED = '현재 컴퓨터의 코딩 에이전트들도 이때 설정됩니다.';
const INVITE = '초대 링크로 참여할 때는 터미널에서 네트워크 가입 명령어에 join 옵션과 링크를 지정하여 실행합니다.';
// 실측 글에서 재진술이 아닌 이웃 문장
const OTHER1 = '같은 계정으로 다른 컴퓨터에서 동일 명령어를 실행하면 같은 네트워크에 참여하게 됩니다.';

describe('headingViolations: 틀 이름·역할 설명 소제목', () => {
  it('"왜 이 글을 쓰나"·들어가며·도입·서론·마치며·결론·정리·요약 등은 위반', () => {
    for (const h of ['왜 이 글을 쓰나', '왜 이 글을 쓰나?', '이 글을 쓰게 된 계기', '이 글을 쓰는 이유', '글을 쓰는 이유', '들어가며', '도입', '서론', '마치며', '결론', '정리', '요약', '설치·사용 흐름', '장단점·한계·걸리는 점', '정리 의견']) {
      expect(isMetaHeading(h), h).toBe(true);
      expect(headingViolations(h).join(), h).toContain('역할·틀 이름');
    }
  });
  it('내용을 말하는 소제목은 위반이 아니다', () => {
    for (const h of ['연결 방식과 메시지 전달 경로', '설치와 사용 흐름', '구조적 한계와 사용량 수집 정책', '결론은 아직 이르다', '왜 이 모델을 봤냐면', '정리하면 릴레이가 핵심', '이 글을 쓰며 확인한 것', '이 글을 쓰는 동안 배운 것', '이 글을 쓰게 만든 한 문장']) {
      expect(isMetaHeading(h), h).toBe(false);
      expect(headingViolations(h), h).toEqual([]);
    }
  });
});

describe('개요·본문: 도입 절은 소제목 없이', () => {
  const ids = new Set(['F1', 'F2', 'F3', 'F4']);
  const sections = (introHeading: string) => [
    { heading: introHeading, role: 'intro', purpose: 'p', factIds: ['F1'] },
    { heading: '연결 방식과 메시지 전달 경로', role: 'how', purpose: 'q', factIds: ['F2', 'F3'] },
    { heading: '정리', role: 'opinion', purpose: 'r', factIds: ['F4'] },
  ];
  it('intro의 heading은 내용이 있어 보여도 버리고, 메타 소제목은 버리며, 내용 있는 소제목은 유지', () => {
    for (const h of ['왜 이 글을 쓰나', '도입', '릴레이 의존이 걸려서']) {
      const o = validateOutline({ title: 'T', sections: sections(h) }, ids);
      expect(o.sections[0].heading, h).toBeUndefined();
      expect(o.sections[1].heading).toBe('연결 방식과 메시지 전달 경로');
      expect(o.sections[2].heading).toBeUndefined(); // "정리"는 틀 이름
    }
  });
  it('본문 프롬프트가 역할 이름을 소제목·첫 줄로 쓰지 말라고 명시한다', () => {
    const o = validateOutline({ title: 'T', sections: sections('왜 이 글을 쓰나') }, ids);
    expect(buildComposeSystemPrompt(persona, getBlogStyle('gf-local'), { ...o, frame: 'steps' })).toContain('역할 이름');
  });
});

describe('restatementScore / sectionRestatementCandidates', () => {
  it('실측 재진술 쌍은 후보, 같은 절의 다른 사실 문장은 후보가 아니다(기준값 근거)', () => {
    const s = restatementScore(A, B);
    expect(s.candidate).toBe(true);
    expect(s.overlap).toBeGreaterThanOrEqual(RESTATE_MIN_OVERLAP);
    expect(s.dice).toBeGreaterThanOrEqual(RESTATE_MIN_DICE);
    for (const x of [LEAD, OTHER1, C, INVITE]) {
      expect(restatementScore(A, x).candidate, x).toBe(false);
      expect(restatementScore(B, x).candidate, x).toBe(false);
    }
    expect(restatementScore('짧은 문장', '짧은 문장입니다').candidate).toBe(false); // 최소 길이 미만
  });
  it('명령 줄 문단을 사이에 둔 앞뒤 문장도 후보로 나온다(뒤 문장마다 앞 문장 하나). 뒤 문장을 지우면 지시어 시작 문장이 남으면 지워질 쪽이 앞 문장으로 바뀐다', () => {
    const textOf = (d: Draft, u: { p: number; q: number }) => d.sections[1].paragraphs[u.p][u.q].text;
    const d = draft(false);
    d.sections[1].paragraphs[2] = [S(B)]; // C 없음: 뒤 문장 B가 지워지는 쪽
    const c = sectionRestatementCandidates(d);
    expect(c).toHaveLength(1);
    expect([textOf(d, c[0].earlier), textOf(d, c[0].later)]).toEqual([A, B]);
    const d2 = draft(false); // B 뒤에 "이 과정에서…"(C)가 이어진다
    const c2 = sectionRestatementCandidates(d2);
    expect(c2).toHaveLength(1);
    expect([textOf(d2, c2[0].earlier), textOf(d2, c2[0].later)]).toEqual([B, A]);
  });
  it('숫자·부정이 다른 쌍은(다른 주장) 후보에서 뺀다', () => {
    const d: Draft = { title: 'T', sections: [{ role: 'concept', factIds: ['F1'], paragraphs: [[S('메시지는 파일을 최대 10개까지 첨부해서 보낼 수 있습니다.'), S('메시지는 파일을 최대 20개까지 첨부해서 보낼 수 있습니다.')]] }] };
    expect(sectionRestatementCandidates(d)).toEqual([]);
  });
  it('힌트 문구: 같은 내용일 수 있는 쌍을 명시한다', () => {
    const t = renderSectionEditHints({ pairs: [[2, 4]], cross: [{ num: 1, earlier: A }] });
    expect(t).toContain('다음 두 문장은 같은 내용일 수 있다: 2번과 4번');
    expect(t).toContain('하나로 합치거나 하나를 지워라');
    expect(t).toContain('지운다면 4번을 지우고 2번을 남겨라');
    expect(t).toContain(A);
    expect(renderSectionEditHints({ pairs: [], cross: [] })).toBe('');
  });
});

// ── verifyDraft 통합 ─────────────────────────────────────────────────

const README = [
  '# Reason Network',
  '',
  "Your agents, talking to your teammates' agents. End-to-end encrypted, peer to peer.",
  '',
  "Every coding agent session on every teammate's computer shows up (who, which repo and branch, busy or idle, what it's doing right now).",
  '',
  'Run the install command: a browser opens and you sign in to your Reason account with Google, GitHub, Apple or email, which creates your network. It sets up the coding agents on this computer.',
  '',
  '```',
  'curl -fsSL https://reasonmachines.com/install.sh | bash -s -- network',
  '```',
  '',
  'MIT OR Apache-2.0',
].join('\n');
const URL1 = 'https://github.com/example/reason-network';
function bundle(): ResearchBundle {
  return {
    category: 'local',
    topic: { title: 'Reason Network', url: URL1, sourceId: 'github:example/reason-network', publishedAt: null },
    sources: [
      { url: URL1, title: 'Reason Network README', text: README, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:example/reason-network' },
      { url: 'https://blog.example/agents', title: 'Agents blog', text: 'Setup takes one line in a terminal.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:blog' },
    ],
    facts: [
      { claim: '세션이 보인다', quote: "shows up (who, which repo and branch, busy or idle, what it's doing right now)", url: URL1, sourceTitle: 'Reason Network README', publishedAt: null },
      { claim: '가입 흐름', quote: 'a browser opens and you sign in to your Reason account', url: URL1, sourceTitle: 'Reason Network README', publishedAt: null },
      { claim: '설치는 한 줄', quote: 'Setup takes one line in a terminal.', url: 'https://blog.example/agents', sourceTitle: 'Agents blog', publishedAt: null },
    ],
  };
}
const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });
const DEF = '세션이 서로를 발견하고 지금 무슨 일을 하는지 보입니다.';
const BLOG_FACT = '설치는 터미널 한 줄이면 됩니다.';
const OPINION = '솔직히 이 의존 구조는 직접 확인해 봐야겠다는 생각이 듭니다.';
const OPINION2 = '제 생각엔 팀에서 써 볼 만한지는 직접 확인한 뒤에 판단해야 합니다.';

function draft(withMarks = true): Draft {
  const m = (t: string) => S(t, withMarks ? ['S1'] : []);
  const install: DraftSentence[][] = [[S(LEAD), m(A)], [{ text: CMD, cardIds: [], code: true }], [m(B), m(C)], [S(INVITE)]];
  return {
    title: 'Reason Network를 읽다가',
    sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
      { role: 'usage', heading: '설치와 사용 흐름', factIds: ['F2'], paragraphs: install },
      { role: 'tradeoff', factIds: ['F1'], paragraphs: [[S(OPINION)]] },
      { role: 'opinion', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
      { factIds: ['F3'], paragraphs: [[S(BLOG_FACT, ['S2'])]] },
    ],
  };
}

const QUOTES: Record<string, { quote: string; sourceId: string }> = {
  [DEF]: { quote: "shows up (who, which repo and branch, busy or idle, what it's doing right now)", sourceId: 'S1' },
  [A]: { quote: 'a browser opens and you sign in to your Reason account with Google, GitHub, Apple or email', sourceId: 'S1' },
  [B]: { quote: 'a browser opens and you sign in to your Reason account', sourceId: 'S1' },
  [C]: { quote: 'It sets up the coding agents on this computer.', sourceId: 'S1' },
  [C_FIXED]: { quote: 'It sets up the coding agents on this computer.', sourceId: 'S1' },
  [BLOG_FACT]: { quote: 'Setup takes one line in a terminal.', sourceId: 'S2' },
};
const MERGED = 'curl 명령어를 실행하면 브라우저가 열리고 Google, GitHub, Apple 또는 이메일로 Reason 계정에 로그인하면 네트워크가 생성됩니다.';

/** 편집 패스가 아무것도 바꾸지 않는 응답(unchanged): 받은 문단을 그대로 돌려준다 */
const echoEdit = (m: any) => {
  const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
  return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((l) => l.replace(/^\d+\. /, ''))) });
};

interface Opts { judge?: (m: any) => string; edit?: (m: any) => string; merger?: (m: any) => string }
function llm(o: Opts = {}) {
  return mockLlm((m) => {
    if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', ...(QUOTES[l[4].trim()] ?? {}) })) });
    }
    if (sys(m).includes('하나로 병합하는 중')) return (o.merger ?? (() => 'nope'))(m);
    if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: usr(m).includes(C) ? C_FIXED : (usr(m).split('[이을 문단]\n')[1]?.split('\n\n[사실 카드]')[0] ?? '') });
    if (sys(m).includes('절 단위 편집')) return (o.edit ?? echoEdit)(m);
    if (sys(m).includes('재진술 검수자')) return (o.judge ?? (() => JSON.stringify({ results: [] })))(m);
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    return undefined;
  });
}
/** 쌍 판정 모킹: 지워질 쪽(B: 뒤 문장) 텍스트가 prefix로 시작하는 쌍에 action, 나머지 keep */
const judgeFor = (prefix: string, action: string) => (m: any) => {
  const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
  return JSON.stringify({ results: lines.map((l) => ({ id: Number(l[1]), action: l[3].startsWith(prefix) ? action : 'keep' })) });
};
const flat = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));
const run = (d: Draft, l: ReturnType<typeof llm>) => verifyDraft(bundle(), d, persona, { llm: l, style: null });
/** 뒤 문장 삭제가 지시어 시작 문장을 남기지 않는 변형(C 없음) */
const noC = () => { const d = draft(); d.sections[1].paragraphs = [[S(LEAD), S(A, ['S1'])], [{ text: CMD, cardIds: [], code: true }], [S(B, ['S1']), S(INVITE)]]; return d; };

describe('설치 절 재진술(명령 줄 앞뒤)', () => {
  it('편집 프롬프트가 건너편 앞 문장과의 재진술 후보를 명시한다(뒤 구간에만)', async () => {
    const l = llm({ judge: judgeFor('해당 명령어', 'keep') });
    await run(noC(), l);
    const edits = l.calls.filter((c) => sys(c.messages).includes('절 단위 편집')).map((c) => usr(c.messages));
    const later = edits.find((u) => u.includes(B))!;
    expect(later).toContain('재진술 후보');
    expect(later).toContain(A); // 명령 줄 건너편 앞 문장이 참고로 주어진다
    expect(edits.find((u) => u.includes(LEAD)) ?? '').not.toContain('재진술 후보');
  });

  it('swap된 쌍(명령 줄 앞 A · 뒤 B · 그 뒤 "이 과정에서…" C, 실측 구조): 지워질 쪽인 앞 구간 A에 건너편 B를 참고로 한 힌트가 실리고 뒤 구간에는 실리지 않는다', async () => {
    const l = llm({ judge: judgeFor('curl 명령어', 'keep') });
    await run(draft(), l);
    const edits = l.calls.filter((c) => sys(c.messages).includes('절 단위 편집')).map((c) => usr(c.messages));
    const first = edits.find((u) => u.includes(LEAD))!;
    expect(first).toContain('재진술 후보');
    expect(first).toContain(B); // 건너편(뒤 구간) 문장이 참고로
    expect(first).toContain('2번'); // A는 앞 구간의 2번째 문장
    const second = edits.find((u) => u.includes(C))!;
    expect(second).not.toContain('재진술 후보');
  });

  it('편집이 unchanged여도 쌍 판정이 delete면 뒤 문장이 지워지고 로그인 수단은 남는다', async () => {
    const r = await run(noC(), llm({ judge: judgeFor('해당 명령어', 'delete') }));
    expect(r.status).toBe('passed');
    const out = flat(r.draft);
    expect(out.filter((t) => t.includes('브라우저가 열리고'))).toHaveLength(1);
    expect(out).toContain(A); // Google, GitHub, Apple 로그인 수단
    expect(out).toContain(CMD);
    expect(out).not.toContain(B);
    expect(out).toContain(INVITE);
    const t = r.review.dedupTrace!;
    expect(t.sectionEdit!.find((x) => x.section === 2)?.status).toBe('unchanged');
    expect(t.restate).toMatchObject({ ran: true, candidates: 1 });
    expect(t.restate!.judged![0]).toMatchObject({ earlier: A, later: B, verdict: 'delete', outcome: 'deleted' });
  });

  it('뒤 문장을 지우면 "이 과정에서…"가 앞을 잃는 경우(실측 구조): 지워질 쪽이 앞 문장이 되어 합쳐진 문장이 뒤에 남고 코딩 에이전트 설정 문장은 그대로', async () => {
    const l = llm({ judge: judgeFor('curl 명령어', 'merge'), merger: () => JSON.stringify({ action: 'rewrite', text: `${MERGED} [S1]` }) });
    const r = await run(draft(), l);
    expect(r.status).toBe('passed');
    const out = flat(r.draft);
    expect(out.filter((t) => t.includes('브라우저가 열리고'))).toHaveLength(1);
    expect(out).toContain(CMD);
    expect(out).toContain(C); // 문맥 이음 없이 원문장 그대로
    expect(out).toContain(INVITE);
    expect(r.review.repairs ?? []).toEqual([]);
    expect(out.indexOf(CMD)).toBeLessThan(out.indexOf(MERGED)); // 병합문은 명령 줄 뒤(남는 쪽 자리)
    expect(r.review.dedupTrace!.restate!.judged![0]).toMatchObject({ earlier: B, later: A });
  });

  it('keep 판정이면 두 문장 모두 유지', async () => {
    const r = await run(draft(), llm({ judge: judgeFor('curl 명령어', 'keep') }));
    expect(flat(r.draft)).toEqual(expect.arrayContaining([A, B, C]));
  });

  it('merge 판정: 병합문이 원 문장 정보(Apple 등)를 빠뜨리면 거절되고 원 문장 유지', async () => {
    const l = llm({ judge: judgeFor('curl 명령어', 'merge'), merger: () => JSON.stringify({ action: 'rewrite', text: 'curl 명령어를 실행하면 브라우저가 열리고 네트워크가 생성됩니다. [S1]' }) });
    const r = await run(draft(), l);
    expect(flat(r.draft)).toEqual(expect.arrayContaining([A, B]));
    expect(r.review.dedupTrace!.merges.some((x) => x.stage === 'section' && x.result === 'rejected')).toBe(true);
  });

  it('근거 표식이 있는 뒤 문장이 앞 문장에 없는 표식을 가지면 삭제 대신 병합으로 바뀐다(표식 소실 방지)', async () => {
    const d = noC();
    d.sections[1].paragraphs[2][0] = S(B, ['S2']); // B의 표식 [S2]는 A에 없다
    const l = llm({ judge: judgeFor('해당 명령어', 'delete'), merger: () => 'nope' });
    const r = await run(d, l);
    expect(flat(r.draft)).toEqual(expect.arrayContaining([A, B])); // 삭제되지 않았다(병합은 응답 불가로 거절)
  });

  it('후보가 없으면(다른 사실만) 쌍 판정 호출이 0회', async () => {
    const d = draft();
    d.sections[1].paragraphs = [[S(LEAD), S(OTHER1)], [{ text: CMD, cardIds: [], code: true }], [S(C), S(INVITE)]];
    const l = llm({ judge: judgeFor('해당 명령어', 'delete') });
    const r = await run(d, l);
    expect(r.review.dedupTrace!.restate).toMatchObject({ candidates: 0 });
    expect(flat(r.draft)).toEqual(expect.arrayContaining([LEAD, OTHER1, INVITE]));
  });

  it('쌍 판정 LLM 오류는 글을 폐기하지 않고 원본을 유지한다', async () => {
    const r = await run(noC(), llm({ judge: () => { throw new Error('boom'); } }));
    expect(r.status).toBe('passed');
    expect(flat(r.draft)).toEqual(expect.arrayContaining([A, B]));
    expect(r.review.dedupTrace!.restate!.note).toContain('쌍 판정 실패');
  });
});

const ON = '메시지는 상대가 온라인일 때 바로 전달되고 보낸 사람은 전달 상태를 확인합니다.';
const OFF = '상대가 오프라인일 때도 메시지는 바로 전달되고 보낸 쪽은 전달 상태를 확인할 수 있습니다.';
const MANAGE = '릴레이 서버는 에이전트 사이의 P2P 연결을 관리합니다.';
const RELAY = '에이전트 사이의 P2P 연결을 릴레이 서버가 중계해 주기 때문에 방화벽 뒤에서도 연결이 이어집니다.';

describe('delete 판정의 내용어 손실 방지', () => {
  it('contentWordsLost: 온라인/오프라인·관리/중계는 손실, "해당 명령어 실행 시"는 손실 아님', () => {
    expect(contentWordsLost(OFF, ON)).toContain('오프라인');
    expect(contentWordsLost(RELAY, MANAGE).some((w) => w.startsWith('중계'))).toBe(true);
    expect(contentWordsLost(B, A)).toEqual([]);
  });

  for (const t of [ON, OFF, MANAGE, RELAY]) QUOTES[t] = QUOTES[DEF];
  const twoSec = (x: string, y: string): Draft => ({
    title: 'Reason Network를 읽다가',
    sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
      { role: 'concept', factIds: ['F1'], paragraphs: [[S(x, ['S1']), S(y, ['S1'])], [S(OTHER1)], [{ text: CMD, cardIds: [], code: true }]] },
      { role: 'opinion', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
    ],
  });
  for (const [x, y] of [[ON, OFF], [MANAGE, RELAY]]) {
    it(`delete 판정이어도 두 문장이 모두 남거나 재평가를 통과한 병합만 남는다: ${y.slice(0, 14)}`, async () => {
      expect(sectionRestatementCandidates(twoSec(x, y))).toHaveLength(1);
      const r = await run(twoSec(x, y), llm({ judge: judgeFor(y.slice(0, 6), 'delete'), merger: () => 'nope' }));
      const out = flat(r.draft);
      expect(out).toContain(x);
      expect(out).toContain(y); // 병합 불가 → 둘 다 유지
    });
  }
});

describe('예산 가드: 후보 수 기반 예상 호출 수', () => {
  it('estimateRestateCalls: 후보 0이면 0, 후보가 늘면 커진다', () => {
    expect(estimateRestateCalls(0, 30)).toBe(0);
    expect(estimateRestateCalls(10, 30)).toBeGreaterThan(estimateRestateCalls(1, 30));
  });
  const pairsDraft = (): Draft => ({
    title: 'Reason Network를 읽다가',
    sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
      { role: 'concept', factIds: ['F1'], paragraphs: [[S(ON, ['S1']), S(OFF, ['S1'])]] },
      { role: 'concept', factIds: ['F1'], paragraphs: [[S(MANAGE, ['S1']), S(RELAY, ['S1'])], [S(OTHER1)]] },
      { role: 'tradeoff', factIds: ['F1'], paragraphs: [[S(OPINION)]] },
      { role: 'opinion', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
      { factIds: ['F3'], paragraphs: [[S(BLOG_FACT, ['S2'])]] },
    ],
  });
  // 편집 패스(절 루프)는 예산이 넉넉하고, 쌍 판정 단계 때만 부족한 상황
  const budgetRun = async (restateLeft: number) => {
    const l = llm({ judge: judgeFor('없는 접두어', 'delete'), merger: () => 'nope' });
    const afterEdit = () => l.calls.some((c) => sys(c.messages).includes('절 단위 편집'));
    const r = await verifyDraft(bundle(), pairsDraft(), persona, { llm: l, style: null, callsLeft: () => (afterEdit() ? restateLeft : 100) });
    const judgeCalls = l.calls.filter((c) => sys(c.messages).includes('재진술 검수자'));
    const nPairs = judgeCalls.reduce((n, c) => n + [...usr(c.messages).matchAll(/^\d+\.\nA: /gm)].length, 0);
    return { r, nPairs };
  };
  it('예산이 넉넉하면 후보를 모두 판정한다', async () => {
    const { r, nPairs } = await budgetRun(100);
    expect(r.status).toBe('passed');
    expect(r.review.dedupTrace!.restate!.candidates).toBe(2);
    expect(nPairs).toBe(2);
  });
  it('남은 예산이 예상 호출 수보다 적으면 유사도 높은 후보부터 잘라 처리한다(글은 계속 통과)', async () => {
    const n = 12; // 문장 수 상한 근처(추정은 문장 수에 따라 달라지므로 1개 분량 이상 2개 분량 미만의 값을 찾는다)
    let left = 0;
    for (let k = 1; k < 60; k++) if (estimateRestateCalls(1, n) <= k) { left = k; break; }
    const { r, nPairs } = await budgetRun(left);
    expect(r.status).toBe('passed');
    expect(nPairs).toBe(1);
    expect(r.review.dedupTrace!.restate!.judged![0].earlier).toBe(MANAGE); // 유사도(포함도) 높은 쌍이 남는다
    expect(r.review.dedupTrace!.restate!.note ?? '').toMatch(/예산/);
  });
  it('예산이 거의 없으면 판정을 생략하고 중단하지 않는다', async () => {
    const { r, nPairs } = await budgetRun(2);
    expect(r.status).toBe('passed');
    expect(nPairs).toBe(0);
    expect(r.review.dedupTrace!.restate!.note).toContain('예산 부족');
  });
});
