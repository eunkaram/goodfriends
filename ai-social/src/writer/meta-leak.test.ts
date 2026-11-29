/** ai-social-meta-leak: 의문절 예고("~인지 살펴봅니다")·자료 확인 과정 메타("~하려고 자료를 정리했습니다")의 판정·삭제·글 QA 연동 */
import { describe, it, expect } from 'vitest';
import { writePost } from './index.js';
import { runPostQa } from './post-qa.js';
import { isClauseAnnounceMeta, isResearchProcessMeta, isLeakMetaSentence, stripDanglingListLeads, deleteLeakMeta } from './verify.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { Draft, DraftSentence } from './write-types.js';
import type { ChatMessage } from '../llm/llm-client.js';

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });

const LMS10 = 'GUI 의존성 제거가 온프레미스 인프라 엔지니어에게 어떤 의미인지 서술합니다.';
const LMS11 = '온프레미스 서버 구축 관점에서 continuous batching 도입이 기존 순차 처리의 한계를 실질적으로 해결했는지를 살펴봅니다.';
const LMS11_PROC = '병렬 요청이 실제로 늘어나는지 확인하려고 자료를 정리했습니다.';

describe('isClauseAnnounceMeta / 과정 메타', () => {
  it('실측 세 문장은 메타', () => {
    expect(isClauseAnnounceMeta(LMS10)).toBe(true);
    expect(isClauseAnnounceMeta(LMS11)).toBe(true);
    expect(isResearchProcessMeta(LMS11_PROC)).toBe(true);
    for (const t of [LMS10, LMS11, LMS11_PROC]) expect(isLeakMetaSentence(t), t).toBe(true);
    expect(isClauseAnnounceMeta('이 변경이 운영자에게 어떤 의미인지 짚어 봅니다.')).toBe(true);
    expect(isClauseAnnounceMeta('기존 한계를 해결했는지 확인합니다.')).toBe(true);
    expect(isClauseAnnounceMeta('이번 릴리스가 로컬 서빙 생태계에 어떤 영향을 미치는지 봅니다.')).toBe(true);
    expect(isClauseAnnounceMeta('이 변경이 어떤 의미인지 보겠습니다.')).toBe(true);
    expect(isClauseAnnounceMeta('이 접근이 어디까지 가능한지 살펴봅니다.')).toBe(true); // 강한 서술어(도입 예고형)
    expect(isResearchProcessMeta('차이가 있는지 확인하려고 문서를 살펴봤습니다.')).toBe(false); // 과거 "살펴봤습니다"는 범위 밖(보수적)
    expect(isResearchProcessMeta('차이를 비교하려고 자료를 정리합니다.')).toBe(true);
  });

  it('내용 문장·판단 voice·절차 문장은 메타가 아니다', () => {
    for (const t of [
      '두 방식 중 어느 것이 더 적합한지 확인합니다.',
      '새 기능이 언제 가능한지 정리합니다.',
      '이 설정이 유효한지 확인합니다.',
      '어느 쪽이 더 큰 영향을 주는지 봅니다.',
      '연속 배치가 기존 한계를 해결했는지는 아직 알 수 없습니다.',
      '저는 이 변경이 실제로 도움이 되는지 의심스럽습니다.',
      '설치가 끝났는지 확인합니다.',
      '서버가 정상 동작하는지 로그로 살펴봅니다.',
      '$ lms server status 로 서버가 떠 있는지 확인합니다.',
      '테스트는 요청이 큐잉되는지 확인합니다.',
      '병렬 슬롯이 4개인지 확인합니다.',
      '블로그에서는 병렬 처리가 기본값이 되었다고 설명합니다.',
      '이 변경은 온프레미스 운영자에게 의미가 큽니다.',
      '캐시를 정리했습니다.',
      '성능을 높이기 위해 캐시를 정리합니다.',
    ]) {
      expect(isClauseAnnounceMeta(t), t).toBe(false);
      expect(isResearchProcessMeta(t), t).toBe(false);
    }
  });
});

describe('발행 전 결정적 정리(stripDanglingListLeads)', () => {
  const mk = (): Draft => ({ title: 't', sections: [
    { role: 'intro', factIds: [], paragraphs: [[S(LMS10), S('LM Studio 0.4.0은 병렬 요청을 지원합니다.', ['S1'])]] },
    { role: 'concept', factIds: [], paragraphs: [[S('연속 배치가 무엇인지 정리해 둡니다.'), S(LMS11), S(LMS11_PROC), S('기본 병렬 슬롯은 4개입니다.', ['S1'])]] },
    { role: 'opinion', factIds: [], paragraphs: [[S('저는 이 변경이 실제로 도움이 되는지 의심스럽습니다.')]] },
  ] });

  it('세 메타 문장만 지우고 내용·의견 문장은 유지한다', () => {
    const d = mk();
    const removed = stripDanglingListLeads(d);
    expect(removed).toEqual([LMS10, LMS11, LMS11_PROC]);
    expect(d.sections[0].paragraphs[0].map((x) => x.text)).toEqual(['LM Studio 0.4.0은 병렬 요청을 지원합니다.']);
    expect(d.sections[1].paragraphs[0].map((x) => x.text)).toEqual(['연속 배치가 무엇인지 정리해 둡니다.', '기본 병렬 슬롯은 4개입니다.']);
    expect(d.sections[2].paragraphs[0].map((x) => x.text)).toEqual(['저는 이 변경이 실제로 도움이 되는지 의심스럽습니다.']);
  });

  it('근거 표식이 있거나 절에 다른 문장이 없거나 의견 절의 마지막 voice이면 유지', () => {
    const marked: Draft = { title: 't', sections: [{ role: 'concept', factIds: [], paragraphs: [[S(LMS11, ['S1']), S('다른 문장입니다.')]] }] };
    expect(stripDanglingListLeads(marked)).toEqual([]);
    const only: Draft = { title: 't', sections: [{ role: 'intro', factIds: [], paragraphs: [[S(LMS10)]] }] };
    expect(stripDanglingListLeads(only)).toEqual([]);
    const lastVoice: Draft = { title: 't', sections: [{ role: 'opinion', factIds: [], paragraphs: [[S(LMS10), S('수치 사실입니다.', ['S1'])]] }] };
    expect(stripDanglingListLeads(lastVoice)).toEqual([]);
  });

  it('deleteLeakMeta: texts·section 범위를 지킨다', () => {
    const d = mk();
    expect(deleteLeakMeta(d, { section: 1, texts: new Set([LMS11]) })).toEqual([LMS11]);
    expect(d.sections[0].paragraphs[0]).toHaveLength(2);
  });
});

describe('글 QA 연동', () => {
  const sections = '=== 1 ===\n릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 지원도 붙었다. [F2]\n\n=== 2 ===\n새 방법이 MMLU에서 12% 향상됐다고 한다. [F3]\n\n문서만으로는 다른 모델과의 비교는 모르겠다.\n\n=== 3 ===\n읽어 보니 일단 반가운 소식이다.';
  const reviewer = (m: ChatMessage[]): string => {
    const lines = [...usr(m).matchAll(/^(\d+)\. (.*)$/gm)];
    return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), verdict: 'supported', cardIds: [], note: '', noNewClaim: true, ...(l[2].includes('[근거: 없음]') ? { factual: false } : {}) })) });
  };
  async function base() {
    const llm = mockLlm((m, json) => {
      if (sys(m).includes('개요를 짜는 중')) return JSON.stringify({ title: 'Ollama 새 버전을 읽다가', angle: '릴리스 노트', lengthHint: 'short', sections: [
        { role: 'intro', size: 'short', purpose: '왜 읽었나', factIds: ['F1', 'F2'] },
        { role: 'tradeoff', size: 'long', purpose: '걸리는 점', factIds: ['F3'] },
        { role: 'opinion', size: 'short', purpose: '내 생각', factIds: ['F1', 'F3'] },
      ] });
      if (sys(m).includes('QA 검수자')) return JSON.stringify({ issues: [] });
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) return reviewer(m);
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      if (sys(m).includes('보강해 쓰는 중')) return '';
      return json ? undefined : sections;
    });
    const r = await writePost(makeBundle(), persona, { llm });
    expect(r.status).toBe('passed');
    return r;
  }

  it('instruction-leak 지적 문장이 메타 판정이면 고쳐 쓰기 호출 없이 삭제하고 기록한다', async () => {
    const r = await base();
    const draft: Draft = JSON.parse(JSON.stringify(r.draft));
    draft.sections[0].paragraphs[0].splice(0, 0, S(LMS11));
    let fixCalls = 0;
    let qaN = 0;
    const llm = mockLlm((m) => {
      if (sys(m).includes('QA 검수자')) return ++qaN === 1
        ? JSON.stringify({ issues: [{ severity: 'high', kind: 'instruction-leak', section: 1, sentences: [1], reason: "'살펴봅니다'는 작성자가 자기 글의 방향을 선언하는 메타 문장", fix: '삭제' }] })
        : JSON.stringify({ issues: [] });
      if (sys(m).includes('고쳐 쓰는 작가')) { fixCalls++; return ''; }
      if (sys(m).includes('팩트체크 리뷰어') || sys(m).includes('사실 확인 검수자')) return JSON.stringify({ reviews: [], results: [] });
      return undefined;
    });
    const out = await runPostQa(makeBundle(), draft, persona, { llm }, undefined, r.review);
    expect(fixCalls).toBe(0);
    expect(out.held).toBeNull();
    expect(out.record.outcome).toBe('clean');
    expect(out.draft.sections[0].paragraphs.flat().map((x) => x.text)).not.toContain(LMS11);
    expect(out.record.rounds[0].fixes[0]).toMatchObject({ section: 1, status: 'applied', removed: [LMS11.slice(0, 60)] });
    expect(r.review.fixes).toContainEqual({ before: LMS11, after: null, reasons: [expect.stringContaining('기계 삭제')] });
  });

  it('고쳐 쓴 결과에 메타 문장이 섞이면 그 문장만 빼고 반영한다', async () => {
    const r = await base();
    const draft: Draft = JSON.parse(JSON.stringify(r.draft));
    let qaN = 0;
    const llm = mockLlm((m) => {
      if (sys(m).includes('QA 검수자')) return ++qaN === 1
        ? JSON.stringify({ issues: [{ severity: 'high', kind: 'style', section: 1, sentences: [1], reason: '어색한 문장', fix: '다듬기' }] })
        : JSON.stringify({ issues: [] });
      if (sys(m).includes('고쳐 쓰는 작가')) return `${LMS10}\n\n릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다. [F1]\n\nGPT-OSS 모델 지원도 붙었다. [F2]`;
      if (sys(m).includes('팩트체크 리뷰어')) return reviewer(m);
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [] });
      return undefined;
    });
    const out = await runPostQa(makeBundle(), draft, persona, { llm }, undefined, r.review);
    const texts = out.draft.sections[0].paragraphs.flat().map((x) => x.text);
    expect(out.record.rounds[0].fixes[0]).toMatchObject({ status: 'applied', removed: [LMS10.slice(0, 60)] });
    expect(texts).not.toContain(LMS10);
    expect(texts).toContain('GPT-OSS 모델 지원도 붙었다.');
    expect(r.review.fixes).toContainEqual({ before: LMS10, after: null, reasons: [expect.stringContaining('기계 삭제')] });
  });
});
