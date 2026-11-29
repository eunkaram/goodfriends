import { describe, it, expect } from 'vitest';
import { writePost } from './index.js';
import { sanitizeFixOutput } from './post-qa.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ChatMessage } from '../llm/llm-client.js';

const SECTIONS = '=== 1 ===\n릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 지원도 붙었다. [F2]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 한다. [F3]\n\n문서만으로는 다른 모델과의 비교는 모르겠다.\n\n=== 3 ===\n읽어 보니 일단 반가운 소식이다.';
const BODY = '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 모델 지원도 붙었다. [F2]';
// lms11 실측 형태(절 5 고쳐 쓰기): 본문 앞에 지시 해석 줄이 붙음
const LEAK = '하지만 지시사항을 자세히 보면: "절1의 \'GPT-OSS 지원도 붙었다\'와 …"';

const isQa = (m: ChatMessage[]) => sys(m).includes('QA 검수자');
const isFix = (m: ChatMessage[]) => sys(m).includes('고쳐 쓰는 작가');

function llmWith(fix: () => string) {
  let qaN = 0;
  return mockLlm(
    (m) => (isQa(m) ? (++qaN === 1 ? JSON.stringify({ issues: [{ severity: 'high', kind: 'style', section: 1, sentences: [1], reason: '문제', fix: '고침' }] }) : JSON.stringify({ issues: [] })) : undefined),
    (m) => (isFix(m) ? fix() : undefined),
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
      if (!json) return SECTIONS;
      return undefined;
    }
  );
}

describe('sanitizeFixOutput', () => {
  it('실측 형태: 지시 해석 줄을 지우고 본문만 남긴다', () => {
    const r = sanitizeFixOutput(`${LEAK}\n\n${BODY}`);
    expect(r.text).toBe(BODY);
    expect(r.dropped).toBe(1);
    expect(r.reject).toBeUndefined();
  });

  it('프롬프트 표지·<절> 태그·머리말·<think>를 제거', () => {
    const raw = `<think>생각 중</think>\n[QA 지적]\n[절 1: 도입 (intro)] 현재 본문\n<절>\n출력: ${BODY}\n</절>`;
    const r = sanitizeFixOutput(raw);
    expect(r.text).toBe(BODY);
    expect(r.dropped).toBeGreaterThanOrEqual(4);
  });

  it('머리말만 있는 줄·"수정본:" 접두어', () => {
    expect(sanitizeFixOutput(`수정본:\n${BODY}`).text).toBe(BODY);
    expect(sanitizeFixOutput(`고친 절: 하나다.`).text).toBe('하나다.');
  });

  it('닫히지 않은 <think>는 거절', () => {
    expect(sanitizeFixOutput(`<think>아직 생각\n${BODY}`).reject).toMatch(/think/);
  });

  it('지울 수 없는 해석·지시 언급이 남으면 거절', () => {
    expect(sanitizeFixOutput(`QA 지적이 이상한 것 같다.\n${BODY}`).reject).toMatch(/남음/);
  });

  it('여는 <think> 없이 </think>만 있으면 거절(정제 안 함), <think> 쌍은 줄 수만큼 센다', () => {
    const r = sanitizeFixOutput(`앞부분 생각인지 본문인지\n</think>\n${BODY}`);
    expect(r.reject).toMatch(/<\/think>/);
    const ok = sanitizeFixOutput(`<think>줄1\n줄2\n줄3</think>\n${BODY}`);
    expect(ok.text).toBe(BODY);
    expect(ok.dropped).toBe(3);
  });

  it('"프롬프트"·"지시사항" 일반 본문 낱말은 거절·삭제하지 않는다', () => {
    for (const t of [
      '프롬프트를 캐싱하면 비용을 줄일 수 있습니다. [F1]',
      '시스템 프롬프트는 /system-prompt 명령으로 바꿀 수 있습니다. [F1]',
      '지시사항을 따르는 모델이 늘었습니다. [F1]',
    ]) {
      const r = sanitizeFixOutput(t);
      expect(r.reject).toBeUndefined();
      expect(r.text).toBe(t);
      expect(r.dropped).toBe(0);
    }
  });

  it('정상 본문은 불변(따옴표 인용·"절" 낱말·"지적" 일반 문장)', () => {
    const ok = '개발자는 "이 옵션은 기본값이 4다"라고 적었다. [F1]\n\n이 절에서 말하는 건 아니고, 3절 정도 분량이다.\n\n하지만 속도는 그대로다. [F2]\n\n그런데 문서에서 지적한 한계도 있다. [F3]';
    const r = sanitizeFixOutput(ok);
    expect(r.text).toBe(ok);
    expect(r.dropped).toBe(0);
    expect(r.reject).toBeUndefined();
  });
});

describe('글 QA 고쳐 쓰기 출력 정제(통합)', () => {
  it('누출 줄이 섞인 출력도 정제 후 반영, sanitized 기록', async () => {
    const llm = llmWith(() => `${LEAK}\n\n${BODY}`);
    const r = await writePost(makeBundle(), persona, { llm });
    expect(r.body).toContain('GPT-OSS 모델 지원도 붙었다.');
    expect(r.body).not.toContain('지시사항');
    expect(r.review.postQa?.rounds[0].fixes).toEqual([{ section: 1, status: 'applied', sanitized: 1 }]);
  });

  it('정상 출력은 sanitized 필드 없음', async () => {
    const llm = llmWith(() => BODY);
    const r = await writePost(makeBundle(), persona, { llm });
    expect(r.review.postQa?.rounds[0].fixes).toEqual([{ section: 1, status: 'applied' }]);
  });

  it('남은 해석 줄은 거절 사유 기록, 글 유지', async () => {
    const llm = llmWith(() => `고칠 방향이 이상하다.\n${BODY}`);
    const r = await writePost(makeBundle(), persona, { llm });
    const f = r.review.postQa!.rounds[0].fixes[0];
    expect(f.status).toBe('rejected');
    expect(f.reason).toMatch(/프롬프트 표지/);
    expect(r.body).not.toContain('GPT-OSS 모델 지원도');
  });

  it('프롬프트 끝에 설명·해석 없이 본문만 지시', async () => {
    const llm = llmWith(() => BODY);
    await writePost(makeBundle(), persona, { llm });
    const call = llm.calls.find((c) => isFix(c.messages))!;
    expect(usr(call.messages)).toContain('설명·해석·머리말 없이 고친 본문만 출력하세요');
  });
});
