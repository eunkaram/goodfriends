import { describe, it, expect } from 'vitest';
import { writePost } from './index.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';

function pipelineLlm(opts: { sectionText: string; verdict?: string }) {
  return mockLlm((m, json) => {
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
      // 근거 마커가 없는 문장(의견·연결)은 사실 주장이 아니라고 판정한다
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), verdict: opts.verdict ?? 'supported', cardIds: [], note: '', noNewClaim: true, ...(l[2].includes('[근거: 없음]') ? { factual: false } : {}) })) });
    }
    if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
    if (sys(m).includes('보강해 쓰는 중')) return '';
    if (!json) return opts.sectionText;
    return undefined;
  });
}

describe('writePost', () => {
  it('개요 → 본문 → 검증 통과: 마커 없는 본문 + 참고 출처', async () => {
    const llm = pipelineLlm({ sectionText: '=== 1 ===\n릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 지원도 붙었다. [F2]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 한다. [F3]\n\n문서만으로는 다른 모델과의 비교는 모르겠다.\n\n=== 3 ===\n읽어 보니 일단 반가운 소식이다.' });
    const r = await writePost(makeBundle(), persona, { llm });
    expect(r.status).toBe('passed');
    expect(r.title).toBe('Ollama 새 버전을 읽다가');
    expect(r.body).not.toMatch(/\[F\d/);
    expect(r.body.endsWith('참고\n- Ollama release https://a.example/post\n- Paper https://b.example/paper')).toBe(true);
    expect(r.usedSources).toEqual([{ url: 'https://a.example/post', title: 'Ollama release' }, { url: 'https://b.example/paper', title: 'Paper' }]);
  });

  it('근거 없는 수치가 계속 남으면 discarded', async () => {
    const llm = pipelineLlm({ sectionText: '=== 1 ===\nv9.9.9가 나왔다. [F1]\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 한다. [F3]\n=== 3 ===\n의견이다.' });
    const r = await writePost(makeBundle(), persona, { llm });
    expect(r.status).toBe('discarded');
    expect(r.reasons.length).toBeGreaterThan(0);
  });

  it('개요 실패는 discarded(outline-failed)', async () => {
    const llm = mockLlm(() => 'bad');
    const r = await writePost(makeBundle(), persona, { llm });
    expect(r.status).toBe('discarded');
    expect(r.reasons[0]).toContain('outline-failed');
  });
});

describe('writePost: 페르소나 문체 프로필이 개요·본문·검증에 이어진다 (ai-social-human-voice)', () => {
  const full = '=== 1 ===\n문서 첫머리에서 릴리스 노트의 v0.12.3 줄이 눈에 걸렸습니다. [F1]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 합니다. [F3]\n\n문서만으로는 비교 기준은 모르겠습니다.\n\n=== 3 ===\n일단 읽어 본 느낌은 반가운 소식으로 보입니다.';
  it('gf-local(합니다체) 프로필: 개요·본문 프롬프트에 같은 전개 틀이 들어가고, 글은 한 번의 본문 호출로 쓴다', async () => {
    const llm = pipelineLlm({ sectionText: full });
    const r = await writePost(makeBundle(), { ...persona, id: 'gf-local' }, { llm });
    expect(r.status).toBe('passed');
    const outlineSys = llm.calls.find((c) => sys(c.messages).includes('개요를 짜는 중'))!.messages[0].content;
    const composeCalls = llm.calls.filter((c) => !c.jsonMode && sys(c.messages).includes('한 번에 쓰는 중'));
    expect(composeCalls).toHaveLength(1);
    expect(outlineSys).toContain('합니다체');
    const frame = /전개 틀: ([^(\n]+형)/.exec(outlineSys)![1];
    expect(composeCalls[0].messages[0].content).toContain(`전개 틀: ${frame}`);
    expect(r.outline?.frame).toBeDefined();
  });
  it('프로필이 있는 페르소나는 말투(종결어미) 불일치가 검증에서 걸려 수정 대상이 된다', async () => {
    const mixed = '=== 1 ===\n문서 첫머리에서 눈에 걸렸음. [F1]\n포트를 정함. [F1]\n로그가 남음. [F1]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 합니다. [F3]\n\n=== 3 ===\n일단 반가운 소식으로 보입니다.';
    const llm = pipelineLlm({ sectionText: mixed });
    const r = await writePost(makeBundle(), { ...persona, id: 'gf-local' }, { llm });
    expect(r.review.fixes.some((f) => f.reasons.join().includes('문체 프로필'))).toBe(true);
  });
});
