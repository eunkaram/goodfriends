/**
 * ai-social-voice-fixes: 실제 초안(draft-1795253083830-nvct1p)에서 남은 문제의 회귀 테스트 (LLM·네트워크 모킹)
 * 1) 수정·이음이 붙인 조건 연결어("이 경우") 2) 같은 사실 3번 반복 3) 명령이 빠진 예고 문장 4) 짧게 끊긴 문단 5) 정의 문장 프롬프트
 */
import { describe, it, expect } from 'vitest';
import {
  addedConnectives, isNearDuplicate, buildFactBundles, claimsDiffer, isCommandAnnouncement, mergeShortParagraphs, polishDraft, quotesEquivalent,
  removeDanglingAnnouncements,
} from './quality.js';
import { buildReviewerPrompts, commandViolations, verifyDraft } from './verify.js';
import { extractCommandCandidates, readmeToPlainText } from './readme.js';
import { validateCards } from './facts.js';
import { buildComposeSystemPrompt } from './compose.js';
import { getBlogStyle } from '../personas/blog-styles.js';
import { buildCardRefs, splitLongParagraphs, type Draft, type DraftSentence } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';
import type { Outline } from './outline.js';

const S = (text: string, cardIds: string[] = [], extra: Partial<DraftSentence> = {}): DraftSentence => ({ text, cardIds, ...extra });
const texts = (d: Draft) => d.sections.map((sec) => sec.paragraphs.map((p) => p.map((s) => s.text)));
const flat = (d: Draft) => d.sections.flatMap((sec) => sec.paragraphs.flat()).map((s) => s.text);

// ── 공용: README 카드를 가진 번들 ────────────────────────────────────

const RELAY_Q = 'your team runs its own relay (reason-network relay ): then your computers contact nothing else, n0 included. Only team members can connect, and a computer can only speak for its own person.';
const DAEMON_Q = "Each computer runs a small daemon. Teammates' computers connect directly (on the same Wi-Fi, or across the internet with iroh); if that fails, traffic goes through a relay that only sees encrypted bytes.";
const WIN_Q = 'Windows, in PowerShell: irm https://reasonmachines.com/network/install.ps1 | iex';
const WIN_CMD = 'irm https://reasonmachines.com/network/install.ps1 | iex';

function readmeBundle(): ResearchBundle {
  const b = makeBundle();
  b.sources[0].text = `${RELAY_Q}\n${DAEMON_Q}\n${WIN_Q}\nOllama v0.12.3 was released on November 4, 2026.`;
  b.facts[0] = { ...b.facts[0], claim: '팀이 자체 릴레이를 운영하면 컴퓨터는 릴레이 외 다른 곳과 연결되지 않는다', quote: RELAY_Q };
  b.facts[1] = { ...b.facts[1], claim: '각 컴퓨터에는 데몬이 실행되고 직접 연결이 실패하면 릴레이를 거친다', quote: DAEMON_Q };
  // F3은 다른 도메인의 논문 카드(그대로), F4가 Windows 명령 카드
  b.facts.push({ claim: 'Windows는 PowerShell 명령으로 설치한다', quote: WIN_Q, url: 'https://a.example/post', sourceTitle: 'Ollama release', publishedAt: '2026-11-04' });
  return b;
}

interface Judge {
  /** 문장 텍스트 → verdict·connectiveSupported 등 덮어쓰기. 프롬프트의 대비 표시는 텍스트에서 걷어낸다. */
  review?: (text: string, line: string) => Record<string, unknown>;
  fixer?: (m: any) => string;
  repairer?: (m: any, paragraph: string) => string;
}
function llmWith(j: Judge = {}) {
  return mockLlm((m) => {
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3, 4].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\](.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => {
        const text = l[3].replace(/^ \[카드 여러 장을 엮은 문장[^\]]*\]/, '').replace(/^ \[수정·이음으로 바뀐 문장[^\]]*\]/, '').trim();
        return { i: Number(l[1]), sentence: text, cardIds: [], factual: true, noNewClaim: true, verdict: 'supported', note: 'n', ...(j.review?.(text, l[3]) ?? {}) };
      }) });
    }
    if (sys(m).includes('고치는 중')) return (j.fixer ?? (() => JSON.stringify({ action: 'delete' })))(m);
    if (sys(m).includes('이어 쓰는 중')) {
      const para = usr(m).split('[이을 문단]\n')[1]?.split('\n\n[사실 카드]')[0] ?? '';
      return (j.repairer ?? ((_m, p) => JSON.stringify({ action: 'rewrite', text: p })))(m, para);
    }
    return undefined;
  });
}

const GOOD = S('논문은 새 방법이 MMLU에서 개선됐다고 보고한다.', ['F3']);
const OTHER = S('논문 쪽 수치는 더 확인이 필요하다.', ['F3']);
const RELAY_S = S('팀이 자체 릴레이를 운영하면 컴퓨터는 릴레이 외 다른 곳과 연결되지 않는다.', ['F1']);
const TEAM_S = S('팀원만 연결할 수 있으며, 각 컴퓨터는 자신의 사용자만 대변할 수 있다.', ['F1']);
const BAD_TEAM = '이 경우 팀원만 연결할 수 있으며, 각 컴퓨터는 자신의 사용자만 대변할 수 있다.';

function draftOf(sections: DraftSentence[][][], title = 'Reason Network를 읽다가 걸린 것'): Draft {
  return { title, sections: sections.map((paragraphs) => ({ factIds: ['F1', 'F2', 'F3', 'F4'], paragraphs })) };
}

// ── 1) 연결어 ────────────────────────────────────────────────────────

describe('요구사항 1: 수정·이음이 붙인 조건·인과 연결어', () => {
  it('addedConnectives: 원래 문장에 없던 연결어만 잡는다', () => {
    expect(addedConnectives(TEAM_S.text, BAD_TEAM)).toEqual(['이 경우']);
    expect(addedConnectives('이 경우 팀원만 연결할 수 있다.', BAD_TEAM)).toEqual([]);
    expect(addedConnectives('가', '그래서 이때 따라서 그 결과 덕분에 비용 때문에')).toEqual(['이때', '그 결과', '따라서', '그래서', '덕분에', '때문에']);
  });
  it('연결어+조사 변형(이 경우에는/이때는/그 결과로/이런 경우)도 새 연결어로 감지한다', () => {
    for (const [t, n] of [['이 경우에는 팀원만 연결할 수 있습니다.', '이 경우'], ['이때는 각 컴퓨터가 자기 사용자만 대변합니다.', '이때'], ['그 결과로 트래픽은 릴레이를 거칩니다.', '그 결과'], ['이런 경우 팀원만 연결할 수 있습니다.', '이 경우']]) {
      expect(addedConnectives('팀원만 연결할 수 있습니다.', t), t).toEqual([n]);
    }
  });
  it('수정 프롬프트·compose 프롬프트·리뷰어 프롬프트가 연결어 추가를 금지·확인시킨다', async () => {
    const llm = llmWith({
      review: (t) => (t === TEAM_S.text ? { verdict: 'unsupported' } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: `${BAD_TEAM} [F1]` }),
    });
    await verifyDraft(readmeBundle(), draftOf([[[GOOD, RELAY_S, TEAM_S]], [[OTHER]]]), persona, { llm, style: null });
    const fixCall = llm.calls.find((c) => sys(c.messages).includes('고치는 중'))!;
    expect(sys(fixCall.messages)).toContain('"이 경우", "이때", "그 결과", "따라서", "그래서", "덕분에"');
    const compose = buildComposeSystemPrompt(persona, getBlogStyle('gf-agents'), { title: 't', angle: 'a', lengthHint: 'medium', sections: [{ heading: 'h', role: 'intro', size: 'long', purpose: 'p', factIds: ['F1'] }] } as Outline);
    expect(compose).toContain('이 경우/이때/그 결과/따라서/그래서/덕분에/~때문에');
    const { system } = buildReviewerPrompts([{ kind: 'sentence', text: BAD_TEAM, cardIds: ['F1'] }], buildCardRefs(readmeBundle()), '2026-11-21');
    expect(system).toContain('Only team members can connect');
  });
  it('실제 사례(수정 경로): 수정문이 "이 경우에는"을 붙이면 조사만 남기지 않고, 원래 문장도 위반이었으므로 그 문장만 삭제한다', async () => {
    const withParticle = BAD_TEAM.replace('이 경우', '이 경우에는');
    const llm = llmWith({
      // 1라운드: 대상 문장이 다른 사유로 위반 → 수정. 2라운드: 직접 일치로 보지만 connectiveSupported는 주지 않는다(실제 리뷰어처럼)
      review: (t) => (t === TEAM_S.text ? { verdict: 'unsupported' } : t === withParticle ? { verdict: 'supported', note: 'F1 직접 일치' } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: `${withParticle} [F1]` }),
    });
    const r = await verifyDraft(readmeBundle(), draftOf([[[GOOD, RELAY_S, TEAM_S]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    const all = flat(r.draft).join(' ');
    expect(all).not.toContain('이 경우');
    expect(all).not.toMatch(/(^|\s)에는 /); // 조사만 남은 비문 없음
    expect(all).not.toContain('팀원만 연결');
    expect(flat(r.draft)).toContain(RELAY_S.text);
    // 2라운드 리뷰어 입력에는 원래 문장 vs 고친 문장 대비가 있다
    const reviews = llm.calls.filter((c) => sys(c.messages).includes('팩트체크 리뷰어')).map((c) => usr(c.messages));
    expect(reviews.some((u) => u.includes(`원래 문장: "${TEAM_S.text}"`) && u.includes('새로 붙은 연결어: 이 경우') && u.includes('connectiveSupported'))).toBe(true);
    expect(r.review.fixes.some((f) => f.before === withParticle && f.after === null && f.reasons[0].startsWith('새 연결어 추가'))).toBe(true);
    expect(JSON.stringify(r.draft)).not.toContain('"connective"');
  });
  it('리뷰어가 원문이 그 관계를 직접 말한다고 확인하면(connectiveSupported=true) 연결어를 유지한다', async () => {
    const llm = llmWith({
      review: (t) => (t === TEAM_S.text ? { verdict: 'unsupported' } : t === BAD_TEAM ? { verdict: 'supported', connectiveSupported: true } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: `${BAD_TEAM} [F1]` }),
    });
    const r = await verifyDraft(readmeBundle(), draftOf([[[GOOD, RELAY_S, TEAM_S]], [[OTHER]]]), persona, { llm, style: null });
    expect(flat(r.draft)).toContain(BAD_TEAM);
  });
  it('걷어낼 수 없는 연결어("때문에")가 새로 붙으면 그 문장은 삭제', async () => {
    const withBecause = '릴레이가 있기 때문에 팀원만 연결할 수 있으며, 각 컴퓨터는 자신의 사용자만 대변할 수 있다.';
    const llm = llmWith({
      review: (t) => (t === TEAM_S.text ? { verdict: 'unsupported' } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: `${withBecause} [F1]` }),
    });
    const r = await verifyDraft(readmeBundle(), draftOf([[[GOOD, RELAY_S, TEAM_S]], [[OTHER]]]), persona, { llm, style: null });
    expect(flat(r.draft).join(' ')).not.toContain('때문에');
    expect(flat(r.draft).join(' ')).not.toContain('팀원만 연결');
  });
  const dangling = S('이 구조는 팀원만 연결할 수 있으며, 각 컴퓨터는 자신의 사용자만 대변할 수 있다.', ['F1']);
  const gone = S('릴레이 운영 방식은 사실 근거가 없는 평가다.', ['F2']);
  it('실제 사례(이음 경로): 이음 결과의 연결어 문장은 문단 안의 원래 문장으로 복원하고 문단은 유지한다', async () => {
    const llm = llmWith({
      review: (t) => (t === gone.text ? { verdict: 'unsupported' } : {}),
      repairer: () => JSON.stringify({ action: 'rewrite', text: '팀원만 연결할 수 있으며, 이 경우에는 각 컴퓨터는 자신의 사용자만 대변할 수 있다. [F1]' }),
    });
    const r = await verifyDraft(readmeBundle(), draftOf([[[GOOD, RELAY_S], [TEAM_S, gone, S('이 구조는 모든 연결을 하나의 창구로 모아 줍니다.', ['F1'])]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.repairs?.length).toBe(1);
    expect(r.review.repairs![0].after).toEqual([TEAM_S.text]);
    expect(flat(r.draft)).toContain(TEAM_S.text);
    expect(flat(r.draft).join(' ')).not.toContain('이 경우');
    const repairCall = llm.calls.find((c) => sys(c.messages).includes('이어 쓰는 중'))!;
    expect(sys(repairCall.messages)).toContain('"이 경우", "이때", "그 결과", "따라서", "그래서", "덕분에"');
  });
  it('이음 결과에 되돌릴 원래 문장이 없으면 그 문장만 삭제하고 문단의 나머지는 살린다(문단 전체 삭제 아님)', async () => {
    const keep = '릴레이는 팀이 직접 운영할 수도 있다.';
    const llm = llmWith({
      review: (t) => (t === gone.text ? { verdict: 'unsupported' } : {}),
      repairer: () => JSON.stringify({ action: 'rewrite', text: `릴레이가 있기 때문에 팀원만 연결할 수 있다. [F1] ${keep} [F1]` }),
    });
    const r = await verifyDraft(readmeBundle(), draftOf([[[GOOD, RELAY_S], [gone, dangling]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.repairs![0].after).toEqual([keep]);
    expect(flat(r.draft).join(' ')).not.toContain('때문에');
    expect(flat(r.draft)).toContain(keep);
  });
});

// ── 2) 같은 사실 반복 ────────────────────────────────────────────────

describe('요구사항 2: 같은 사실("직접 연결 실패 시 암호화된 릴레이") 반복', () => {
  // 실제 초안의 연결·암호화 섹션 문장(어순·문단이 다름)
  const A = S('각 컴퓨터에는 작은 데몬이 실행되며, 직접 연결이 실패할 경우 암호화된 릴레이를 통해 트래픽이 전달되는 구조로 이해했습니다.', ['F1']);
  const B = S('직접 경로 설정이 불가능할 경우, 트래픽은 암호화된 바이트만 볼 수 있는 릴레이를 통해 전달됩니다.', ['F2', 'F1']);
  const C = S('직접 연결이 실패하면 암호화된 바이트만 보이는 릴레이를 통해 트래픽이 전달됩니다.', ['F2']);
  const OTHERS = [
    S('연결 방식의 핵심은 피어 투 피어(peer-to-peer) 통신에 있습니다.', ['F4']),
    S('전송 계층은 QUIC 기반의 피어 투 피어 네트워킹을 사용하며, 암호화된 릴레이 폴백을 제공합니다.', ['F5']),
    RELAY_S,
    TEAM_S,
    S('오프라인 상태인 사용자에게 보낸 메시지는 대기하다가, 사용자가 온라인으로 돌아왔을 때 전달됩니다.', ['F6']),
  ];
  const sectionDraft = (): Draft => ({
    title: 'T',
    sections: [{ factIds: ['F1', 'F2', 'F4', 'F5', 'F6'], paragraphs: [[OTHERS[0], A, OTHERS[1]], [B, OTHERS[2]], [OTHERS[3], OTHERS[4], C]] }],
  });

  it('가능↔불가능 대립은 다른 주장, 양쪽이 같은 조건이면 같은 주장(QA #3)', () => {
    expect(claimsDiffer('설치가 불가능한 경우가 많습니다.', '설치가 가능한 경우가 많습니다.')).toBe(true);
    expect(isNearDuplicate('설치가 불가능한 경우가 많습니다.', '설치가 가능한 경우가 많습니다.')).toBe(false);
    expect(claimsDiffer('직접 경로 설정이 불가능할 경우 릴레이를 씁니다.', '직접 경로를 만들기 불가능한 경우 릴레이를 씁니다.')).toBe(false);
  });
  it('원인 확인: 지난 회차 병합이 놓친 이유는 "불가능할 경우"를 부정으로 센 숫자·부정 가드(claimsDiffer)', () => {
    expect(claimsDiffer(A.text, B.text)).toBe(false);
    expect(claimsDiffer(B.text, C.text)).toBe(false);
    // 조건절이 아닌 진짜 부정은 여전히 다른 주장
    expect(claimsDiffer('릴레이는 폴백이 불가능하다.', '릴레이는 폴백이다.')).toBe(true);
  });
  it('실제 문장 세 개(같은 섹션·다른 문단)가 하나로 줄고 첫 문장이 남는다', () => {
    const r = polishDraft(sectionDraft());
    expect(flat(r.draft)).toContain(A.text);
    expect(flat(r.draft)).not.toContain(B.text);
    expect(flat(r.draft)).not.toContain(C.text);
    expect(r.report.mergedDuplicates.length).toBeGreaterThanOrEqual(2);
  });
  it('같은 원문 문장에서 나온 카드(F7·F8)는 한 사실 묶음 — 카드 id가 달라도 섹션을 넘어 뒤 문장만 지운다', () => {
    const q1 = "Each computer runs a small daemon. Teammates' computers connect directly; if that fails, traffic goes through a relay that only sees encrypted bytes.";
    const q2 = "Each computer runs a small daemon.  Teammates' computers connect directly; if that fails, traffic goes through a relay that only sees encrypted bytes. ";
    expect(quotesEquivalent(q1, q2)).toBe(true);
    const bundleOf = buildFactBundles(new Map([['F7', q1], ['F8', q2], ['F9', 'Messages to someone offline wait and go out when they are back.']]));
    expect(bundleOf('F7')).toBe(bundleOf('F8'));
    expect(bundleOf('F9')).not.toBe(bundleOf('F7'));
    const first = S(A.text, ['F7']);
    const later = S(C.text, ['F8']);
    const mkDraft = (): Draft => ({ title: 'T', sections: [{ factIds: ['F7'], paragraphs: [[first]] }, { factIds: ['F8'], paragraphs: [[S('오프라인 메시지는 돌아올 때까지 대기합니다.', ['F9'])], [later]] }] });
    expect(flat(polishDraft(mkDraft()).draft)).toContain(C.text); // 묶음 없이는(카드 id 불일치) 못 잡는다
    const r = polishDraft(mkDraft(), { bundleOf });
    expect(flat(r.draft)).toContain(A.text);
    expect(flat(r.draft)).not.toContain(C.text);
    expect(texts(r.draft)[0][0]).toEqual([A.text]); // 앞 문장은 그대로
  });
  it('섹션을 넘는 병합(QA #2): 뒤 문장에만 있는 사실이 있으면 둘 다 유지, 없으면 뒤 문장을 지우고 카드를 승계하며 기록한다', () => {
    const general = S('각 컴퓨터에는 작은 데몬이 실행됩니다.', ['F1']);
    const specific = S('각 컴퓨터에는 작은 데몬이 실행되며, 직접 연결이 실패하면 암호화된 릴레이를 거칩니다.', ['F2']);
    const mk = (a: DraftSentence, b: DraftSentence): Draft => ({ title: 'T', sections: [{ factIds: ['F1'], paragraphs: [[S(a.text, a.cardIds)]] }, { factIds: ['F2'], paragraphs: [[S(b.text, b.cardIds)]] }] });
    const bundleOf = () => 'X';
    const r1 = polishDraft(mk(general, specific), { bundleOf });
    expect(flat(r1.draft)).toEqual([general.text, specific.text]); // 추가 절이 있어 둘 다 유지(정보 손실 없음)
    const r2 = polishDraft(mk(specific, general), { bundleOf });
    expect(flat(r2.draft)).toEqual([specific.text]); // 뒤 문장이 부분집합 → 지움
    expect(r2.draft.sections[0].paragraphs[0][0].cardIds).toEqual(['F2', 'F1']); // 지운 문장의 카드 승계
    expect(r2.report.mergedDuplicates).toEqual([{ removed: general.text, keptSimilarTo: specific.text, scope: 'article' }]);
    // 뒤 문장에 새 숫자·영문 이름이 있으면 유지
    const withNum = S('각 컴퓨터에는 작은 데몬이 실행되며 포트는 8080을 씁니다.', ['F2']);
    expect(flat(polishDraft(mk(general, withNum), { bundleOf }).draft)).toHaveLength(2);
  });
  it('verifyDraft 통과 초안에서도 3중복이 1개로 줄어든다(최종 다듬기 + 리뷰 문장 동기화)', async () => {
    const r = await verifyDraft(readmeBundle(), { title: 'Reason Network를 읽다가 걸린 것', sections: [
      // 실제 초안처럼 같은 섹션에 다른 사실 문장도 함께 있다(문형 어휘 판정이 3중복만으로 흔들리지 않게)
      { factIds: ['F1', 'F2', 'F3', 'F4'], paragraphs: [[GOOD, S('연결 방식의 핵심은 피어 투 피어 통신에 있습니다.', ['F2']), S(A.text, ['F2'])], [S(B.text, ['F1', 'F2']), RELAY_S], [TEAM_S, S('오프라인 상태인 사용자에게 보낸 메시지는 대기하다가, 사용자가 온라인으로 돌아왔을 때 전달됩니다.', ['F2']), S(C.text, ['F1'])]] },
      { factIds: ['F3'], paragraphs: [[OTHER]] },
    ] }, persona, { llm: llmWith(), style: null });
    expect(r.status).toBe('passed');
    expect(flat(r.draft).filter((t) => [A.text, B.text, C.text].includes(t))).toEqual([A.text]);
    expect(r.review.sentences.map((s) => s.sentence)).not.toContain(C.text);
  });
  it('오탐 방지: 한 카드를 근거로 한 서로 다른 사실 문장(실제 초안의 F6 네 문장)은 남긴다', () => {
    const f6 = ['메시지는 최대 10개의 텍스트 파일을 포함할 수 있습니다.', '각 파일은 256 KB, 총합은 512 KB의 제한이 있습니다.', '수신 측의 엔진은 복사본을 ~/.reason/network/inbox에 저장합니다.', '저장된 파일은 실행 가능하지 않으며, 자동으로 열리지 않습니다.'];
    const d: Draft = { title: 'T', sections: [{ factIds: ['F6'], paragraphs: [f6.slice(0, 2).map((t) => S(t, ['F6'])), f6.slice(2).map((t) => S(t, ['F6']))] }] };
    expect(flat(polishDraft(d).draft)).toEqual(f6);
  });
  it('숫자·부정이 다른 문장은 같은 묶음이어도 예외로 남긴다', () => {
    const x = S('직접 연결이 실패하면 암호화된 릴레이를 통해 트래픽이 전달됩니다.', ['F1']);
    const y = S('직접 연결이 실패하면 암호화되지 않은 릴레이를 통해 트래픽이 전달되지 않습니다.', ['F1']);
    const d: Draft = { title: 'T', sections: [{ factIds: ['F1'], paragraphs: [[x]] }, { factIds: ['F1'], paragraphs: [[y]] }] };
    expect(flat(polishDraft(d).draft)).toHaveLength(2);
  });
  it('사실 카드 추출 단계: 같은 원문 문장을 근거로 한 중복 카드는 합친다(더 긴 quote를 남김)', () => {
    const offline = "Messages to someone offline wait and go out when they're back.";
    const text = `${DAEMON_Q} ${offline}`;
    const meta = { url: 'https://a.example/x', sourceTitle: 'T', publishedAt: null };
    const shortQ = "Teammates' computers connect directly (on the same Wi-Fi, or across the internet with iroh); if that fails, traffic goes through a relay that only sees encrypted bytes.";
    const cards = validateCards([
      { claim: '직접 연결이 실패하면 릴레이', quote: shortQ },
      { claim: '데몬과 릴레이', quote: DAEMON_Q },
      { claim: '같은 quote 다시', quote: `  ${DAEMON_Q}  ` },
      { claim: '오프라인 대기', quote: offline },
    ], text, meta);
    expect(cards.map((c) => c.quote)).toEqual([DAEMON_Q, offline]);
    expect(cards[0].claim).toBe('데몬과 릴레이');
  });
});

// ── 3) 빈 명령 안내 ──────────────────────────────────────────────────

describe('요구사항 3: 명령이 빠진 안내 문장', () => {
  const README_MD = [
    '- **Hosted assistants** (Grok Bot, Muse, ChatGPT, …): add the MCP server `https://mcp.reasonmachines.com/mcp`.',
    '- **Windows**, in PowerShell: `irm https://reasonmachines.com/network/install.ps1 | iex`',
    '',
    '```sh',
    "curl -fsSL https://reasonmachines.com/install.sh | bash -s -- network join '<link>'",
    '```',
  ].join('\n');

  it('원문 마크다운의 인라인 코드 스팬(여러 토큰)과 코드 블록 줄을 명령 후보로 뽑는다', () => {
    const c = extractCommandCandidates(README_MD);
    expect(c).toContain(WIN_CMD);
    expect(c).toContain("curl -fsSL https://reasonmachines.com/install.sh | bash -s -- network join '<link>'");
    expect(c).not.toContain('https://mcp.reasonmachines.com/mcp'); // 단일 토큰 스팬은 명령이 아니다
    const r = readmeToPlainText(README_MD, 'https://raw.githubusercontent.com/a/b/HEAD/');
    expect(r.text).toContain(WIN_Q); // 변환 뒤 텍스트에는 명령 경계가 사라진다("Windows, in PowerShell: irm …")
    expect(r.commands).toContain(WIN_CMD); // 그래서 변환 전에 후보를 따로 보존한다
  });
  it('후보와 완전 일치하면 허용, 부분 조각·덧붙임은 계속 거부', () => {
    const ev = [WIN_Q];
    // 플레인 변환된 증거(한 줄 전체가 "Windows, in PowerShell: …")만으로는 거부(이게 지난 회차의 증상)
    expect(commandViolations(`$ ${WIN_CMD}`, ev)).not.toEqual([]);
    // 변환 전에 뽑아 둔 후보를 주면 통과(공백 정규화)
    expect(commandViolations(`$ ${WIN_CMD}`, ev, [WIN_CMD])).toEqual([]);
    expect(commandViolations('$ irm  https://reasonmachines.com/network/install.ps1 | iex', ev, [WIN_CMD])).toEqual([]);
    // 마크다운 증거(백틱이 남은 텍스트)에서도 통과
    expect(commandViolations(`$ ${WIN_CMD}`, [README_MD])).toEqual([]);
    // 부분 조각·덧붙임·다른 대소문자·앞말이 붙은 줄은 거부
    for (const bad of ['$ irm https://reasonmachines.com/network/install.ps1', '$ iex', `$ ${WIN_CMD} && del *`, `$ ${WIN_CMD.replace('irm', 'IRM')}`]) {
      expect(commandViolations(bad, [README_MD, ...ev], [WIN_CMD]), bad).not.toEqual([]);
    }
  });
  it('명령 예고 문장 판별: 실제 초안의 문장 + 프롬프트 예시, 일반 설명은 아니다', () => {
    for (const t of ['Windows 환경에서는 PowerShell을 사용합니다.', 'PowerShell에서 실행하는 명령은 다음과 같습니다.', 'README에 적힌 설치 명령은 다음과 같습니다.', 'README에 적힌 설치 명령은 이렇습니다.', '아래 명령으로 설치합니다.']) expect(isCommandAnnouncement(t), t).toBe(true);
    for (const t of ['설치는 터미널에서 curl 명령어를 실행하여 수행할 수 있습니다.', '브라우저가 열린 뒤 Reason 무료 계정으로 로그인하면 네트워크 사용이 가능해집니다.', 'macOS에서는 알림을 한 번 허용해야 합니다.']) expect(isCommandAnnouncement(t), t).toBe(false);
  });
  it('removeDanglingAnnouncements: 다음에 명령 줄이 없으면 삭제, 있으면 유지', () => {
    const cmd = S(`$ ${WIN_CMD}`, ['F4'], { code: true });
    const win = S('Windows 환경에서는 PowerShell을 사용합니다.', ['F4']);
    const keep: Draft = { title: 'T', sections: [{ factIds: ['F3'], paragraphs: [[S('설치는 터미널에서 curl 명령어를 실행하여 수행할 수 있습니다.', ['F3'])], [win], [cmd]] }] };
    expect(removeDanglingAnnouncements(keep)).toEqual([]);
    const drop: Draft = { title: 'T', sections: [{ factIds: ['F3'], paragraphs: [[S('로그인하면 네트워크 사용이 가능해집니다.', ['F3'])], [win], [S('Google, GitHub, Apple 또는 이메일로 로그인할 수 있습니다.', ['F3'])]] }] };
    expect(removeDanglingAnnouncements(drop)).toEqual([win.text]);
    expect(flat(drop)).not.toContain(win.text);
    // 섹션 마지막 문장이 예고면(다음 줄 없음) 삭제
    const last: Draft = { title: 'T', sections: [{ factIds: ['F3'], paragraphs: [[S('설치 명령은 다음과 같습니다.', ['F3'])]] }, { factIds: ['F3'], paragraphs: [[cmd]] }] };
    expect(removeDanglingAnnouncements(last)).toHaveLength(1);
  });
  it('실제 사례(verifyDraft): 소스에 명령 후보가 있으면 Windows 명령 줄이 살아남는다', async () => {
    const b = readmeBundle();
    b.sources[0].commands = [WIN_CMD];
    const win = S('Windows 환경에서는 PowerShell을 사용합니다.', ['F4']);
    const cmd = S(`$ ${WIN_CMD}`, ['F4'], { code: true });
    const r = await verifyDraft(b, draftOf([[[GOOD], [win], [cmd]], [[OTHER]]]), persona, { llm: llmWith(), style: null });
    expect(r.status).toBe('passed');
    expect(flat(r.draft)).toEqual(expect.arrayContaining([win.text, `$ ${WIN_CMD}`]));
  });
  it('명령 줄이 거부돼 삭제되면(덧붙인 명령) 빈 예고 문장도 기계 검사로 함께 사라진다', async () => {
    const win = S('Windows 환경에서는 PowerShell을 사용합니다.', ['F4']);
    const cmd = S(`$ ${WIN_CMD} && del *`, ['F4'], { code: true });
    const r = await verifyDraft(readmeBundle(), draftOf([[[GOOD], [win], [cmd]], [[OTHER]]]), persona, { llm: llmWith(), style: null });
    expect(flat(r.draft).join('\n')).not.toContain('PowerShell을 사용합니다');
    expect(flat(r.draft).join('\n')).not.toContain('del *');
    expect(r.review.polish?.removedAnnouncements).toEqual([win.text]);
  });
});

// ── 4) 짧은 문단 합치기 ──────────────────────────────────────────────

describe('요구사항 4: 짧게 끊긴 문단', () => {
  const mk = (n: number, id = 'F1') => Array.from({ length: n }, (_, i) => S(`문장 ${id}-${i}이다.`, [id]));
  const sizes = (paras: DraftSentence[][]) => paras.map((p) => p.length);

  it('짧은 문단(각 2문장 이하) 3개 이상 연속이면 문장 변경 없이 2~4문장 문단으로 묶는다(실제 초안의 설치 섹션 2·1·2·2 구조)', () => {
    const paras = [mk(2, 'A'), mk(1, 'B'), mk(2, 'C'), mk(2, 'D')];
    const out = mergeShortParagraphs(paras);
    expect(sizes(out)).toEqual([3, 4]);
    expect(out.flat().map((s) => s.text)).toEqual(paras.flat().map((s) => s.text)); // 문장·순서 불변
    expect(sizes(mergeShortParagraphs([mk(1), mk(1), mk(1)]))).toEqual([3]);
    expect(sizes(mergeShortParagraphs(Array.from({ length: 7 }, () => mk(1))))).toEqual([3, 4]);
  });
  it('2개 이하 연속은 그대로, 명령 줄 문단·3문장 이상 문단은 경계가 되어 합쳐지지 않는다', () => {
    expect(sizes(mergeShortParagraphs([mk(1), mk(1)]))).toEqual([1, 1]);
    const code = [S('$ npm i', ['F1'], { code: true })];
    expect(sizes(mergeShortParagraphs([mk(1), mk(1), code, mk(1), mk(1)]))).toEqual([1, 1, 1, 1, 1]);
    expect(sizes(mergeShortParagraphs([mk(1), mk(3), mk(1), mk(1), mk(1)]))).toEqual([1, 3, 3]);
  });
  it('4문장 상한 유지: 어떤 입력에서도 합친 문단은 4문장 이하', () => {
    for (let n = 3; n <= 12; n++) {
      const out = mergeShortParagraphs(Array.from({ length: n }, (_, i) => mk(1 + (i % 2), `P${i}`)));
      expect(Math.max(...sizes(out)), `n=${n}`).toBeLessThanOrEqual(4);
    }
  });
  it('polishDraft는 mergeShortParagraphs 옵션일 때만 합치고 기록한다', () => {
    const d: Draft = { title: 'T', sections: [{ factIds: ['F1'], paragraphs: [mk(1, 'A'), mk(2, 'B'), mk(1, 'C'), mk(2, 'D')] }] };
    expect(sizes(polishDraft(d).draft.sections[0].paragraphs)).toEqual([1, 2, 1, 2]);
    const r = polishDraft(d, { mergeShortParagraphs: true });
    expect(sizes(r.draft.sections[0].paragraphs)).toEqual([3, 3]);
    expect(r.report.mergedParagraphs).toBe(2);
  });
  it('QA 회차 2 낮음 #2: 수정 경로(splice) 뒤 5문장이 된 문단도 상한 적용', async () => {
    const target = S('설정 파일의 구조를 이야기한다.', ['F2']);
    const llm = llmWith({
      review: (t) => (t === target.text ? { verdict: 'unsupported' } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: '첫째 줄 설명이다. [F2] 둘째 줄 설명이다. [F2] 셋째 줄 설명이다. [F2]' }),
    });
    const r = await verifyDraft(readmeBundle(), draftOf([[[GOOD, S('문서 이야기를 이어 간다.', ['F2']), target], [S('다른 이야기를 이어 간다.', ['F2'])]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    for (const sec of r.draft.sections) for (const p of sec.paragraphs) expect(p.length).toBeLessThanOrEqual(4);
    expect(flat(r.draft)).toContain('셋째 줄 설명이다.');
    expect(r.review.fixes.length).toBeGreaterThan(0);
    // splitLongParagraphs 자체도 5문장을 3+2로 나눈다
    expect(sizes(splitLongParagraphs([mk(5)]))).toEqual([3, 2]);
  });
  it('verifyDraft 최종 단계에서 짧은 문단이 합쳐지고 문장은 그대로', async () => {
    const paras = [[GOOD], [S('문서 소식을 이어 간다.', ['F2'])], [S('문서 노트를 더 본다.', ['F2'])], [S('문서 쪽은 아직 더 봐야 한다.', ['F2'])]];
    const r = await verifyDraft(readmeBundle(), draftOf([paras, [[OTHER]]]), persona, { llm: llmWith(), style: null });
    expect(r.status).toBe('passed');
    expect(r.draft.sections[0].paragraphs.map((p) => p.length)).toEqual([4]);
    expect(r.review.polish?.mergedParagraphs).toBe(3);
  });
});

// ── 5) 정의 문장(프롬프트만) ─────────────────────────────────────────

describe('요구사항 5: 저장소 메타 설명 직역 금지(프롬프트만)', () => {
  const outline = { title: 't', angle: 'a', lengthHint: 'medium', sections: [{ heading: '개념', role: 'concept', size: 'long', purpose: 'p', factIds: ['F1'] }] } as Outline;
  it('compose 프롬프트가 "도구가 무엇을 해 주는지부터" 쓰고 메타 설명을 정의 문장으로 직역하지 말라고 지시한다', () => {
    const p = buildComposeSystemPrompt(persona, getBlogStyle('gf-agents'), outline);
    for (const w of ['도구가 무엇을 해 주는지부터', 'the engine behind', 'The Rust project behind', '정의 문장으로 직역하지 마세요']) expect(p).toContain(w);
  });
  it('리뷰어는 "부자연스러운 직역"을 판정하지 않는다(사실 검증 범위 밖)', () => {
    const { system } = buildReviewerPrompts([{ kind: 'sentence', text: 'x', cardIds: [] }], new Map(), '2026-11-21');
    expect(system).not.toMatch(/직역|부자연|어색/);
  });
});
