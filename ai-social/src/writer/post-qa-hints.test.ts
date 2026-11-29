import { describe, it, expect } from 'vitest';
import { writePost } from './index.js';
import { detectQaHints } from './post-qa-hints.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ChatMessage } from '../llm/llm-client.js';
import type { Draft } from './write-types.js';

const prose = (text: string) => ({ text, cardIds: [] as string[] });
const code = (text: string) => ({ text, cardIds: [] as string[], code: true });
const draftOf = (...sections: Array<Array<Array<ReturnType<typeof prose>>>>): Draft =>
  ({ title: 't', sections: sections.map((paragraphs) => ({ factIds: [], paragraphs })) }) as unknown as Draft;

describe('detectQaHints: 지시 대상 없는 지시어', () => {
  it('앞에 명령 줄·명령 이름이 없는 "해당 명령"을 잡는다(lms11 절 2)', () => {
    const h = detectQaHints(draftOf([[prose('llmster는 데몬으로, 해당 명령을 통해 독립적으로 실행됩니다.')], [prose('Linux에서는 curl로 설치합니다.')]]));
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ num: 1, section: 1, kind: 'dangling-reference' });
  });

  it('앞에 명령 줄이 있으면 "해당 명령"은 정상', () => {
    expect(detectQaHints(draftOf([[prose('설치합니다.')], [code('lms daemon up')], [prose('해당 명령을 실행하면 데몬이 뜹니다.')]]))).toEqual([]);
  });

  it('앞 문장에 "명령"이나 백틱이 있으면 정상', () => {
    expect(detectQaHints(draftOf([[prose('`lms load`로 모델을 올립니다.'), prose('이 명령은 한 번만 실행합니다.')]]))).toEqual([]);
  });

  it('절 첫머리 지시어는 직전 절의 마지막 문단(명령 줄 포함)을 대상으로 본다, 더 앞 절·앞 문단은 아님', () => {
    expect(detectQaHints(draftOf([[code('lms daemon up')]], [[prose('해당 명령을 통해 실행됩니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[code('lms load --n_parallel 4')]], [[prose('그 옵션은 동시 요청 수를 정합니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('새 캐시를 추가했습니다.')]], [[prose('해당 기능은 실험 단계입니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[code('lms daemon up')], [prose('설명입니다.')]], [[prose('다른 이야기입니다.')]], [[prose('해당 명령을 통해 실행됩니다.')]]))).toHaveLength(1);
  });

  it('지시어 뒤 같은 문장에 백틱·--flag 대상이 있으면 정상', () => {
    expect(detectQaHints(draftOf([[prose('이 명령은 `lms load`입니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('이 옵션은 --n_parallel 을 말합니다.')]]))).toEqual([]);
  });

  it('따옴표 안의 지시어는 제외', () => {
    expect(detectQaHints(draftOf([[prose('"이 명령"이라고 적힌 버튼을 누릅니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('‘해당 옵션’ 항목을 찾습니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('「그 기능」 표시가 뜹니다.')]]))).toEqual([]);
  });

  it('"해당 기능" 앞에 기능 설명 문장이 있으면 정상, 절 첫 문장이면 잡는다', () => {
    expect(detectQaHints(draftOf([[prose('Unified KV Cache는 요청별 메모리를 동적으로 나눠 씁니다.'), prose('이 기능은 기본으로 켜져 있습니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('이 기능은 기본으로 켜져 있습니다.')]]))).toHaveLength(1);
  });

  it('"해당 옵션"은 앞에 옵션 이름이 있어야 정상', () => {
    expect(detectQaHints(draftOf([[prose('모델을 불러올 때 --parallel 값을 줄 수 있습니다.'), prose('해당 옵션으로 슬롯 수를 정합니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('병렬 처리가 가능합니다.'), prose('해당 옵션으로 슬롯 수를 정합니다.')]]))).toHaveLength(1);
  });

  it('문장 번호는 글 전체 기준(QA 입력 번호와 같다)', () => {
    const h = detectQaHints(draftOf([[prose('첫 문장입니다.'), prose('둘째 문장입니다.')]], [[prose('해당 명령을 통해 실행됩니다.')]]));
    expect(h[0]).toMatchObject({ num: 3, section: 2 });
  });
});

describe('detectQaHints: 주어 없이 뜬 변경 문장', () => {
  it('"…구조로 변경되었습니다"만 있는 문장을 잡는다(lms11 절 2 끝)', () => {
    const h = detectQaHints(draftOf([[code('lms server start')], [prose('시맨틱 버전 번호 대신 커밋 해시를 사용하는 구조로 변경되었습니다.')]]));
    expect(h).toHaveLength(1);
    expect(h[0].kind).toBe('subjectless-change');
  });

  it('문단 첫 문장일 때만: 같은 문단 앞 문장 뒤에 오면 주제를 이어받는 생략으로 보고 제외', () => {
    expect(detectQaHints(draftOf([[prose('Ollama는 요청 처리 방식을 손봤습니다.'), prose('요청을 병렬로 받는 방식으로 전환되었습니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('요청을 병렬로 받는 방식으로 전환되었습니다.')]]))).toHaveLength(1);
    // 앞 문단이 있어도 새 문단의 첫 문장이면 탐지
    expect(detectQaHints(draftOf([[prose('앞 문단입니다.')], [prose('시맨틱 버전 번호 대신 커밋 해시를 사용하는 구조로 변경되었습니다.'), prose('이 점을 고려해야 합니다.')]]))).toHaveLength(1);
  });

  it('주어가 있으면 정상', () => {
    expect(detectQaHints(draftOf([[prose('LM Studio 버전 표기는 커밋 해시를 사용하는 구조로 변경되었습니다.')]]))).toEqual([]);
    expect(detectQaHints(draftOf([[prose('요청 처리가 순차 방식에서 병렬 방식으로 바뀌었습니다.')]]))).toEqual([]);
  });
});

// ── QA 연동 ──
const isQa = (m: ChatMessage[]) => sys(m).includes('QA 검수자');
const isFix = (m: ChatMessage[]) => sys(m).includes('고쳐 쓰는 작가');
const SECTIONS = '=== 1 ===\n릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 지원도 붙었다. [F2]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 한다. [F3]\n\n문서만으로는 다른 모델과의 비교는 모르겠다.\n\n=== 3 ===\n읽어 보니 일단 반가운 소식이다.';
const SECTIONS_DANGLING = SECTIONS.replace('GPT-OSS 지원도 붙었다. [F2]', '해당 명령을 통해 GPT-OSS 지원도 붙었다. [F2]');

function run(qaReply: (m: ChatMessage[]) => string, sections: string) {
  const qaMsgs: ChatMessage[][] = [];
  const llm = mockLlm(
    (m) => { if (!isQa(m)) return undefined; qaMsgs.push(m); return qaReply(m); },
    (m) => (isFix(m) ? '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 모델 지원도 붙었다. [F2]' : undefined),
    (m, json) => {
      if (sys(m).includes('개요를 짜는 중')) {
        return JSON.stringify({ title: 'Ollama 새 버전을 읽다가', angle: '릴리스 노트', lengthHint: 'short', sections: [
          { role: 'intro', size: 'short', purpose: '왜 읽었나', factIds: ['F1', 'F2'] },
          { role: 'tradeoff', size: 'long', purpose: '걸리는 점', factIds: ['F3'] },
          { role: 'opinion', size: 'short', purpose: '내 생각', factIds: ['F1', 'F3'] },
        ] });
      }
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), verdict: 'supported', cardIds: [], note: '', noNewClaim: true, ...(l[2].includes('[근거: 없음]') ? { factual: false } : {}) })) });
      }
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      if (sys(m).includes('보강해 쓰는 중')) return '';
      if (!json) return sections;
      return undefined;
    }
  );
  return { llm, qaMsgs };
}

describe('글 QA 프롬프트·결정적 지적', () => {
  it('QA 프롬프트에 이름 혼용(factual-error)·지시어·주어 없는 문장 항목이 있다', async () => {
    const { llm, qaMsgs } = run(() => JSON.stringify({ issues: [] }), SECTIONS);
    await writePost(makeBundle(), persona, { llm });
    const s = sys(qaMsgs[0]);
    expect(s).toMatch(/서로 다른 이름·표기로 부르는 것/);
    expect(s).toMatch(/정식 명칭을 기준으로 통일/);
    expect(s).toMatch(/"해당\/이\/그 \+ 명령·옵션·기능·설정"/);
    expect(s).toMatch(/주어 없이 "…구조로 변경되었습니다"/);
    expect(s).toMatch(/\[기계 점검 힌트\]/);
  });

  it('지시 대상 없는 "해당 명령"을 QA 입력에 힌트로 넘기고, QA가 놓치면 medium 지적으로 추가한다', async () => {
    const { llm, qaMsgs } = run(() => JSON.stringify({ issues: [] }), SECTIONS_DANGLING);
    const r = await writePost(makeBundle(), persona, { llm });
    expect(usr(qaMsgs[0])).toContain('[기계 점검 힌트');
    expect(usr(qaMsgs[0])).toMatch(/문장 \d+\(절 1\)/);
    const first = r.review.postQa!.rounds[0].issues;
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ severity: 'medium', kind: 'other', section: 1 });
    expect(first[0].reason).toContain('[기계 점검]');
    // medium이라 고쳐 쓰기 대상이 되고, high가 아니므로 보류하지 않는다
    expect(r.review.postQa!.rounds[0].fixes.length).toBeGreaterThan(0);
    expect(r.status).toBe('passed');
  });

  it('QA가 이미 그 문장을 지적했으면 중복 추가하지 않는다', async () => {
    const { llm, qaMsgs } = run((m) => {
      const n = /^(\d+)\. 해당 명령을 통해/m.exec(usr(m))?.[1];
      return JSON.stringify({ issues: [{ severity: 'medium', kind: 'style', section: 1, sentences: [Number(n)], reason: '지시 대상 없음', fix: '대상을 쓴다' }] });
    }, SECTIONS_DANGLING);
    const r = await writePost(makeBundle(), persona, { llm });
    expect(qaMsgs.length).toBeGreaterThan(0);
    expect(r.review.postQa!.rounds[0].issues).toHaveLength(1);
    expect(r.review.postQa!.rounds[0].issues[0].kind).toBe('style');
  });

  it('기계 지적은 같은 문장에 루프 전체에서 한 번만 — 고쳐 쓰기가 거절돼도 다음 회차에 다시 넣지 않아 고쳐 쓰기 호출은 최대 1회', async () => {
    let fixCalls = 0;
    const qaMsgs: ChatMessage[][] = [];
    const base = run(() => JSON.stringify({ issues: [] }), SECTIONS_DANGLING);
    // QA는 항상 지적 없음, 고쳐 쓰기는 항상 거절되는 출력(프롬프트 표지 인용)
    const wrapped = { calls: [] as unknown[], chat: async (m: ChatMessage[], json?: boolean, o?: any) => {
      if (isQa(m)) { qaMsgs.push(m); return JSON.stringify({ issues: [] }); }
      if (isFix(m)) { fixCalls++; return '[QA 지적] 해석'; }
      return base.llm.chat(m, json, o);
    } };
    const r = await writePost(makeBundle(), persona, { llm: wrapped as any });
    expect(fixCalls).toBe(1);
    const rounds = r.review.postQa!.rounds;
    expect(rounds[0].issues).toHaveLength(1);
    expect(rounds[0].fixes[0].status).toBe('rejected');
    expect(rounds.length).toBe(2);
    expect(rounds[1].issues).toHaveLength(0);
    expect(usr(qaMsgs[1])).not.toContain('[기계 점검 힌트');
  });

  it('기계 지적을 더해도 회차 지적 총수는 POST_QA_MAX_ISSUES(12)를 넘지 않고, 기계 지적은 유지·low부터 밀어낸다', async () => {
    const many = Array.from({ length: 12 }, (_, k) => ({ severity: k < 6 ? 'low' : 'medium', kind: 'style', section: 3, sentences: [99 + k], reason: `문체 ${k}`, fix: '' }));
    const { llm } = run(() => JSON.stringify({ issues: many }), SECTIONS_DANGLING);
    const r = await writePost(makeBundle(), persona, { llm });
    const first = r.review.postQa!.rounds[0].issues;
    expect(first).toHaveLength(12);
    expect(first.filter((i) => i.reason.startsWith('[기계 점검]'))).toHaveLength(1);
    expect(first.filter((i) => i.severity === 'low')).toHaveLength(5);
  });

  it('힌트가 없는 깨끗한 글은 QA 입력에 힌트 절이 없다', async () => {
    const { llm, qaMsgs } = run(() => JSON.stringify({ issues: [] }), SECTIONS);
    await writePost(makeBundle(), persona, { llm });
    expect(usr(qaMsgs[0])).not.toContain('[기계 점검 힌트');
  });
});
