/** ai-social-late-merge: 출처 표기·용어 부정·이름 표기 차이 손실 오판 교정, 손실 거절 병합 재시도·축약, 보강 절 사실 문장 제거 */
import { describe, it, expect } from 'vitest';
import { dropPlainFactSentences, planFactMoves, extractQualifiers, lostQualifiers, markersKept, mergeLosses, trimmedLoss, verifyDraft } from './verify.js';
import type { Draft, DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { ResearchBundle } from './types.js';

const S = (text: string, srcIds: string[] = [], cardIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });

// 실측(A3qiz17fMSw) 문장
const E = 'API 측면에서는 llama.h에서 llama_set_warmup, 35개의 더 이상 사용되지 않는 함수, defrag_thold 및 --defrag-thold가 제거되었습니다.';
const L = '릴리스 노트에 따르면 35개의 deprecated 함수와 llama_set_warmup이 제거되었고, 이미지·오디오 코드가 mtmd로 통합되었습니다.';
const MOE_E = '캐시가 가득 차서 필요한 전문가가 GPU 메모리에 없을 경우, 데이터를 GPU로 전송하는 대신 일부 연산을 CPU로 넘길 수 있습니다';
const MOE_L = 'MoE 캐시에서 GPU 메모리에 없는 expert는 CPU로 연산이 넘어가는데, 이 경로가 실제로 얼마나 효율적인지는 문서상으로는 확인되지 않습니다.';

describe('손실 오판 교정', () => {
  it('출처 표기 "~에 따르면/~에 의하면"은 조건이 아니다', () => {
    expect(extractQualifiers(L).filter((x) => x.category === 'condition')).toHaveLength(0);
    expect(extractQualifiers('문서에 의하면 지원합니다.').filter((x) => x.category === 'condition')).toHaveLength(0);
    // 진짜 조건은 그대로 잡는다
    expect(extractQualifiers('캐시가 가득 차면 느려집니다.').some((x) => x.category === 'condition')).toBe(true);
    expect(extractQualifiers('GPU 메모리에 없을 경우 CPU로 넘깁니다.').some((x) => x.category === 'condition')).toBe(true);
  });

  it('실측 쌍: 병합문이 "따르면"을 빼고 deprecated로 바꿔도 부정·조건 손실이 아니다', () => {
    const merged = 'API 측면에서는 llama.h에서 llama_set_warmup, 35개의 deprecated 함수, defrag_thold 및 --defrag-thold가 제거되었고, 이미지·오디오 코드가 mtmd로 통합되었습니다.';
    expect(mergeLosses([E, L], merged)).toEqual([]);
    // 폐기·사용 중단 표현도 같은 부정으로 본다
    expect(lostQualifiers(E, 'llama.h에서 35개의 폐기된 함수가 제거되었습니다.')).toEqual([]);
    expect(lostQualifiers(E, 'llama.h에서 35개의 사용 중단 함수가 제거되었습니다.')).toEqual([]);
  });

  it('진짜 부정·조건 손실은 계속 거절한다', () => {
    expect(lostQualifiers('이 경로는 효율적이지 않습니다.', '이 경로는 효율적입니다.')).toEqual(['부정 "않습니다"']);
    expect(lostQualifiers('캐시가 가득 차면 CPU로 넘깁니다.', '캐시가 가득 차서 CPU로 넘깁니다.').join()).toContain('조건');
    // 용어 부정이 있어도 다른 진짜 부정이 사라지면 거절
    expect(lostQualifiers('35개의 더 이상 사용되지 않는 함수는 문서에 없습니다.', '35개의 deprecated 함수는 문서에 있습니다.').join()).toContain('부정');
    // 용어 대응 표현 없이 부정이 사라진 경우도 거절
    expect(lostQualifiers(E, 'llama.h에서 35개의 함수가 제거되었습니다.').join()).toContain('부정');
  });

  it('용어 대응 부정 면제는 같은 대상에만: 다른 대상의 폐기 표현은 진짜 부정 손실을 가리지 못한다', () => {
    const o = '이 경로는 사용되지 않습니다. 오래된 파일은 폐기됩니다.';
    expect(lostQualifiers(o, '이 경로는 동작합니다. 오래된 파일은 폐기됩니다.').join()).toContain('부정');
    // 같은 대상(경로)을 폐기로 바꿔 쓰면 면제
    expect(lostQualifiers(o, '이 경로는 폐기됩니다. 오래된 파일은 폐기됩니다.')).toEqual([]);
  });

  it('대상 판정은 일반 명사가 아니라 수식어·이름까지: A 함수/B 함수는 다른 대상이라 면제하지 않는다', () => {
    const o = 'A 함수는 사용되지 않습니다. B 함수는 지원됩니다.';
    expect(lostQualifiers(o, 'A 함수는 동작합니다. B 함수는 폐기되었습니다.').join()).toContain('부정');
    expect(lostQualifiers(o, 'A 함수는 폐기되었습니다. B 함수는 지원됩니다.')).toEqual([]);
    expect(lostQualifiers('이 기능은 지원되지 않습니다. 그 옵션은 폐기되었습니다.', '이 기능은 동작합니다. 그 옵션은 폐기되었습니다.').join()).toContain('부정');
  });

  it('실측 MoE 쌍: 병합문이 MoE를 전문가 혼합 표기로 남기면 이름 손실이 아니다', () => {
    const merged = '전문가 혼합 캐시에서 GPU 메모리에 없는 전문가는 CPU로 연산을 넘길 수 있으나, 이 경로의 효율은 문서상으로 확인되지 않습니다.';
    expect(mergeLosses([MOE_E, MOE_L], merged).filter((x) => x.startsWith('이름'))).toEqual([]);
    expect(mergeLosses([MOE_E, MOE_L], 'MoE 캐시에서 일부 연산을 CPU로 넘길 수 있습니다.').filter((x) => x.startsWith('이름'))).toEqual([]);
    // "전문가"만으로는 MoE 약어를 대신하지 않는다(좁힘)
    expect(mergeLosses([MOE_L], '전문가 캐시에서 GPU 메모리에 없는 것은 CPU로 연산이 넘어갑니다.')).toContain('이름 "MoE"');
    expect(mergeLosses([MOE_L], 'Mixture of Experts 캐시에서 GPU 메모리에 없는 것은 CPU로 연산이 넘어갑니다.').filter((x) => x.startsWith('이름'))).toEqual([]);
    // 대응 표기가 전혀 없으면 여전히 이름 손실
    expect(mergeLosses(['Mixtral 모델을 씁니다.'], '모델을 씁니다.')).toContain('이름 "Mixtral"');
  });
});

describe('trimmedLoss: 뒤 문장 축약 검사', () => {
  const trimmed = '이미지·오디오 코드가 mtmd로 통합되었습니다. [S1]';
  it('앞 문장과 겹치는 부분을 빼고 고유 정보(mtmd 통합)를 남기면 통과', () => {
    expect(trimmedLoss(E, L, trimmed)).toEqual([]);
    expect(markersKept(S(L, ['S1']), trimmed)).toBe(true);
  });
  it('뒤 문장 고유 정보(mtmd)나 앞 문장에도 없는 숫자를 빼면/만들면 거절', () => {
    expect(trimmedLoss(E, L, '35개 함수가 제거되었습니다. [S1]').join()).toContain('mtmd'); // 고유 정보(mtmd 통합) 손실
    expect(trimmedLoss(E, L, '이미지·오디오 코드가 mtmd로 통합되었습니다. 36개 항목이 늘었습니다. [S1]').join()).toContain('36');
    // 뒤 문장의 진짜 부정이 축약에서 사라지면 거절
    expect(trimmedLoss(E, '이미지·오디오 코드가 mtmd로 통합되었습니다. 이 경로는 문서에서 확인되지 않습니다.', '이미지·오디오 코드가 mtmd로 통합되었습니다. [S1]').join()).toContain('손실');
  });
  it('선택·결합 관계를 바꾼 축약은 거절', () => {
    const later = '이미지 및 오디오 코드가 mtmd로 통합되었습니다.';
    expect(trimmedLoss(E, later, '이미지 또는 오디오 코드가 mtmd로 통합되었습니다. [S1]').join()).toContain('조건 관계 변형');
  });
  it('표식을 잃은 축약은 거절', () => {
    expect(markersKept(S(L, ['S1']), '이미지·오디오 코드가 mtmd로 통합되었습니다.')).toBe(false);
  });
});

describe('dropPlainFactSentences: 보강 tradeoff의 한계 신호 없는 사실 문장 제거', () => {
  const CI = 'CI 인프라 측면에서는 HF Buckets 및 HF Jobs를 사용해 마스터 브랜치에 반영된 모든 변경 사항에 대한 정확성을 보장하는 용량을 확장하고 있습니다.';
  const LIMIT = '성능 비교표는 공개되지 않았다고 명시하고 있습니다.';
  const VOICE = '이 경로가 실제로 얼마나 효율적인지는 걸립니다.';
  it('다른 문장에 이미 같은 정보가 있는 재진술 사실 문장만 버리고, 한계 문장·목소리 문장은 유지', () => {
    const out = dropPlainFactSentences([[S(CI, ['S1']), S(LIMIT, ['S1']), S(VOICE)]], `${CI} 다른 문장.`);
    expect(out.flat().map((x) => x.text)).toEqual([LIMIT, VOICE]);
  });
  it('다른 곳에 없는 고유 정보가 있는 사실 문장(CI 문장·mtmd 통합 문장)은 한계 신호가 없어도 남긴다', () => {
    const rest = `${E} 시맨틱 버저닝 도입은 예측 가능성을 높여줍니다.`;
    const paras = [[S(CI, ['S1']), S(L, ['S1']), S(VOICE)]];
    expect(dropPlainFactSentences(paras, rest).flat().map((x) => x.text)).toEqual([CI, L, VOICE]);
  });
  it('문장이 모두 사라지게 되면 원본 유지', () => {
    const only = [[S(CI, ['S1'])]];
    expect(dropPlainFactSentences(only, CI)).toBe(only);
  });
});

// ── 통합: restateLate 경로의 병합 재시도·축약 ──────────────────────────
const SRC1 = 'Every coding agent session shows up on the dashboard of every teammate.';
const SRC_REL = 'Release notes: llama.h removed llama_set_warmup, 35 deprecated functions, defrag_thold and --defrag-thold. Image and audio code was unified into mtmd.';
const URL1 = 'https://github.com/example/llama/releases/tag/v1.0.0';
function bundle(): ResearchBundle {
  return {
    category: 'local',
    topic: { title: 'llama', url: URL1, sourceId: 'github:example/llama', publishedAt: null },
    sources: [
      { url: URL1, title: 'Release notes', text: `${SRC1}\n${SRC_REL}\n${SRC_CI}`, images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'github:example/llama' },
      { url: 'https://blog.example/a', title: 'Blog', text: 'Setup takes one line in a terminal.', images: [], ogImage: null, siteName: null, publishedAt: null, sourceId: 'rss:blog' },
    ],
    facts: [
      { claim: '세션', quote: SRC1, url: URL1, sourceTitle: 'Release notes', publishedAt: null },
      { claim: '제거', quote: SRC_REL, url: URL1, sourceTitle: 'Release notes', publishedAt: null },
      { claim: '설치', quote: 'Setup takes one line in a terminal.', url: 'https://blog.example/a', sourceTitle: 'Blog', publishedAt: null },
    ],
  };
}
const DEF = '모든 팀원의 코딩 에이전트 세션이 대시보드에 보입니다.';
const UNRELATED = '설치는 터미널 한 줄이면 됩니다.';
const OPINION = '솔직히 이 변경이 직접 확인해 봐야 할 부분이라는 생각이 듭니다.';
const OPINION2 = '제 생각엔 팀에서 써 볼 만한지는 직접 확인한 뒤에 판단해야 합니다.';
const QUOTES: Record<string, { quote: string; sourceId: string }> = {
  [DEF]: { quote: SRC1, sourceId: 'S1' },
  [UNRELATED]: { quote: 'Setup takes one line in a terminal.', sourceId: 'S2' },
};
const GOOD_MERGE = 'API 측면에서는 llama.h에서 llama_set_warmup, 35개의 deprecated 함수, defrag_thold 및 --defrag-thold가 제거되었고, 이미지·오디오 코드가 mtmd로 통합되었습니다.';
const LOSSY_MERGE = 'llama.h에서 llama_set_warmup과 35개의 함수가 제거되었고, 이미지·오디오 코드가 mtmd로 통합되었습니다.'; // --defrag-thold 이름·deprecated 부정 손실
const TRIMMED = '이미지·오디오 코드가 mtmd로 통합되었습니다.';

function draft0(): Draft {
  return {
    title: 'llama를 읽다가',
    sections: [
      { role: 'intro', factIds: ['F1'], paragraphs: [[S(DEF, ['S1'])]] },
      { role: 'concept', heading: '제거된 API', factIds: ['F2'], paragraphs: [[S(E, ['S1']), S(UNRELATED, ['S2'])]] },
      { role: 'tradeoff', heading: '걸리는 점', factIds: ['F2'], paragraphs: [[S(OPINION), S(L, ['S1'])]] },
      { role: 'opinion', heading: '내 생각', factIds: ['F1'], paragraphs: [[S(OPINION2)]] },
    ],
  };
}
const SRC_CI = 'CI infrastructure uses HF Buckets and HF Jobs to scale capacity.';
const CI = 'CI 인프라 측면에서는 HF Buckets 및 HF Jobs를 사용해 용량을 확장하고 있습니다.';
const VOICE_R = '이 변경이 얼마나 부담이 될지는 걸립니다.';
const CI_BASE = 'CI 인프라 용량은 별도 빌드 서버에서 관리합니다.';
const TEAM = '팀원마다 대시보드에서 세션을 볼 수 있습니다.';
function llmFor(merger: (m: any) => string | undefined, trimmer: (m: any) => string | undefined, reinforce?: () => string) {
  const quoteOf = (text: string) => (text.includes('mtmd') || text.includes('llama') ? { quote: SRC_REL, sourceId: 'S1' } : text.startsWith('CI ') ? { quote: SRC_CI, sourceId: 'S1' } : text === TEAM ? { quote: SRC1, sourceId: 'S1' } : QUOTES[text]);
  return mockLlm((m) => {
    if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
    if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
    if (sys(m).includes('팩트체크 리뷰어')) {
      const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
      return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[4].trim(), verdict: 'supported', noNewClaim: true, factual: l[3] !== '없음', cardIds: [], note: 'n', ...(quoteOf(l[4].trim()) ?? {}) })) });
    }
    if (reinforce && sys(m).includes('다시 보강해 쓰는 중')) return reinforce();
    if (sys(m).includes('하나로 병합하는 중')) return merger(m);
    if (sys(m).includes('뒤 문장에서 앞 문장에 이미 있는 내용만')) return trimmer(m);
    if (sys(m).includes('이어 쓰는 중')) return JSON.stringify({ action: 'rewrite', text: '' });
    if (sys(m).includes('절 단위 편집')) {
      const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
      return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((l) => l.replace(/^\d+\. /, ''))) });
    }
    if (sys(m).includes('재진술 검수자')) {
      const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
      return JSON.stringify({ results: lines.map((l) => ({ id: Number(l[1]), action: l[3].startsWith('릴리스 노트에 따르면') ? 'merge' : 'keep' })) });
    }
    if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
    if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
    return undefined;
  });
}
const flat = (d: Draft) => d.sections.flatMap((s) => s.paragraphs.flat().map((x) => x.text));
const run = (l: ReturnType<typeof llmFor>) => verifyDraft(bundle(), draft0(), persona, { llm: l, style: null });

describe('restate 병합이 손실로 거절될 때 재병합·축약', () => {
  it('손실 사유를 준 재병합이 통과하면 두 문장이 하나로 합쳐진다', async () => {
    let n = 0;
    const l = llmFor((m) => { n++; return JSON.stringify({ action: 'rewrite', text: `${usr(m).includes('[재요청]') ? GOOD_MERGE : LOSSY_MERGE} [S1]` }); }, () => undefined);
    const r = await run(l);
    expect(n).toBe(2);
    const reretry = l.calls.find((c) => usr(c.messages).includes('[재요청]'))!;
    expect(usr(reretry.messages)).toContain('빠뜨렸습니다');
    const out = flat(r.draft);
    expect(out).toContain(GOOD_MERGE);
    expect(out).not.toContain(E);
    expect(out).not.toContain(L);
  });

  it('재병합도 거절이면 뒤 문장에서 겹침만 뺀 축약으로 처리: 35개 함수 사실은 1회만, mtmd 정보 보존', async () => {
    const l = llmFor(() => JSON.stringify({ action: 'rewrite', text: `${LOSSY_MERGE} [S1]` }), () => JSON.stringify({ action: 'rewrite', text: `${TRIMMED} [S1]` }));
    const r = await run(l);
    const out = flat(r.draft);
    expect(out).toContain(E);
    expect(out).toContain(TRIMMED);
    expect(out).not.toContain(L);
    expect(out.filter((t) => t.includes('35개')).length).toBe(1);
    expect(JSON.stringify(r.review.dedupTrace)).toContain('축약');
    expect(r.review.dedupTrace!.restate!.judged![0].outcome).toBe('merged');
  });

  it('축약이 고유 정보(mtmd)를 잃으면 원문 유지', async () => {
    const l = llmFor(() => JSON.stringify({ action: 'rewrite', text: `${LOSSY_MERGE} [S1]` }), () => JSON.stringify({ action: 'rewrite', text: '35개 함수가 제거되었습니다. [S1]' }));
    const r = await run(l);
    const out = flat(r.draft);
    expect(out).toContain(E);
    expect(out).toContain(L);
    expect(r.review.dedupTrace!.merges.some((x) => x.result === 'rejected' && x.reason?.includes('정보를 빠뜨림'))).toBe(true);
    // 거절된 병합문·재병합문·축약문 텍스트가 trace에 남는다
    const rej = r.review.dedupTrace!.merges.find((x) => x.result === 'rejected')!;
    expect(rej.candidates).toHaveLength(3);
    expect(rej.candidates![0]).toContain('llama_set_warmup');
    expect(rej.candidates![2]).toContain('35개 함수가 제거');
    expect(r.review.dedupTrace!.restate!.judged![0].candidates).toEqual(rej.candidates);
  });

  it('예산 가드: 판정 뒤 남은 호출이 재평가·이음 몫 + 복구 몫보다 적으면 재병합·축약을 생략하고 원문을 유지한다', async () => {
    const l = llmFor(() => JSON.stringify({ action: 'rewrite', text: `${LOSSY_MERGE} [S1]` }), () => JSON.stringify({ action: 'rewrite', text: `${TRIMMED} [S1]` }));
    const judged = () => l.calls.some((c) => sys(c.messages).includes('재진술 검수자'));
    const r = await verifyDraft(bundle(), draft0(), persona, { llm: l, style: null, callsLeft: () => (judged() ? 5 : 100) });
    expect(l.calls.filter((c) => sys(c.messages).includes('하나로 병합하는 중'))).toHaveLength(1); // 재병합 없음
    expect(l.calls.some((c) => sys(c.messages).includes('뒤 문장에서 앞 문장에 이미 있는 내용만'))).toBe(false); // 축약 없음
    const out = flat(r.draft);
    expect(out).toContain(E);
    expect(out).toContain(L);
    expect(r.review.dedupTrace!.restate!.judged![0].outcome).toBe('merge-rejected');
  });

  it('voice 단계(마커 없는 voice 문장 병합)는 손실 거절을 복구하지 않는다: 병합 시도 1회, 재병합 요청 없음', async () => {
    const V1 = '이 캐시 오프로드는 하드웨어와 설정에 따라 성능이 크게 달라진다는 점이 걸립니다.';
    const V2 = '캐시 오프로드 성능은 하드웨어와 설정에 따라 달라지고 HF Jobs 기준으로는 더 걸립니다.';
    const d = draft0();
    d.sections[1] = { role: 'concept', heading: '제거된 API', factIds: ['F2'], paragraphs: [[S(E, ['S1']), S(V1), S(UNRELATED, ['S2']), S(V2)]] };
    d.sections[2] = { role: 'tradeoff', heading: '걸리는 점', factIds: ['F1'], paragraphs: [[S(OPINION)]] };
    const l = mockLlm((m) => {
      if (sys(m).includes('있는지 확인하고 없으면 쓰는 중')) return JSON.stringify({ hasDefinition: true });
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: ([^\]]*)\](?: \[[^\]]*\])* (.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((x) => ({ i: Number(x[1]), sentence: x[4].trim(), verdict: 'supported', noNewClaim: true, factual: x[3] !== '없음', cardIds: [], note: 'n', ...(x[4].includes('llama') ? { quote: SRC_REL, sourceId: 'S1' } : QUOTES[x[4].trim()] ?? {}) })) });
      }
      if (sys(m).includes('하나로 병합하는 중')) return JSON.stringify({ action: 'rewrite', text: '캐시 오프로드 성능은 하드웨어와 설정에 따라 달라집니다.' });
      if (sys(m).includes('재진술 검수자')) {
        const lines = [...usr(m).matchAll(/^(\d+)\.\nA: (.*)\nB: (.*)$/gm)];
        return JSON.stringify({ results: lines.map((x) => ({ id: Number(x[1]), action: x[3].startsWith('캐시 오프로드 성능은') ? 'merge' : 'keep' })) });
      }
      if (sys(m).includes('마지막으로 읽는 편집자')) return JSON.stringify({ issues: [] });
      if (sys(m).includes('절 단위 편집')) {
        const paras = usr(m).split('<문단목록>\n')[1].split('\n</문단목록>')[0].split(/^문단\d+:\n/m).filter((x) => x.trim());
        return JSON.stringify({ paragraphs: paras.map((p) => p.split('\n').filter(Boolean).map((x) => x.replace(/^\d+\. /, ''))) });
      }
      if (sys(m).includes('중복 검수자')) return JSON.stringify({ groups: [] });
      return undefined;
    });
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style: null });
    const voiceRej = r.review.dedupTrace!.merges.filter((x) => x.stage === 'voice' && x.result === 'rejected');
    expect(voiceRej.length).toBeGreaterThan(0);
    for (const m of voiceRej) expect(m.candidates).toHaveLength(1);
    expect(l.calls.some((c) => usr(c.messages).includes('[재요청]') && sys(c.messages).includes('하나로 병합하는 중') && usr(c.messages).includes('빠뜨렸습니다') && voiceRej.some((m) => usr(c.messages).includes(m.members[0])))).toBe(false);
  });

  it('축약 경로 재평가: 변경 없는 앞 문장의 위반은 병합 되돌림 사유가 되지 않고 축약은 적용된다', async () => {
    const l = llmFor(() => JSON.stringify({ action: 'rewrite', text: `${LOSSY_MERGE} [S1]` }), () => JSON.stringify({ action: 'rewrite', text: `${TRIMMED} [S1]` }));
    // 재평가에서 앞 문장 E만 distorted로 판정하는 리뷰어
    const base = l.chat.bind(l);
    let used = false;
    const flagged = Object.assign({}, l, {
      chat: async (messages: any, json: boolean, opts: any) => {
        // 흔들린 앞 문장에 대한 일반 수정 요청은 같은 문장으로 되돌려 답한다
        if (sys(messages).includes('지적된 문장 하나를 고치는 중')) return JSON.stringify({ action: 'rewrite', text: `${E} [S1]` });
        const out = await base(messages, json, opts);
        if (!used && sys(messages).includes('팩트체크 리뷰어') && usr(messages).includes(TRIMMED)) {
          used = true;
          const data = JSON.parse(out);
          for (const rv of data.reviews) if (rv.sentence === E) { rv.verdict = 'distorted'; rv.note = '흔들림'; }
          return JSON.stringify(data);
        }
        return out;
      },
    });
    const r = await verifyDraft(bundle(), draft0(), persona, { llm: flagged as any, style: null });
    const out = flat(r.draft);
    expect(out).toContain(TRIMMED);
    expect(out).not.toContain(L);
    expect(r.review.dedupTrace!.restate!.judged![0].outcome).toBe('merged');
  });

  it('보강 경로(tradeoff voice 없음 → 보강): 옮길 만큼 관련된 절이 없으면 CI 문장은 그 자리에 유지되고, 35개 함수는 1회만·mtmd 정보는 최종 본문에 남는다', async () => {
    const reinforced = `${VOICE_R} ${CI} [S1] ${L} [S1]`;
    const l = llmFor(() => JSON.stringify({ action: 'rewrite', text: `${LOSSY_MERGE} [S1]` }), () => JSON.stringify({ action: 'rewrite', text: `${TRIMMED} [S1]` }), () => reinforced);
    const d = draft0();
    d.sections[2] = { role: 'tradeoff', heading: '걸리는 점', factIds: ['F1'], paragraphs: [[S(TEAM, ['S1'])]] };
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style: null });
    expect(r.review.reinforced).toEqual(['tradeoff']);
    const out = flat(r.draft);
    expect(out).toContain(VOICE_R);
    expect(out).toContain(CI); // 고유 정보가 있으면 제거 대상이 아니다(맥락 문제는 보강 프롬프트로만 다룬다)
    expect(out.join(' ')).toContain('mtmd');
    expect(out.filter((t) => t.includes('35개')).length).toBe(1);
    expect(r.review.dedupTrace!.restateLate?.judged?.[0]?.outcome).toBe('merged');
    expect(r.review.reinforcedMoves).toBeUndefined();
  });

  it('보강 경로: CI 문장은 관련 본문 절(CI 인프라)의 마지막 문단 끝으로 옮겨지고 기록되며, L은 재진술 후보라 그대로 두어 병합·축약 경로가 처리한다', async () => {
    const reinforced = `${VOICE_R} ${CI} [S1] ${L} [S1]`;
    const l = llmFor(() => JSON.stringify({ action: 'rewrite', text: `${LOSSY_MERGE} [S1]` }), () => JSON.stringify({ action: 'rewrite', text: `${TRIMMED} [S1]` }), () => reinforced);
    const d = draft0();
    d.sections[2] = { role: 'tradeoff', heading: '걸리는 점', factIds: ['F1'], paragraphs: [[S(TEAM, ['S1'])]] };
    d.sections.splice(2, 0, { role: 'concept', heading: 'CI 인프라와 용량', factIds: ['F2'], paragraphs: [[S(CI_BASE, ['S1'])]] });
    const r = await verifyDraft(bundle(), d, persona, { llm: l, style: null });
    expect(r.review.reinforcedMoves).toEqual([{ sentence: CI, from: 'tradeoff', to: 'CI 인프라와 용량' }]);
    const ci = r.draft.sections.find((x) => x.heading === 'CI 인프라와 용량')!;
    expect(ci.paragraphs.flat().map((x) => x.text)).toEqual([CI_BASE, CI]);
    const trade = r.draft.sections.find((x) => x.role === 'tradeoff')!;
    expect(trade.paragraphs.flat().map((x) => x.text)).not.toContain(CI);
    const out = flat(r.draft);
    expect(out).toContain(VOICE_R);
    expect(out.join(' ')).toContain('mtmd');
    expect(out.filter((t) => t.includes('35개')).length).toBe(1);
  });
});

describe('planFactMoves: 실측 초안(draft-llama12) 본문을 절로 나눈 입력', () => {
  const P = (...texts: string[]) => texts.map((t) => S(t, ['S1']));
  const mk = (role: string, heading: string, ...paras: string[][]) => ({ role, heading, factIds: [], paragraphs: paras.map((p) => P(...p)) }) as any;
  const real = [
    mk('intro', '', ['llama.cpp가 v1.0.0으로 올라간 릴리스 문서를 읽다가, 단순히 기능 추가가 아니라 API와 ABI 호환성 계약을 명시한 점이 눈에 들어왔습니다.']),
    mk('concept', '버전 넘버가 의미하는 바', ['llama.cpp와 ggml 모두 v1.0.0으로 버전이 상향되었습니다. 공개 C API에 파괴적인 변경이나 호환되지 않는 API 및 ABI 변경이 발생할 경우 MAJOR 버전이 상승합니다.']),
    mk('concept', '메모리 효율과 추론 성능 관련 변경',
      ['메모리 효율과 추론 성능 측면에서는 FP8 KV 캐시와 MoE 전문가 캐시 관련 변경이 눈에 띕니다. FP8 KV 캐시는 -ctk/-ctv f8_e4m3 플래그와 함께 제공되며, 선택적으로 정적 텐서별 스케일을 지원합니다.', MOE_E],
      ['llama_context_params에는 moe_cache_size와 moe_cache_cpu_share가 추가되었습니다. 미스 시 CPU 점유율 정책과 LRFU/ClassLRU 대체 정책을 사용하며, 캐시된 전문가에 대해서는 CPU 대기가 없습니다.']),
    mk('concept', '서버 보안과 API 정리', ['서버 보안과 API 정리는 온프레미스 환경에서 직접 신경 써야 할 지점입니다.', E]),
    mk('concept', 'ggml 백엔드와 아키텍처 지원', ['각 ggml 백엔드는 동적 라이브러리로 컴파일될 수 있으며, 런타임에 선택적으로 로드되어 설치 시 하드웨어별 코드를 선택할 수 있습니다. 현재 llama.cpp는 150개 이상의 아키텍처 변형과 모든 주요 추측적 디코딩 방법을 지원합니다.']),
    { role: 'tradeoff', heading: '걸리는 점', factIds: [], paragraphs: [] },
    mk('opinion', '내 생각', ['최종 판단은 직접 확인해서 내리는 것이 맞습니다.']),
  ];
  const CI_REAL = 'CI 인프라 측면에서는 HF Buckets 및 HF Jobs를 사용해 마스터 브랜치에 반영된 모든 변경 사항에 대한 정확성을 보장하는 용량을 확장하고 있습니다.';
  it('CI 문장은 일반어("측면·변경·확장·있습니")만 겹치는 절로 옮겨지지 않고 유지된다(L은 재진술 후보라 그대로)', () => {
    const voice = '시맨틱 버저닝 도입은 예측 가능성을 높여주지만, 1.0.0으로의 이동 자체가 변경을 요구할 수 있다는 점은 걸립니다.';
    const plan = planFactMoves([[S(voice), S(CI_REAL, ['S1']), S(L, ['S1'])]], real);
    expect(plan.moves).toEqual([]);
    expect(plan.stay.flat().map((x) => x.text)).toEqual([voice, CI_REAL, L]);
  });
});

describe('planFactMoves', () => {
  const sec = (role: string, heading: string, texts: string[]) => ({ role, heading, factIds: [], paragraphs: [texts.map((t) => S(t, ['S1']))] }) as any;
  it('관련 절이 있으면 그 절로, 기준 미달이면 유지, intro·opinion·tradeoff 절은 대상이 아니다', () => {
    const sections = [sec('intro', 'CI 인프라', [CI_BASE]), sec('concept', 'ggml 백엔드와 아키텍처 지원', ['ggml 백엔드는 동적 라이브러리로 컴파일될 수 있습니다.']), sec('concept', 'CI 인프라와 용량', [CI_BASE])];
    const plan = planFactMoves([[S(CI, ['S1'])]], sections);
    // 유일한 문장이라 절이 비게 되므로 옮기지 않는다
    expect(plan.moves).toEqual([]);
    const plan2 = planFactMoves([[S(VOICE_R), S(CI, ['S1'])]], sections);
    expect(plan2.moves.map((m) => m.section)).toEqual([2]);
    expect(plan2.stay.flat().map((x) => x.text)).toEqual([VOICE_R]);
    const plan3 = planFactMoves([[S(VOICE_R), S(CI, ['S1'])]], sections.slice(0, 2));
    expect(plan3.moves).toEqual([]);
  });
});
