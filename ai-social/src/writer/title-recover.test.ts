import { describe, it, expect } from 'vitest';
import { verifyDraft } from './verify.js';
import { fixOpinionMarkerGlue, tidyText, polishSentenceText } from './quality.js';
import type { Draft } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';

// 실측(draft-1795675949607-2e7qwb, llama.cpp v1.0.0) 제목·사유·문장
const REAL_TITLE = 'llama.cpp v1.0.0, 시맨틱 버저닝과 FP8 캐시로 달라진 로컬 추론의 기준점';
const REAL_REVIEWER = "리뷰어: overstated (출처는 'stronger foundation'·'significant milestone'으로 표현하나, 제목은 '달라진 기준점'(새로운 표준)으로 일반화·과장함)";
const NEW_TITLE = 'Ollama v0.12.3에서 GPT-OSS 지원이 들어온 이유';

const s1 = { text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1'] };
const s2 = { text: 'GPT-OSS 모델 지원이 추가됐다는 점이 눈에 들어온다.', cardIds: ['F2'] };

const s3 = { text: '논문은 새 방법이 MMLU에서 12% 향상됐다고 보고한다.', cardIds: ['F3'] };

function draftWith(title: string): Draft {
  return {
    title,
    sections: [
      { role: 'intro', factIds: ['F1', 'F2', 'F3'], paragraphs: [[s1, s2, s3]] },
      { role: 'tradeoff', heading: '업그레이드할 때 걸리는 점', factIds: [], paragraphs: [[{ text: '용량이 1,200 MB라서 받는 데 시간이 걸릴 수 있다.', cardIds: [] }]] },
      { role: 'opinion', heading: '지금 든 생각', factIds: [], paragraphs: [[{ text: '다만 직접 돌려보진 않아서 속도는 말하기 어렵다.', cardIds: [] }]] },
    ],
  };
}

/** 제목 텍스트(badTitle 포함)만 리뷰어가 overstated로 거절. 제목 재생성 응답은 regen(). */
function llmFor(badTitle: string, regen: () => string, seen: string[] = []) {
  return mockLlm((m) => {
    seen.push(sys(m));
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\] (.*)$/gm)];
      return JSON.stringify({
        reviews: lines.map((l) => ({
          i: Number(l[1]), sentence: l[3], cardIds: [], note: l[3].includes(badTitle) ? REAL_REVIEWER.replace('리뷰어: overstated (', '').replace(/\)$/, '') : 'n',
          factual: !(l[3].includes('직접 돌려보진') || l[3].includes('걸릴 수 있다')), noNewClaim: true, verdict: l[3].includes(badTitle) ? 'overstated' : 'supported',
        })),
      });
    }
    if (sys(m).includes('제목만 다시 짓는 중')) return regen();
    if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'rewrite', text: `${REAL_TITLE} [F1]` }); // 수정 라운드가 제목을 못 고치는 상황
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ edits: [] });
    return undefined;
  });
}

describe('제목만 위반 → 제목 재생성 회복', () => {
  it('제목만 리뷰어 overstated: 제목 재생성으로 passed, 본문 문장은 그대로, 뒤 단계(편집자)가 돈다', async () => {
    const seen: string[] = [];
    let regenCalls = 0;
    let regenUser = '';
    const base = llmFor('기준점', () => { regenCalls++; return JSON.stringify({ title: NEW_TITLE }); }, seen);
    const llm = mockLlm((m, j, o) => {
      if (sys(m).includes('제목만 다시 짓는 중')) regenUser = usr(m);
      return (base.chat as any)(m, j, o);
    });
    const r = await verifyDraft(makeBundle(), draftWith(REAL_TITLE), persona, { llm });
    expect(r.reasons).toEqual([]);
    expect(r.status).toBe('passed');
    expect(r.draft.title).toBe(NEW_TITLE);
    expect(regenCalls).toBe(1);
    expect(r.review.titleRecover).toMatchObject({ before: REAL_TITLE, after: NEW_TITLE });
    expect(r.review.titleRecover!.reasons.join()).toContain('overstated');
    // 프롬프트: 거절 제목·리뷰어 사유·근거 카드·제목 규칙
    expect(regenUser).toContain(REAL_TITLE);
    expect(regenUser).toContain('일반화·과장');
    expect(regenUser).toContain('F1:');
    // 본문 문장은 건드리지 않음
    expect(r.draft.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text))).toEqual(draftWith('x').sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text)));
    // 제목 위반 때문에 편집자 단계가 건너뛰어지지 않았다
    expect(seen.some((x) => x.includes('마지막으로 읽는 편집자'))).toBe(true);
    expect(r.review.editorPass).toBeDefined();
  });

  it('재생성 제목도 리뷰어가 거절하면 discarded(사유에 재생성 실패)', async () => {
    const llm = llmFor('기준점', () => JSON.stringify({ title: 'Ollama 새 기준점이 된 v0.12.3' }));
    const r = await verifyDraft(makeBundle(), draftWith(REAL_TITLE), persona, { llm });
    expect(r.status).toBe('discarded');
    expect(r.reasons.join()).toContain('제목 재생성 실패');
    expect(r.review.titleRecover?.after).toBeUndefined();
  });

  it('재생성 제목이 제목 규칙(문장형)에 걸리면 discarded', async () => {
    const llm = llmFor('기준점', () => JSON.stringify({ title: 'Ollama 새 버전을 정리합니다.' }));
    const r = await verifyDraft(makeBundle(), draftWith(REAL_TITLE), persona, { llm });
    expect(r.status).toBe('discarded');
    expect(r.reasons.join()).toContain('제목 재생성 실패');
  });

  it('재생성 응답이 불량이면 discarded', async () => {
    const llm = llmFor('기준점', () => '');
    const r = await verifyDraft(makeBundle(), draftWith(REAL_TITLE), persona, { llm });
    expect(r.status).toBe('discarded');
  });

  it('호출 예산이 모자라면 재생성하지 않고 discarded', async () => {
    let regen = 0;
    const llm = llmFor('기준점', () => { regen++; return JSON.stringify({ title: NEW_TITLE }); });
    const r = await verifyDraft(makeBundle(), draftWith(REAL_TITLE), persona, { llm, callsLeft: () => 1 });
    expect(r.status).toBe('discarded');
    expect(regen).toBe(0);
  });
});

describe('의견 표지 붙음', () => {
  it('실측: "문서상으로는./include" → "문서상으로는 ./include"', () => {
    expect(fixOpinionMarkerGlue('문서상으로는./include 디렉터리의 공개 C API에 대한 파괴적 변경은 MAJOR 버전 상승을 의미합니다.')).toBe(
      '문서상으로는 ./include 디렉터리의 공개 C API에 대한 파괴적 변경은 MAJOR 버전 상승을 의미합니다.'
    );
  });
  it('표지 뒤 끼어든 마침표 제거, 글자 붙음은 띄움, 정상 문장은 그대로', () => {
    expect(fixOpinionMarkerGlue('문서상으로는. 캐시가 가득 차면 CPU로 넘긴다.')).toBe('문서상으로는 캐시가 가득 차면 CPU로 넘긴다.');
    expect(fixOpinionMarkerGlue('문서상으로는이 점은 분명하다.')).toBe('문서상으로는 이 점은 분명하다.');
    expect(fixOpinionMarkerGlue('솔직히./include는 낯설다.', ['솔직히'])).toBe('솔직히 ./include는 낯설다.');
    expect(fixOpinionMarkerGlue('문서상으로는 ./include 아래다.')).toBe('문서상으로는 ./include 아래다.');
    expect(fixOpinionMarkerGlue('평범한 문장이다.')).toBe('평범한 문장이다.');
  });
  it('원인: tidyText가 " ./include"의 공백을 지우던 것을 지킨다(일반 구두점 앞 공백은 계속 제거)', () => {
    expect(tidyText('문서상으로는 ./include 디렉터리')).toBe('문서상으로는 ./include 디렉터리');
    expect(polishSentenceText('문서상으로는 ./include 디렉터리는 공개 API다')).toBe('문서상으로는 ./include 디렉터리는 공개 API다.');
    expect(tidyText('끝 .')).toBe('끝.');
    expect(tidyText('쉼표 , 앞')).toBe('쉼표, 앞');
  });
  it('QA 회귀: 숫자·한글 앞 점은 변경 전처럼 붙이고, 경로·점 파일 꼴만 공백 유지', () => {
    expect(tidyText('가격은 3 .5 달러')).toBe('가격은 3.5 달러');
    expect(tidyText('버전 1 .0 이다')).toBe('버전 1.0 이다');
    expect(tidyText('끝 .다음 문장')).toBe('끝.다음 문장');
    expect(tidyText('위치 ../lib 아래')).toBe('위치 ../lib 아래');
    expect(tidyText('파일 .gitignore 참고')).toBe('파일 .gitignore 참고');
    expect(tidyText('경로 .\\bin 아래')).toBe('경로 .\\bin 아래');
  });
  it('QA 회귀: 표지와 점 사이에 공백이 있는 형태도 정리', () => {
    expect(fixOpinionMarkerGlue('문서상으로는 . /include 디렉터리다.')).toBe('문서상으로는 ./include 디렉터리다.');
    expect(fixOpinionMarkerGlue('문서상으로는 . 캐시가 넘친다.')).toBe('문서상으로는 캐시가 넘친다.');
    expect(fixOpinionMarkerGlue('문서상으로는 .gitignore 파일이다.')).toBe('문서상으로는 .gitignore 파일이다.');
    const once = fixOpinionMarkerGlue('문서상으로는./include 아래다.');
    expect(fixOpinionMarkerGlue(once)).toBe(once);
  });
  it('verifyDraft: 본문 문장의 붙음이 최종 글에서 교정된다', async () => {
    const glued = { text: '문서상으로는./include 디렉터리의 공개 C API 변경이 v0.12.3에 적혀 있다.', cardIds: [] as string[] };
    const d: Draft = { title: 'Ollama v0.12.3 변경점', sections: [{ role: 'intro', factIds: ['F1'], paragraphs: [[s1, glued]] }] };
    const llm = llmFor('절대없는제목', () => JSON.stringify({ title: NEW_TITLE }));
    const r = await verifyDraft(makeBundle(), d, persona, { llm });
    const texts = r.draft.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));
    expect(texts.join(' ')).not.toContain('문서상으로는./include');
  });
});
