/** ai-social-human-voice: 조건 왜곡 리뷰·AI 티 수정·문맥 이음·명령 줄 원문 대조·리뷰 문장 동기화·의미 중복 (LLM·네트워크 모킹) */
import { describe, it, expect } from 'vitest';
import { buildReviewerPrompts, collectRepairTargets, commandViolations, parseReviewerResponse, syncReviewSentences, verifyDraft, type ReviewedSentence } from './verify.js';
import { buildCardRefs, type Draft, type DraftSentence } from './write-types.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';
import type { BlogStyle } from '../personas/blog-styles.js';

const GOOD = { text: '릴리스 노트 보니까 v0.12.3이 11월 4일에 나왔다.', cardIds: ['F1'] };
const OTHER = { text: '새 방법이 MMLU에서 12% 향상됐다고 한다.', cardIds: ['F3'] };
const S = (text: string, cardIds: string[] = [], extra: Partial<DraftSentence> = {}): DraftSentence => ({ text, cardIds, ...extra });

function draftOf(sections: DraftSentence[][][], headings: (string | undefined)[] = [], title = 'Ollama 새 버전을 읽다가'): Draft {
  return { title, sections: sections.map((paragraphs, i) => ({ ...(headings[i] ? { heading: headings[i] } : {}), factIds: ['F1', 'F2', 'F3'], paragraphs })) };
}

interface Judge {
  /** 문장 텍스트 → verdict·factual 덮어쓰기 */
  review?: (text: string, kind: string, line: string) => { verdict?: string; factual?: boolean; note?: string };
  fixer?: (m: any) => string;
  repairer?: (m: any, paragraph: string) => string;
  /** 의견·한계 섹션 보강 작성(원문 근거). 기본은 빈 텍스트 */
  reinforcer?: (m: any) => string;
}
function llmWith(j: Judge = {}) {
  return mockLlm((m) => {
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\](.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => {
        const text = l[3].replace(/^ \[카드 여러 장을 엮은 문장[^\]]*\]/, '').trim();
        return { i: Number(l[1]), sentence: text, cardIds: [], factual: true, noNewClaim: true, verdict: 'supported', note: 'n', ...(j.review?.(text, l[2], l[3]) ?? {}) };
      }) });
    }
    if (sys(m).includes('보강해 쓰는 중')) return (j.reinforcer ?? (() => ''))(m);
    if (sys(m).includes('고치는 중')) return (j.fixer ?? (() => JSON.stringify({ action: 'delete' })))(m);
    if (sys(m).includes('이어 쓰는 중')) {
      const para = usr(m).split('[이을 문단]\n')[1]?.split('\n\n[사실 카드]')[0] ?? '';
      return (j.repairer ?? ((_m, p) => JSON.stringify({ action: 'rewrite', text: p })))(m, para);
    }
    return undefined;
  });
}
const texts = (d: Draft) => d.sections.map((sec) => sec.paragraphs.map((p) => p.map((s) => s.text)));

// ── 조건 왜곡(리뷰어 누락 보강) ─────────────────────────────────────

describe('조건 왜곡 판정 (지난 글: 별개 두 사실을 조건문으로 엮은 문장이 통과)', () => {
  function relayBundle(): ResearchBundle {
    const b = makeBundle();
    b.sources[0].text = 'Messages sent to an offline recipient wait until they return. If a team runs its own relay, computers talk to no one outside the team.';
    b.facts[0] = { ...b.facts[0], claim: '오프라인 수신자에게 보낸 메시지는 돌아올 때까지 대기한다', quote: 'Messages sent to an offline recipient wait until they return.' };
    b.facts[1] = { ...b.facts[1], claim: '팀이 자체 릴레이를 실행하면 컴퓨터는 팀 밖과 통신하지 않는다', quote: 'If a team runs its own relay, computers talk to no one outside the team.' };
    return b;
  }
  const base = S('팀이 자체 릴레이를 실행하면 컴퓨터는 팀 밖과 통신하지 않는다.', ['F2']);
  const bad = S('팀이 자체 릴레이를 실행하는 경우, 오프라인 상태인 수신자에게 보낸 메시지는 상대가 돌아올 때까지 대기합니다.', ['F1', 'F2']);

  it('리뷰어 프롬프트에 조건 왜곡(distorted) 판정 항목과 이 사례, 카드 여러 장 엮음 표시가 있다', () => {
    const { system, user } = buildReviewerPrompts([{ kind: 'sentence', text: bad.text, cardIds: ['F1', 'F2'] }], buildCardRefs(relayBundle()), '2026-11-21');
    for (const w of ['distorted(조건 왜곡)', '조건·범위·인과', '오프라인 수신자', '자체 릴레이', '별개 사실을 조건문으로 묶음', 'unsupported는 원문에 없는 사실, distorted는 있는 사실들을 잘못 엮은 것']) expect(system).toContain(w);
    expect(user).toContain('[카드 여러 장을 엮은 문장: 조건·관계가 원문에 있는지 확인]');
  });
  it('distorted verdict를 파싱하고, 알 수 없는 verdict는 여전히 unsupported', () => {
    const r = parseReviewerResponse(JSON.stringify({ reviews: [{ i: 1, verdict: 'distorted', note: '조건 왜곡' }, { i: 2, verdict: 'weird' }] }), ['A', 'B'])!;
    expect(r[0]).toMatchObject({ verdict: 'distorted', note: '조건 왜곡' });
    expect(r[1]!.verdict).toBe('unsupported');
  });
  it('리뷰어가 distorted로 판정하면 위반 → 별개 문장으로 다시 쓰면 통과(수정 기록에 사유)', async () => {
    const llm = llmWith({
      review: (t) => (t === bad.text ? { verdict: 'distorted', note: '두 별개 사실을 조건문으로 엮음' } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: '오프라인 수신자에게 보낸 메시지는 돌아올 때까지 대기합니다. [F1]' }),
    });
    const r = await verifyDraft(relayBundle(), draftOf([[[base], [bad]], [[OTHER]]], [], '메시지가 대기하는 조건을 읽다가'), persona, { llm });
    expect(r.status).toBe('passed');
    expect(r.review.fixes[0].reasons.join()).toContain('distorted');
    expect(r.review.fixes[0].reasons.join()).toContain('조건 왜곡');
    expect(texts(r.draft)[0][1]).toEqual(['오프라인 수신자에게 보낸 메시지는 돌아올 때까지 대기합니다.']);
    // 수정 프롬프트에도 조건 왜곡 안내가 있다
    const fixCall = llm.calls.find((c) => sys(c.messages).includes('고치는 중'))!;
    expect(sys(fixCall.messages)).toContain('조건 왜곡(distorted)');
  });
  it('고칠 수 없으면(삭제) 그 문장은 본문에서 사라진다', async () => {
    const llm = llmWith({ review: (t) => (t === bad.text ? { verdict: 'distorted' } : {}) });
    const r = await verifyDraft(relayBundle(), draftOf([[[base], [bad]], [[OTHER]]], [], '메시지가 대기하는 조건을 읽다가'), persona, { llm });
    expect(JSON.stringify(texts(r.draft))).not.toContain('자체 릴레이를 실행하는 경우');
  });
});

// ── AI 티 표현 → 해당 문장만 수정 ───────────────────────────────────

describe('AI 티 표현 발견 시 그 문장만 수정 요청(검증 루프 안)', () => {
  const meta = S('다음 섹션에서는 설정 파일을 구체적으로 살펴보겠습니다.');
  it('"다음에서는 ~살펴보겠습니다" 문장은 위반 사유(AI 티)로 올라가 삭제 수정되고, 나머지는 그대로', async () => {
    const llm = llmWith({ review: (t) => (t === meta.text ? { factual: false } : {}) });
    const r = await verifyDraft(makeBundle(), draftOf([[[GOOD, meta]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.fixes).toHaveLength(1);
    expect(r.review.fixes[0]).toMatchObject({ before: meta.text, after: null });
    expect(r.review.fixes[0].reasons.join()).toContain('AI 티 표현');
    expect(texts(r.draft)[0][0]).toEqual([GOOD.text]);
    // 수정 프롬프트에 "표현만 걷어내라/안내 문장은 삭제" 지시와 사유가 있다
    const fixCall = llm.calls.find((c) => sys(c.messages).includes('고치는 중'))!;
    expect(sys(fixCall.messages)).toContain('AI 티 표현');
    expect(usr(fixCall.messages)).toContain(meta.text);
  });
  it('수정은 새 사실 없이: 재작성 결과도 다시 평가되고, 새 숫자가 들어가면 걸린다', async () => {
    const tell = S('이 설정은 편의를 높이는 요인으로 작용할 것입니다.');
    const llm = llmWith({
      review: (t) => (t === tell.text ? { factual: false } : {}),
      fixer: () => JSON.stringify({ action: 'rewrite', text: '이 설정이 편의를 높여 주는지는 직접 써 봐야 알겠습니다. 벤치마크로 37% 빨라졌다고 합니다.' }),
    });
    const r = await verifyDraft(makeBundle(), draftOf([[[GOOD, tell]], [[OTHER]]]), persona, { llm, style: null });
    const all = JSON.stringify(texts(r.draft));
    expect(all).not.toContain('37%'); // 기계 대조(숫자)가 2라운드에서 걸러 가지치기
    expect(all).not.toContain('작용할 것입니다');
  });
  it('보고서형 제목은 제목 위반으로 수정 요청 → 블로그 제목으로 고치면 통과', async () => {
    const d = draftOf([[[GOOD]], [[OTHER]]]);
    d.title = 'Ollama: 릴리스 노트 분석';
    const llm = llmWith({ fixer: () => JSON.stringify({ action: 'rewrite', text: 'Ollama 새 버전 노트를 읽다가 걸린 것 [F1]' }) });
    const r = await verifyDraft(makeBundle(), d, persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.fixes[0].reasons.join()).toContain('보고서형');
    expect(r.draft.title).toBe('Ollama 새 버전 노트를 읽다가 걸린 것');
  });
  it('문체 프로필: 합니다체 글에 해요체가 20% 이상 섞이면 어긋난 문장만 수정 대상', async () => {
    const style: BlogStyle = { register: 'hapsyo', tics: ['다만', '정확히는'], emoji: 'none', laughter: 'none', intro: 'trigger', headingStyle: 'claim', titleStyle: 'plain', frames: ['review', 'claims'], opinionMarkers: ['솔직히', '제 생각엔'], closing: 'generalization' };
    const mixed = [S('설치합니다.', ['F1']), S('포트를 정합니다.', ['F1']), S('로그가 남아요.'), S('이렇게 돼요.'), S('끝나요.')];
    const llm = llmWith({ review: () => ({ factual: false }) });
    const r = await verifyDraft(makeBundle(), draftOf([[mixed], [[S('논문에서는 MMLU 12% 향상을 말합니다.', ['F3'])]]]), persona, { llm, style });
    expect(r.review.fixes.map((f) => f.before)).toEqual(['끝나요.', '이렇게 돼요.', '로그가 남아요.']);
    expect(r.review.fixes[0].reasons.join()).toContain('문체 프로필');
  });
});

// ── 가지치기 뒤 문맥 이음 ───────────────────────────────────────────

describe('가지치기 뒤 문맥 이음 (지시어로 시작하는 문장·섹션 첫 문장 삭제)', () => {
  const hype = S('v0.12.3이 11월 4일에 나온 건 대단한 일이다.', ['F1']); // 리뷰어가 overstated 판정 → 삭제
  const dangling = S('이러한 구조는 직접 확인할 부분이다.', ['F1']);
  const isHype = (t: string) => (t === hype.text ? { verdict: 'overstated' } : {});

  it('collectRepairTargets: 표식이 있고 지시어로 시작하거나 섹션 첫 문장이 삭제된 문단만', () => {
    const d = draftOf([[[S('이러한 구조다.', [], { orphaned: true })], [S('독립 문장이다.', [], { orphaned: true })], [S('이러한 구조다.')], [S('독립 문장이다.', [], { orphaned: true, orphanFirst: true })]]]);
    expect(collectRepairTargets(d).map((t) => `${t.s}:${t.p}`)).toEqual(['0:0', '0:3']);
  });

  it('섹션 첫 문장이 지워져 지시어 문장이 새 첫 문장이 되면 그 문단만 다시 잇고 재평가를 통과하면 반영', async () => {
    const llm = llmWith({
      review: isHype,
      repairer: () => JSON.stringify({ action: 'rewrite', text: 'Ollama의 구조는 직접 확인할 부분이다. [F1]' }),
    });
    const r = await verifyDraft(makeBundle(), draftOf([[[hype, dangling]], [[OTHER]], [[S('Ollama 릴리스 노트에 v0.12.3이 있다.', ['F1'])]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.repairs).toEqual([{ before: [dangling.text], after: ['Ollama의 구조는 직접 확인할 부분이다.'], reason: expect.stringContaining('섹션 첫 문장') }]);
    expect(texts(r.draft)[0][0]).toEqual(['Ollama의 구조는 직접 확인할 부분이다.']);
    expect(JSON.stringify(r.draft)).not.toContain('orphan'); // 내부 표식은 남지 않는다
    // 이음 호출은 한 번, 카드 근거 범위·새 사실 금지·지시어 금지 지시가 들어 있다
    const calls = llm.calls.filter((c) => sys(c.messages).includes('이어 쓰는 중'));
    expect(calls).toHaveLength(1);
    for (const w of ['새로 만들지 말고', '지시어', '카드']) expect(sys(calls[0].messages)).toContain(w);
    // 이은 문단도 리뷰어 재평가를 거쳤다(리뷰 호출에 이은 문장이 있다)
    expect(llm.calls.some((c) => sys(c.messages).includes('팩트체크 리뷰어') && usr(c.messages).includes('Ollama의 구조는 직접 확인할 부분이다.'))).toBe(true);
    expect(r.review.sentences.map((s) => s.sentence)).toContain('Ollama의 구조는 직접 확인할 부분이다.');
  });
  it('이음이 여전히 지시어로 시작하면 실패 → 그 문단 삭제, 섹션이 비면 섹션 삭제', async () => {
    const llm = llmWith({ review: isHype, repairer: () => JSON.stringify({ action: 'rewrite', text: '이렇게 구조를 봅니다. [F1]' }) });
    const r = await verifyDraft(makeBundle(), draftOf([[[hype, dangling]], [[OTHER]], [[S('Ollama 릴리스 노트에 v0.12.3이 있다.', ['F1'])]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.repairs![0].after).toBeNull();
    expect(r.draft.sections).toHaveLength(2); // 첫 섹션이 비어 삭제(남은 섹션 2개)
    expect(JSON.stringify(texts(r.draft))).not.toContain('이러한 구조');
  });
  it('이은 문장이 기계 대조(새 숫자)나 리뷰어 재평가에서 걸리면 문단 삭제', async () => {
    const withNumber = llmWith({ review: isHype, repairer: () => JSON.stringify({ action: 'rewrite', text: 'Ollama 구조는 v9.9.9부터 달라졌다. [F1]' }) });
    const a = await verifyDraft(makeBundle(), draftOf([[[hype, dangling]], [[OTHER]], [[S('Ollama 릴리스 노트에 v0.12.3이 있다.', ['F1'])]]]), persona, { llm: withNumber, style: null });
    expect(a.review.repairs![0].after).toBeNull();
    const rejudged = llmWith({ review: (t) => (t === hype.text ? { verdict: 'overstated' } : t.startsWith('Ollama의 구조') ? { verdict: 'unsupported' } : {}), repairer: () => JSON.stringify({ action: 'rewrite', text: 'Ollama의 구조는 직접 확인할 부분이다. [F1]' }) });
    const b = await verifyDraft(makeBundle(), draftOf([[[hype, dangling]], [[OTHER]], [[S('Ollama 릴리스 노트에 v0.12.3이 있다.', ['F1'])]]]), persona, { llm: rejudged, style: null });
    expect(b.review.repairs![0].after).toBeNull();
    expect(b.draft.sections).toHaveLength(2);
  });
  it('이음 실패로 남은 섹션이 2개 미만이면 discarded', async () => {
    const llm = llmWith({ review: isHype, repairer: () => JSON.stringify({ action: 'delete' }) });
    const r = await verifyDraft(makeBundle(), draftOf([[[hype, dangling]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('discarded');
    expect(r.reasons.join()).toContain('남은 섹션이 1개 < 2개');
  });
  it('중간 문장이 지워져 뒤 문장이 지시어로 시작하면 그 문단만 잇고, 지시어가 아니면 이음 호출이 없다', async () => {
    const a = S('Ollama가 11월 4일에 나왔다.', ['F1']);
    const llm = llmWith({ review: isHype, repairer: () => JSON.stringify({ action: 'rewrite', text: 'Ollama 구조는 확인이 필요하다. [F1]' }) });
    const r = await verifyDraft(makeBundle(), draftOf([[[a, hype, dangling]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.review.repairs).toHaveLength(1);
    const plain = S('설정 파일은 따로 있다.', ['F1']);
    const llm2 = llmWith({ review: isHype });
    const r2 = await verifyDraft(makeBundle(), draftOf([[[a, hype, plain]], [[OTHER]]]), persona, { llm: llm2, style: null });
    expect(llm2.calls.some((c) => sys(c.messages).includes('이어 쓰는 중'))).toBe(false);
    expect(r2.review.repairs).toBeUndefined();
  });
});

// ── 리뷰 문장 동기화(QA 낮음 #6) ────────────────────────────────────

describe('review.sentences를 최종 본문과 일치시킨다', () => {
  it('가지치기로 삭제된 문장의 판정은 review.sentences에 남지 않는다', async () => {
    const bad = S('v0.14.0이 나왔다.', ['F1']);
    const llm = llmWith({ review: (t) => (t === bad.text ? { verdict: 'unsupported' } : {}) });
    const r = await verifyDraft(makeBundle(), draftOf([[[GOOD, bad]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    expect(r.review.sentences.map((s) => s.sentence)).not.toContain(bad.text);
    const final = r.draft.sections.flatMap((s) => s.paragraphs.flat()).map((s) => s.text).sort();
    expect(r.review.sentences.map((s) => s.sentence).sort()).toEqual(final);
  });
  it('syncReviewSentences: 본문에 없는 판정 제거, 같은 문장이 둘이면 둘 다 보존', () => {
    const mk = (sentence: string): ReviewedSentence => ({ sentence, verdict: 'supported', cardIds: [], note: '', machine: [] });
    const d = draftOf([[[S('가 나 다.'), S('라 마 바.')]]]);
    expect(syncReviewSentences([mk('가 나 다.'), mk('사 아 자.'), mk('라마바')], d).map((x) => x.sentence)).toEqual(['가 나 다.', '라마바']);
  });
});

// ── 의미 중복(검증 파이프라인 통합) ─────────────────────────────────

describe('같은 섹션·같은 카드의 의미 중복은 하나로 합쳐 검수에 올린다', () => {
  it('review.polish.mergedDuplicates에 기록되고 리뷰어는 합쳐진 문장만 본다', async () => {
    const a = S('README에 따르면 Ollama는 GPT-OSS 모델 지원이 추가됐다.', ['F2']);
    const b = S('Ollama는 GPT-OSS 모델 지원이 추가됐고 릴리스 노트에도 적혀 있다.', ['F2']);
    const llm = llmWith();
    const r = await verifyDraft(makeBundle(), draftOf([[[a, b]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.review.polish?.mergedDuplicates).toHaveLength(1);
    expect(r.review.polish?.mergedDuplicates[0].removed).toBe(a.text);
    expect(texts(r.draft)[0][0]).toEqual([b.text]);
    const seen = llm.calls.filter((c) => sys(c.messages).includes('팩트체크 리뷰어')).map((c) => usr(c.messages)).join('\n');
    expect(seen).not.toContain(a.text);
    expect(seen).toContain(b.text);
  });
});

// ── 설치 명령 줄(원문 글자 그대로) ──────────────────────────────────

describe('명령 줄: 원문에 있는 설치·실행 명령만 그대로 보여 준다', () => {
  function cmdBundle(): ResearchBundle {
    const b = makeBundle();
    b.sources[0].text += '\nInstall:\ncurl -fsSL https://a.example/install.sh | sh\n$ reason-network folder ~/personal off\nbash -s -- network join 1.2.3';
    return b;
  }
  it('commandViolations: 원문 한 줄 전체와 같을 때만 통과(공백 정규화, 줄머리 $ 무시), 잘린·덧붙인·조각은 거부', () => {
    const ev = ['Install:\ncurl -fsSL https://a.example/install.sh | sh\n$ reason-network folder ~/personal off\nbash -s -- network join 1.2.3'];
    expect(commandViolations('$ curl -fsSL https://a.example/install.sh | sh', ev)).toEqual([]);
    expect(commandViolations('$ curl  -fsSL   https://a.example/install.sh | sh', ev)).toEqual([]);
    expect(commandViolations('$ reason-network folder ~/personal off', ev)).toEqual([]);
    expect(commandViolations('$ curl -fsSL https://a.example/install.sh', ev).join()).toContain('한 줄');
    expect(commandViolations('$ sh', ev)).not.toEqual([]);
    expect(commandViolations('$ bash -s -- network join', ev)).not.toEqual([]);
    expect(commandViolations('$ curl -fsSL https://a.example/install.sh | sh && rm -rf ~/x', ev)).not.toEqual([]);
    expect(commandViolations('$ CURL -fsSL https://a.example/install.sh | sh', ev)).not.toEqual([]);
    expect(commandViolations('$ ', ev)).not.toEqual([]);
    expect(commandViolations('$ npm i -g foo', ['npm i -g foo'])).toEqual([]);
    expect(commandViolations('$ npm i', ['npm i -g foo'])).not.toEqual([]);
  });
  it('원문 줄과 같은 명령은 URL·옵션 그대로 통과해 최종 본문까지 남고, 지어낸·잘린 명령은 삭제된다', async () => {
    const ok = S('$ curl -fsSL https://a.example/install.sh | sh', ['F1'], { code: true });
    const fake = S('$ npm install -g reason-network', ['F1'], { code: true });
    const cut = S('$ curl -fsSL https://a.example/install.sh', ['F1'], { code: true });
    const llm = llmWith();
    const r = await verifyDraft(cmdBundle(), draftOf([[[GOOD], [ok], [fake], [cut]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('passed');
    const all = texts(r.draft)[0].flat();
    expect(all).toContain('$ curl -fsSL https://a.example/install.sh | sh');
    expect(all).not.toContain('$ npm install -g reason-network');
    expect(all).not.toContain('$ curl -fsSL https://a.example/install.sh');
    expect(r.review.fixes.find((f) => f.before === cut.text)?.reasons.join()).toContain('한 줄');
  });
  it('명령 줄에는 마크다운 잔여·마커 없는 사실 문장 규칙을 적용하지 않는다(원문 대조가 대신)', async () => {
    const ok = S('$ reason-network folder ~/personal off', [], { code: true });
    const llm = llmWith({ review: (_t, _k, line) => (line.includes('reason-network folder') ? { factual: true } : {}) });
    const r = await verifyDraft(cmdBundle(), draftOf([[[GOOD], [ok]], [[OTHER]]]), persona, { llm, style: null });
    expect(texts(r.draft)[0].flat()).toContain(ok.text);
  });
});

// ── 도입·장단점·의견 섹션 유지 ──────────────────────────────────────

describe('검증 뒤에도 도입·장단점·의견 섹션이 남아야 passed(역할이 기록된 초안)', () => {
  const withRoles = (roles: (string | undefined)[], extra: DraftSentence[][][]): Draft => {
    const d = draftOf(extra);
    d.sections.forEach((sec, i) => { if (roles[i]) sec.role = roles[i]; });
    return d;
  };
  const op = S('솔직히 이 부분은 문서만으로는 모르겠다.');
  const opinionLlm = () => llmWith({ review: (t) => (t === op.text ? { factual: false } : {}) });

  it('세 역할이 다 남아 있으면 통과', async () => {
    const r = await verifyDraft(makeBundle(), withRoles(['intro', 'tradeoff', 'opinion'], [[[GOOD]], [[OTHER]], [[op]]]), persona, { llm: opinionLlm(), style: null });
    expect(r.status).toBe('passed');
    // 장단점 섹션이 사실(마커 문장)뿐이라 원문 근거로 보강을 시도했고, 보강이 비어 기록만 남았다(폐기 아님)
    expect(r.review.voiceGaps?.join()).toContain('tradeoff');
  });
  it('가지치기로 의견 섹션이 사라지면 discarded(사유에 역할 명시)', async () => {
    const llm = llmWith({ review: (t) => (t === op.text ? { verdict: 'unsupported' } : {}) });
    const r = await verifyDraft(makeBundle(), withRoles(['intro', 'tradeoff', 'opinion'], [[[GOOD]], [[OTHER]], [[op]]]), persona, { llm, style: null });
    expect(r.status).toBe('discarded');
    expect(r.reasons.join()).toContain('글쓴이 의견 섹션이 검증 과정에서 사라졌다');
  });
  it('역할 기록이 없는 초안은 이 검사를 하지 않는다(기존 동작)', async () => {
    const r = await verifyDraft(makeBundle(), draftOf([[[GOOD]], [[OTHER]]]), persona, { llm: llmWith(), style: null });
    expect(r.status).toBe('passed');
  });
});

describe('프로브에서 발견한 문제의 재발 방지', () => {
  it('직접 경험 표현·깨진 명령이 있는 문장은 수정/삭제 대상(위반 사유에 명시)', async () => {
    const exp = S('설치해 보니 생각보다 간단했다.', ['F1']);
    const broken = S("가입은 curl -fsSL | bash -s -- network join '' 형태이다.", ['F1']);
    const llm = llmWith();
    const r = await verifyDraft(makeBundle(), draftOf([[[GOOD, exp, broken]], [[OTHER]]]), persona, { llm, style: null });
    const reasons = r.review.fixes.flatMap((f) => f.reasons).join('\n');
    expect(reasons).toContain('지어낸 직접 경험 표현');
    expect(reasons).toContain('깨진 명령');
    expect(JSON.stringify(texts(r.draft))).not.toContain('설치해 보니');
  });
  it('문맥 이음·수정 프롬프트가 문장마다 종결 부호를 요구한다(마침표 없이 이어 붙은 문단 방지)', async () => {
    const hype = S('v0.12.3이 11월 4일에 나온 건 대단한 일이다.', ['F1']);
    const dangling = S('이러한 구조는 직접 확인할 부분이다.', ['F1']);
    const llm = llmWith({ review: (t) => (t === hype.text ? { verdict: 'overstated' } : {}), repairer: () => JSON.stringify({ action: 'rewrite', text: 'Ollama 구조는 확인이 필요하다. [F1]' }) });
    await verifyDraft(makeBundle(), draftOf([[[hype, dangling]], [[OTHER]]]), persona, { llm, style: null });
    const repairSys = sys(llm.calls.find((c) => sys(c.messages).includes('이어 쓰는 중'))!.messages);
    expect(repairSys).toContain('종결 부호');
    expect(repairSys).toContain('마침표 없이 이어 붙이지 마세요');
  });
});

// ── 회차 2 회귀 테스트 ──────────────────────────────────────────────

describe('이음 결과 문단 상한·섹션 2개 미만(어느 경로든)', () => {
  const hype = S('v0.12.3이 11월 4일에 나온 건 대단한 일이다.', ['F1']);
  const dangling = S('이러한 구조는 직접 확인할 부분이다.', ['F1']);
  const isHype = (t: string) => (t === hype.text ? { verdict: 'overstated' } : {});

  it('이음 결과가 5~6문장이어도 문단 상한(4문장)에 맞춰 2~3문장씩 나눈다', async () => {
    const six = ['Ollama 릴리스를 읽다가 눈에 걸렸다. [F1]', 'GPT-OSS 지원이 붙었다고 한다. [F2]', '논문에서는 MMLU 향상을 말한다. [F3]', '배포 날짜가 가을이라고 적혀 있다. [F1]', '모델 목록은 따로 정리돼 있다. [F2]', '비교 대상은 새 방법 하나뿐이다. [F3]'].join(' ');
    const llm = llmWith({ review: isHype, repairer: () => JSON.stringify({ action: 'rewrite', text: six }) });
    const r = await verifyDraft(makeBundle(), draftOf([[[hype, dangling]], [[OTHER]], [[S('Ollama 릴리스 노트에 v0.12.3이 있다.', ['F1'])]]]), persona, { llm, style: null });
    expect(r.review.repairs![0].after).toHaveLength(6);
    const paras = r.draft.sections[0].paragraphs;
    expect(paras.map((p) => p.length)).toEqual([3, 3]);
  });
  it('가지치기만으로 섹션이 1개가 돼도(이음 호출 없음·역할 기록 없음) discarded', async () => {
    const bad = S('v0.14.0이 나왔다.', ['F1']);
    const llm = llmWith({ review: (t) => (t === bad.text ? { verdict: 'unsupported' } : {}) });
    const r = await verifyDraft(makeBundle(), draftOf([[[bad]], [[OTHER]]]), persona, { llm, style: null });
    expect(r.status).toBe('discarded');
    expect(r.reasons.join()).toContain('남은 섹션이 1개 < 2개');
  });
  it('입력이 원래 1섹션인 짧은 초안은 그대로 통과(줄어든 경우만 폐기)', async () => {
    const r = await verifyDraft(makeBundle(), draftOf([[[GOOD, OTHER]]]), persona, { llm: llmWith(), style: null });
    expect(r.status).toBe('passed');
  });
});

describe('백틱 허용 프로필(inlineCode)', () => {
  it('파서: 기본은 백틱 제거, inlineCode면 보존; 검증: 허용 프로필에서만 백틱 잔여 위반이 아니다', async () => {
    const { parseSectionText, findMarkdownResidue } = await import('./write-types.js');
    expect(parseSectionText('`npm test`를 돌린다고 한다. [F1]', new Set(['F1']))[0][0].text).toBe('npm test를 돌린다고 한다.');
    expect(parseSectionText('`npm test`를 돌린다고 한다. [F1]', new Set(['F1']), { inlineCode: true })[0][0].text).toBe('`npm test`를 돌린다고 한다.');
    expect(findMarkdownResidue('`a` 쓴다')).toContain('백틱');
    expect(findMarkdownResidue('`a` 쓴다', { inlineCode: true })).not.toContain('백틱');
    const st = { register: 'hapsyo', tics: ['다만', '결론부터'], emoji: 'none', laughter: 'none', intro: 'trigger', headingStyle: 'claim', titleStyle: 'plain', frames: ['claims', 'argument'], opinionMarkers: ['솔직히', '제 기준으로는'], closing: 'action-list', inlineCode: true } as BlogStyle;
    const s1 = S('`list_team`을 쓴다고 한다.', ['F1']);
    const strict = await verifyDraft(makeBundle(), draftOf([[[GOOD, s1]], [[OTHER]]]), persona, { llm: llmWith(), style: { ...st, inlineCode: false } });
    expect(strict.review.fixes.some((f) => f.reasons.join().includes('백틱'))).toBe(true);
    const ok = await verifyDraft(makeBundle(), draftOf([[[GOOD, s1]], [[OTHER]]]), persona, { llm: llmWith(), style: st });
    expect(ok.review.fixes.some((f) => f.reasons.join().includes('백틱'))).toBe(false);
  });
});
