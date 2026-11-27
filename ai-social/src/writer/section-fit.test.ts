import { describe, expect, it } from 'vitest';
import { fitSections, headingKeepsCoreAndTopic, parseSectionFitResponse, sectionFitSuspects } from './verify.js';
import type { Draft, DraftSection, DraftSentence } from './write-types.js';
import { mockLlm, persona, sys, usr } from './write-fixtures.js';

// 실측(2cVsTG13o7s, LM Studio 0.4): "서버 배포 및 CLI 사용 흐름" 절에 REST API(/v1/chat stateful·응답 ID)·권한 키 문장이 섞였다.
const S = (text: string, cardIds: string[] = [], srcIds: string[] = []): DraftSentence => ({ text, cardIds, ...(srcIds.length ? { srcIds } : {}) });
const code = (text: string): DraftSentence => ({ text, cardIds: [], code: true });

function realDraft(): Draft {
  const sections: DraftSection[] = [
    {
      role: 'intro', factIds: [],
      paragraphs: [[S('LM Studio 0.4.0 릴리스를 읽게 된 계기는 GUI 없이 클라우드나 CI에서 LLM 추론 서버를 띄워야 하는 상황이었습니다.'), S('llmster라는 새로운 패키징 방식이 기존과 어떻게 다른지 궁금해서 자료를 살펴봅니다.')]],
    },
    {
      heading: 'llmster 데몬과 병렬 처리의 핵심', role: 'concept', factIds: ['F1', 'F4'],
      paragraphs: [[
        S('llmster는 GUI 의존성 없이 서버에서 실행되도록 패키징된 LM Studio 데스크톱 앱의 핵심 부분입니다.', ['F1']),
        S('병렬 요청 기능은 llama.cpp의 오픈 소스 연속 배치 구현을 LM Studio의 llm-engine에 채택하여 지원됩니다.', ['F4']),
        S('0.4.0 이전 버전에서는 각 새 요청이 이전 요청 완료까지 대기열에서 대기했습니다.', ['F26']),
        S('연속 배치 도입으로 순차 대기열 방식에서 벗어날 수 있게 되었습니다.', ['F25']),
        S('병렬 요청 처리는 llama.cpp 엔진 2.0.0 업데이트와 함께 들어왔습니다.', ['F27']),
      ]],
    },
    {
      heading: '서버 배포 및 CLI 사용 흐름', role: 'usage', factIds: ['F2', 'F3', 'F6', 'F7'],
      paragraphs: [
        [S('Linux 및 Mac 환경에서 llmster를 설치하기 위해서는 지정된 스크립트를 curl을 통해 실행해야 합니다.', ['F2'])],
        [code('$ curl -fsSL https://lmstudio.ai/install.sh | bash')],
        [
          S("llmster 데몬을 시작하는 명령어는 'lms daemon up'입니다.", ['F3']),
          S('llmster는 GUI 의존 없이 서버 네이티브로 패키징되어, 터미널 기반 워크플로우를 선호하는 경우 로컬 머신에서도 GUI 없이 실행할 수 있습니다.', [], ['S1']),
          S('새로운 /v1/chat 엔드포인트는 stateful 방식으로 작동합니다.', ['F6']),
        ],
        [
          S('이전 응답 ID를 전달하여 대화를 이어갈 수 있으며, 이는 다단계 워크플로우를 구축하기 쉽게 합니다.', ['F6']),
          S('권한 키(Permission keys)는 어떤 클라이언트가 LM Studio 서버에 접근할 수 있는지 제어하기 위해 도입되었습니다.', ['F7']),
          S('앱의 Settings > Server 탭에서 생성 및 관리할 수 있습니다.', ['F7']),
        ],
      ],
    },
    {
      heading: '엔진별 지원 현황과 하드웨어 한계', role: 'detail', factIds: ['F9', 'F33'],
      paragraphs: [[
        S('0.4.0 릴리스 시점에는 병렬 요청 기능이 LM Studio의 llama.cpp 엔진에서만 지원되었습니다.', ['F9']),
        S('MLX 엔진 1.0.0을 통해 병렬 요청을 위한 연속 배치 지원이 추가되었습니다.', ['F18']),
        S('AMD GPU 환경에서 ROCm 백엔드는 Vulkan 대비 최대 100%의 성능 향상을 보입니다.', ['F33']),
        S('20B 모델에서 64개 병렬 요청 테스트 시 Vulkan은 요청의 48%만 처리했습니다.', ['F35']),
        S('하드웨어 종류와 VRAM 크기가 병렬 확장성에 직접적인 영향을 줍니다.', ['F38']),
      ]],
    },
    { heading: '내부 인프라 도입 관점의 판단', role: 'opinion', factIds: [], paragraphs: [[S('온프레미스 인프라 자동화 관점에서 긍정적으로 보입니다.')]] },
  ];
  return { title: 'LM Studio 0.4.0', sections };
}

const clone = (d: Draft): Draft => JSON.parse(JSON.stringify(d));
const textsOf = (sec: DraftSection) => sec.paragraphs.flat().map((x) => x.text);

describe('sectionFitSuspects (결정적 신호)', () => {
  it('실측: 서버 배포 절의 REST API·권한 키 문장이 의심 문장으로 잡힌다', () => {
    // 재현율 우선: 다른 절도 의심으로 오를 수 있다(오탐은 판정·적용 단계가 거른다). 문제 절의 4문장은 반드시 올라야 한다
    const f = sectionFitSuspects(realDraft());
    const sec = f.find((x) => x.s === 2)!;
    const t = sec.sentences.map((x) => x.text);
    expect(t.some((x) => x.includes('/v1/chat'))).toBe(true);
    expect(t.some((x) => x.includes('이전 응답'))).toBe(true);
    expect(t.some((x) => x.includes('권한 키'))).toBe(true);
    expect(t.some((x) => x.includes('Settings'))).toBe(true);
    expect(t.some((x) => x.includes('curl') || x.includes('lms daemon'))).toBe(false); // 서로 이름(llmster)을 공유하는 본 흐름은 의심 아님
  });

  it('QA 재현 1: /v1/chat 문장 바로 뒤에 마커 없는 목소리 문장이 있어도 /v1/chat·응답 ID·권한 키가 의심에서 빠지지 않는다', () => {
    const d = realDraft();
    const para = d.sections[2].paragraphs[2];
    para.push(S('이는 기존 REST 호출과 다른 방식입니다.')); // 마커 없음, "방식" 1낱말 겹침
    const t = sectionFitSuspects(d).find((x) => x.s === 2)!.sentences.map((x) => x.text);
    for (const k of ['/v1/chat', '이전 응답', '권한 키', 'Settings']) expect(t.some((x) => x.includes(k))).toBe(true);
    expect(t.some((x) => x.includes('기존 REST'))).toBe(false); // #3 목소리 문장은 후보가 아님
  });

  it('QA 재현 2: 절 첫 문장이 "서버"를 말해도 권한 키·Settings 문장이 의심에서 빠지지 않는다', () => {
    const d: Draft = {
      title: 'LM Studio 0.4',
      sections: [
        { role: 'intro', factIds: [], paragraphs: [[S('LM Studio를 읽었습니다.')]] },
        {
          heading: '서버 배포 및 CLI 사용 흐름', role: 'usage', factIds: [],
          paragraphs: [[
            S('LM Studio 서버는 CLI로 llmster 설치와 실행을 모두 처리합니다.', ['F2']),
            S('llmster 데몬은 lms daemon up으로 시작합니다.', ['F3']),
            S('llmster는 GUI 없이 터미널에서 실행됩니다.', ['F4']),
            S('권한 키(Permission keys)는 어떤 클라이언트가 LM Studio 서버에 접근할 수 있는지 제어합니다.', ['F7']),
            S('앱의 Settings > Server 탭에서 생성 및 관리할 수 있습니다.', ['F7']),
          ]],
        },
      ],
    };
    const t = sectionFitSuspects(d).find((x) => x.s === 1)!.sentences.map((x) => x.text);
    expect(t.some((x) => x.includes('권한 키'))).toBe(true);
    expect(t.some((x) => x.includes('Settings'))).toBe(true);
  });

  it('문장 수가 적은 절·마커 없는 목소리 문장은 보지 않는다', () => {
    const d = realDraft();
    const sec = d.sections[2];
    sec.paragraphs = [[...sec.paragraphs.flat().filter((x) => !x.code).slice(0, 4)]]; // 4문장
    expect(sectionFitSuspects(d).some((x) => x.s === 2)).toBe(false);
    const d2 = realDraft();
    for (const x of d2.sections[2].paragraphs.flat()) { x.cardIds = []; delete x.srcIds; }
    expect(sectionFitSuspects(d2).some((x) => x.s === 2)).toBe(false);
  });

  it('의심 문장이 1개뿐이면 올리지 않는다', () => {
    const d = realDraft();
    d.sections[2].paragraphs = [d.sections[2].paragraphs.flat().filter((x) => !x.code && !x.text.includes('Settings') && !x.text.includes('이전 응답') && !x.text.includes('권한')).concat([S('앱의 Settings 탭에서 llmster 데몬 상태를 확인할 수 있습니다.', ['F7'])])];
    const f = sectionFitSuspects(d);
    expect(f.every((x) => x.sentences.length >= 2)).toBe(true);
  });
});

describe('parseSectionFitResponse', () => {
  it('정상 응답·빈 응답을 읽고 구조가 틀리면 null', () => {
    expect(parseSectionFitResponse('{"offTopic":[{"section":3,"sentence":4,"moveTo":2},{"section":3,"sentence":5,"moveTo":null}]}')).toEqual([
      { section: 3, sentence: 4, moveTo: 2 }, { section: 3, sentence: 5, moveTo: null },
    ]);
    expect(parseSectionFitResponse('{"offTopic":[]}')).toEqual([]);
    expect(parseSectionFitResponse('{"x":1}')).toBeNull();
    expect(parseSectionFitResponse('{"offTopic":[{"section":"a"}]}')).toBeNull();
  });
});

describe('fitSections', () => {
  const sentenceNo = (d: Draft, needle: string) => {
    const lines = d.sections[2].paragraphs.flat().filter((x) => !x.code);
    return lines.findIndex((x) => x.text.includes(needle)) + 1;
  };

  it('실측: 맞는 절이 없으면 소제목이 내용(상태 유지 API·권한)을 포함하도록 보정되고 문장은 그대로', async () => {
    const d = realDraft();
    const llm = mockLlm(
      (m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [
        { section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: null, topic: '상태 유지 API' },
        { section: 3, sentence: sentenceNo(d, '이전 응답'), moveTo: null, topic: '상태 유지 API' },
        { section: 3, sentence: sentenceNo(d, '권한 키'), moveTo: null, topic: '상태 유지 API' },
        { section: 3, sentence: sentenceNo(d, 'Settings'), moveTo: null, topic: '상태 유지 API' },
      ] }) : undefined),
      (m) => (sys(m).includes('소제목 하나를 고치는 중') ? JSON.stringify({ action: 'rewrite', text: '서버 배포·CLI와 상태 유지 API' }) : undefined)
    );
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm } as any, undefined, review);
    expect(out.sections[2].heading).toBe('서버 배포·CLI와 상태 유지 API');
    expect(textsOf(out.sections[2])).toEqual(textsOf(d.sections[2])); // 문장 삭제·이동 없음
    expect(review.sectionFit.headings).toHaveLength(1);
    expect(review.sectionFit.calls).toBe(2);
    // 소제목 재생성 프롬프트에 어긋난 문장 사유와 절 본문 전체가 실린다
    const call = llm.calls.find((c) => sys(c.messages).includes('소제목 하나를 고치는 중'))!;
    expect(usr(call.messages)).toContain('/v1/chat');
    expect(usr(call.messages)).toContain('권한 키');
    expect(d.sections[2].heading).toBe('서버 배포 및 CLI 사용 흐름'); // 입력은 바꾸지 않는다
  });

  it('맞는 절이 있으면(드문 토큰 공유) 그 절 끝으로 옮기고 문단·지시 대상은 유지한다', async () => {
    const d = realDraft();
    // 다른 절에 /v1/chat·권한 키를 다루는 절을 둔다
    d.sections.splice(3, 0, {
      heading: 'REST API와 접근 제어', role: 'detail', factIds: ['F6'],
      paragraphs: [[
        S('/v1/chat 엔드포인트는 OpenAI 호환 형식의 요청을 받습니다.', ['F6']),
        S('요청 본문에 model과 input 필드를 넣어 보냅니다.', ['F6']),
      ]],
    });
    const llm = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: 4 }] }) : undefined));
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm } as any, undefined, review);
    const moved = '새로운 /v1/chat 엔드포인트는 stateful 방식으로 작동합니다.';
    expect(textsOf(out.sections[2])).not.toContain(moved);
    expect(textsOf(out.sections[3]).at(-1)).toBe(moved);
    expect(review.sectionFit.moves).toEqual([{ sentence: moved, from: '서버 배포 및 CLI 사용 흐름', to: 'REST API와 접근 제어' }]);
    // 소제목 재생성 호출 없음(맞는 절이 있었다)
    expect(llm.calls).toHaveLength(1);
    // 옮긴 뒤에도 남은 절의 문장 수는 하한 이상
    expect(out.sections[2].paragraphs.flat().filter((x) => !x.code).length).toBeGreaterThanOrEqual(3);
  });

  it('판정이 가리킨 절에 결정적 관련이 없으면 옮기지 않는다(소제목 보정 경로로)', async () => {
    const d = realDraft();
    const llm = mockLlm(
      (m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: 4 }] }) : undefined)
    );
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm } as any, undefined, review);
    expect(textsOf(out.sections[4])).toEqual(textsOf(d.sections[4]));
    expect(textsOf(out.sections[2])).toEqual(textsOf(d.sections[2]));
    expect(review.sectionFit.moves).toEqual([]);
    expect(review.sectionFit.kept.length).toBe(1); // 1문장뿐이라 소제목도 그대로
    expect(out.sections[2].heading).toBe(d.sections[2].heading);
  });

  it('뒤 문장이 지시어로 시작하면 옮기지 않는다(문맥 끊김 방지)', async () => {
    const d = realDraft();
    d.sections.splice(3, 0, { heading: 'REST API와 접근 제어', role: 'detail', factIds: ['F6'], paragraphs: [[S('/v1/chat 엔드포인트는 OpenAI 호환 형식을 받습니다.', ['F6']), S('요청 본문에 model 필드를 넣습니다.', ['F6'])]] });
    const flat = d.sections[2].paragraphs.flat();
    const i = flat.findIndex((x) => x.text.includes('/v1/chat'));
    flat[i + 1].text = '이는 다단계 워크플로우를 구축하기 쉽게 합니다.';
    const llm = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: 4 }] }) : undefined));
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm } as any, undefined, review);
    expect(textsOf(out.sections[2])).toEqual(textsOf(d.sections[2]));
    expect(review.sectionFit.kept[0].note).toContain('문맥');
  });

  it('의심 문장이 아닌 문장을 판정이 가리켜도 따르지 않는다(정상 문장 오탐 방지)', async () => {
    const d = realDraft();
    const llm = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: 1, moveTo: null }, { section: 3, sentence: 3, moveTo: null }] }) : undefined));
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm } as any, undefined, review);
    expect(out).toBe(d);
    expect(llm.calls).toHaveLength(1);
  });

  it('판정이 어긋남 없음이거나 응답을 못 읽으면 원본 유지, 후보가 없으면 호출 0', async () => {
    const d = realDraft();
    const none = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? '{"offTopic":[]}' : undefined));
    expect(await fitSections(d, persona, { llm: none } as any, undefined, {})).toBe(d);
    const bad = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? 'not json' : undefined));
    const review: { sectionFit?: any } = {};
    expect(await fitSections(d, persona, { llm: bad } as any, undefined, review)).toBe(d);
    expect(review.sectionFit.note).toContain('원래 결과 유지');
    const clean: Draft = { title: 't', sections: [d.sections[0], { heading: '짧은 절', role: 'detail', factIds: [], paragraphs: [[S('하나.', ['F1']), S('둘.', ['F2'])]] }, d.sections[4]] };
    const zero = mockLlm();
    expect(await fitSections(clean, persona, { llm: zero } as any, undefined, {})).toBe(clean);
    expect(zero.calls).toHaveLength(0);
  });

  const judgeMove = (d: Draft, to: number) => (m: any) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: to }] }) : undefined);
  const withRestApiSection = () => {
    const d = realDraft();
    d.sections.splice(3, 0, { heading: 'REST API와 접근 제어', role: 'detail', factIds: ['F6'], paragraphs: [[S('/v1/chat 엔드포인트는 OpenAI 호환 형식의 요청을 받습니다.', ['F6']), S('요청 본문에 model과 input 필드를 넣어 보냅니다.', ['F6'])]] });
    return d;
  };

  it('#2 같은 문장을 두 번 가리킨 중복 항목은 한 번만 이동한다', async () => {
    const d = withRestApiSection();
    const n = sentenceNo(d, '/v1/chat');
    const llm = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: n, moveTo: 4 }, { section: 3, sentence: n, moveTo: 4 }] }) : undefined));
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm } as any, undefined, review);
    const moved = '새로운 /v1/chat 엔드포인트는 stateful 방식으로 작동합니다.';
    expect(textsOf(out.sections[3]).filter((t) => t === moved)).toHaveLength(1);
    expect(review.sectionFit.moves).toHaveLength(1);
  });

  it('#6 moveTo가 정수 문자열("4")이어도 이동한다', async () => {
    expect(parseSectionFitResponse('{"offTopic":[{"section":"3","sentence":4,"moveTo":"4"}]}')).toEqual([{ section: 3, sentence: 4, moveTo: 4 }]);
    const d = withRestApiSection();
    const llm = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: '4' }] }) : undefined));
    const out = await fitSections(d, persona, { llm } as any, undefined, {});
    expect(textsOf(out.sections[3]).at(-1)).toContain('/v1/chat 엔드포인트는 stateful');
  });

  it('#3 남은 호출 수가 부족하면 LLM을 부르지 않고 기록한다', async () => {
    const d = realDraft();
    const llm = mockLlm();
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm, callsLeft: () => 1 } as any, undefined, review);
    expect(out).toBe(d);
    expect(llm.calls).toHaveLength(0);
    expect(review.sectionFit.note).toContain('예산 부족');
    expect(review.sectionFit.suspectSections).toBeGreaterThanOrEqual(1);
  });

  it('#3 소제목 보정 직전 호출 수가 바닥나면 보정만 건너뛰고 이동은 유지한다', async () => {
    const d = realDraft();
    let left = 10;
    const llm = mockLlm(
      (m) => {
        left = 0;
        return sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: null, topic: '상태 유지 API' }, { section: 3, sentence: sentenceNo(d, '권한 키'), moveTo: null, topic: '상태 유지 API' }] }) : undefined;
      }
    );
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm, callsLeft: () => left } as any, undefined, review);
    expect(out).toBe(d);
    expect(llm.calls).toHaveLength(1);
    expect(review.sectionFit.kept.some((k: any) => k.note.includes('예산 부족'))).toBe(true);
  });

  it('#4 suspectSections는 판정 대상 상한으로 자르기 전 절 수', async () => {
    const d = realDraft();
    const base = d.sections[2];
    // 절마다 고유한 도구 이름을 써서(여러 절에 두루 나오는 이름은 본 흐름 인정에서 빠진다) 4개 절이 모두 의심에 오르게 한다
    const more = [0, 1, 2, 3].map((k) => {
      const c = JSON.parse(JSON.stringify(base)) as DraftSection;
      for (const x of c.paragraphs.flat()) x.text = x.text.replace(/llmster/g, `tool${'abcd'[k]}ster`);
      return { ...c, heading: `서버 배포 및 CLI 사용 흐름 ${k}` };
    });
    d.sections.splice(2, 1, ...more);
    const llm = mockLlm((m) => (sys(m).includes('절 내용-소제목 적합성') ? '{"offTopic":[]}' : undefined));
    const review: { sectionFit?: any } = {};
    await fitSections(d, persona, { llm } as any, undefined, review);
    expect(review.sectionFit.suspectSections).toBeGreaterThanOrEqual(4); // 상한(3)으로 자르기 전 수
  });

  it('#5 소제목 보정이 시간 부족으로 끊기면 기록도 적용 안 한 것으로 맞춘다', async () => {
    const { OptionalSkipped } = await import('./budget.js');
    const d = realDraft();
    const llm = mockLlm(
      (m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: null, topic: '상태 유지 API' }, { section: 3, sentence: sentenceNo(d, '권한 키'), moveTo: null, topic: '상태 유지 API' }] }) : undefined),
      (m) => { if (sys(m).includes('소제목 하나를 고치는 중')) throw new OptionalSkipped('남은 시간 부족(테스트)'); return undefined; }
    );
    const review: { sectionFit?: any } = {};
    await expect(fitSections(d, persona, { llm } as any, undefined, review)).rejects.toBeInstanceOf(OptionalSkipped);
    expect(review.sectionFit.moves).toEqual([]);
    expect(review.sectionFit.headings).toEqual([]);
    expect(review.sectionFit.note).toContain('시간 부족');
  });

  it('소제목 보정 프롬프트는 이미 아우르면 그대로 두라고 안내한다(정상 절 변경 유도 금지)', async () => {
    const d = realDraft();
    const llm = mockLlm(
      (m) => (sys(m).includes('절 내용-소제목 적합성') ? JSON.stringify({ offTopic: [{ section: 3, sentence: sentenceNo(d, '/v1/chat'), moveTo: null, topic: '상태 유지 API' }, { section: 3, sentence: sentenceNo(d, '권한 키'), moveTo: null, topic: '상태 유지 API' }] }) : undefined),
      (m) => (sys(m).includes('소제목 하나를 고치는 중') ? JSON.stringify({ action: 'rewrite', text: '서버 배포 및 CLI 사용 흐름' }) : undefined)
    );
    const review: { sectionFit?: any } = {};
    const out = await fitSections(d, persona, { llm } as any, undefined, review);
    const call = llm.calls.find((c) => sys(c.messages).includes('소제목 하나를 고치는 중'))!;
    expect(usr(call.messages)).toContain('이미 아우르면 그대로 두세요');
    expect(usr(call.messages)).not.toContain('그대로 두지 말고');
    expect(out).toBe(d); // 같은 소제목이면 변경 없음
  });
});

// 실측 사본(draft-lms6.json·draft-lms5.json) 본문의 모든 절을 그대로 넣는다. 모든 문장에 카드 표식을 달아(최악 조건) 의심이 문제 절에서만 나오는지 본다.
const LMS6_BODY = `LM Studio가 데스크톱 앱의 이미지를 넘어 서버 네이티브 배포를 지원하기 시작한 0.4.0 릴리스를 읽게 된 계기는 GUI 없이 클라우드나 CI에서 LLM 추론 서버를 띄워야 하는 상황이었습니다. 'llmster'라는 새로운 패키징 방식과 병렬 요청 지원이 기존 순차 처리 방식과 어떻게 다른지 궁금해서 자료를 살펴봅니다.

llmster 데몬과 병렬 처리의 핵심

llmster는 GUI 의존성 없이 서버에서 실행되도록 패키징된 LM Studio 데스크톱 앱의 핵심 부분으로, LM Studio 0.4.0 Build 3에서 GUI가 없는 서버나 클라우드 인스턴스에서 실행 가능한 데몬 프로그램으로 도입되었습니다.

병렬 요청 기능은 llama.cpp의 오픈 소스 연속 배치(continuous batching) 구현을 LM Studio의 llm-engine에 채택하여 지원됩니다. LM Studio 0.4.0과 함께 llama.cpp 엔진은 버전 2.0.0으로 업데이트되었습니다. 0.4.0 이전 버전에서는 각 새 요청이 이전 요청 완료까지 대기열에서 대기했으나, 연속 배치 도입으로 이러한 순차 대기열 방식에서 벗어날 수 있게 되었습니다.

병렬 요청을 위한 두 가지 설정

모델 로더 대화상자에 두 가지 새로운 로딩 옵션이 추가되었습니다. Max Concurrent Predictions는 동시에 처리할 요청 수를 제한하는 파라미터이며, LM Studio 모델 로딩 시 이 설정의 기본값은 4입니다. 이 제한을 초과하는 요청은 대기열에 들어갑니다. Unified KV Cache 옵션이 활성화되면 사전 할당된 자원이 각 동시 요청별로 하드 파티셔닝되지 않습니다.

요청마다 다른 크기를 허용하며, 요청 간 자원을 고정된 분할 없이 동적으로 분배합니다. 이 설정들은 메모리 사용량과 처리량에 영향을 주도록 설계된 것으로 보입니다.

서버 배포 및 CLI 사용 흐름

Linux 및 Mac 환경에서 llmster를 설치하기 위해서는 지정된 스크립트를 curl을 통해 실행해야 합니다.

$ curl -fsSL https://lmstudio.ai/install.sh | bash

llmster 데몬을 시작하는 명령어는 'lms daemon up'입니다. llmster는 GUI 의존 없이 서버 네이티브로 패키징되어, 터미널 기반 워크플로우를 선호하는 경우 로컬 머신에서도 GUI 없이 실행할 수 있습니다. 새로운 /v1/chat 엔드포인트는 stateful 방식으로 작동합니다.

이전 응답 ID를 전달하여 대화를 이어갈 수 있으며, 이는 다단계 워크플로우를 구축하기 쉽게 합니다. 권한 키(Permission keys)는 어떤 클라이언트가 LM Studio 서버에 접근할 수 있는지 제어하기 위해 도입되었습니다. 앱의 Settings > Server 탭에서 생성 및 관리할 수 있습니다.

엔진별 지원 현황과 하드웨어 한계

0.4.0 릴리스 시점에는 병렬 요청 기능이 LM Studio의 llama.cpp 엔진에서만 지원되었습니다. MLX 지원은 추후 제공될 예정이었으나, 0.4.2 빌드 2에서 MLX 엔진 1.0.0을 통해 병렬 요청을 위한 연속 배치(continuous batching) 지원이 추가되었습니다.

외부 벤치마크 자료에 따르면, AMD GPU 환경에서 ROCm 백엔드는 Vulkan 대비 모델 크기에 따라 최대 100%의 성능 향상을 보이며, 특히 3~8B 크기의 모델에서 두 배의 성능 차이를 보였습니다.

GPT-OSS 20B 모델은 자체적으로 12Гб 이상의 비디오 메모리를 차지하여 소비자용 하드웨어에서의 확장이 제한됩니다. 20B 모델에서 64개 병렬 요청 테스트 시 Vulkan은 요청의 48%만 성공적으로 처리한 반면, ROCm은 64%를 처리하여 더 높은 안정성을 보였습니다. 하드웨어 종류와 VRAM 크기가 병렬 확장성에 직접적인 영향을 미칩니다.

내부 인프라 도입 관점의 판단

GUI 의존성 제거와 표준화된 CLI/REST API 도입은 온프레미스 인프라 자동화 관점에서 긍정적으로 보입니다. 다만 병렬 요청 성능은 하드웨어와 모델 크기에 민감하므로, 도입 전 대상 모델과 하드웨어 조합으로 직접 성능을 검증해야 합니다. 문서상 설정값은 출발점일 뿐이며, 환경에 맞는 튜닝이 필수적입니다.`;

const LMS5_BODY = `LM Studio 0.4.0에서 도입된 llmster는 GUI에 의존하지 않는 서버 네이티브 코어로, 데몬으로 독립 실행되어 온프레미스나 CI 환경 등 GUI 없는 곳에 배포할 수 있습니다.

llmster 데몬과 설치 흐름

llmster 설치 절차는 Linux/Mac과 Windows로 구분되어 있습니다.

$ curl -fsSL https://lmstudio.ai/install.sh | bash

원문에는 Windows 환경에서 설치 명령으로 irm | iex를 사용하는 것이 나옵니다.

$ irm https://lmstudio.ai/install.ps1 | iex

설치가 완료되면 데몬을 먼저 구동해야 합니다.

$ lms daemon up

데몬이 올라가면 모델을 다운로드합니다.

$ lms get <model>

$ lms server start

서버가 실행되면 터미널에서 대화형 세션을 열어 테스트할 수 있습니다.

$ lms chat

병렬 요청의 핵심: Continuous Batching

LM Studio 0.4.0의 llm-engine은 llama.cpp 2.0.0을 기반으로 하며, llama.cpp의 오픈소스 연속 배치(continuous batching) 구현을 채택하여 동일 모델에 대한 동시 추론 요청을 지원합니다. 'Max Concurrent Predictions' 파라미터는 모델이 동시에 처리할 수 있는 최대 요청 수를 결정하며 기본값은 4로 설정되고, 이 한계를 넘는 요청은 대기열에 쌓이게 됩니다. Unified KV Cache 옵션을 활성화하면 사전 할당된 자원이 각 동시 요청에 대해 하드 파티셔닝되지 않고 요청 크기가 다양하게 처리됩니다. 기본값은 true로 설정되어 있으며, 문서상으로는 추가적인 메모리 오버헤드가 없어야 한다고 설명합니다.

문서상으로는 이 두 가지 설정이 병렬 처리의 핵심이지만, 실제 환경에서 얼마나 큰 폭의 성능 향상을 가져오는지는 모델 크기와 하드웨어 사양에 따라 크게 달라질 것으로 보입니다. 제가 직접 벤치마크를 돌린 것은 아니지만, 외부 자료에 따르면 이 병렬 처리 구조가 기존 순차 처리 대비 큰 폭의 TPS 향상을 가능하게 한다고 합니다.

상태 유지 API와 권한 관리

새롭게 추가된 /v1/chat 엔드포인트는 일반적인 stateless API와 달리 상태 유지(stateful) 방식을 채택했습니다. 이전 응답의 ID를 다음 요청에 전달하여 대화를 이어갈 수 있습니다.

LM Studio 서버에 접근하는 클라이언트를 제어하기 위해 권한 키를 사용하며, 앱의 설정 > 서버 탭에서 권한 키를 생성하고 관리할 수 있습니다.

엔진 지원 현황과 백엔드 성능 차이

엔진 지원 현황을 보면 0.4.0 릴리스 당시 병렬 요청 기능은 llama.cpp 엔진에서만 지원되었고, MLX 엔진은 추후 지원 예정이었습니다. 하지만 0.4.2 업데이트에서 mlx-engine 1.0.0에 연속 배치 처리 지원이 추가되어 MLX에서도 병렬 요청이 가능해졌습니다. 다만 현재 MLX의 병렬 요청 기능은 텍스트 전용이며, VLM 지원은 개발 중이라고 합니다.

AMD 그래픽 카드를 사용하는 환경에서는 백엔드 선택이 성능에 결정적인 영향을 미칩니다. 외부 벤치마크 자료에 따르면, AMD RX7800XT 환경에서 3B~8B 크기의 모델 기준 ROCm 백엔드는 Vulkan 대비 약 2배의 성능 향상을 보였습니다.

더욱 심각한 문제는 20B 모델에서의 안정성입니다. 64개의 병렬 요청을 보낸 부하 테스트에서 Vulkan 백엔드는 48%의 성공률만 보인 반면, ROCm은 64%의 성공률을 기록했습니다. Vulkan은 매우 큰 모델에서 메모리 병목이 발생할 때만 경쟁력이 있다고 평가되며, 일반적인 중간 크기 모델에서는 ROCm을 쓰는 것이 유리하다는 분석입니다.

여기서 좀 걸리는 점은 이 벤치마크가 특정 하드웨어(AMD RX7800XT)와 Windows 11 환경에서 수행되었다는 것입니다. NVIDIA 카드 사용자라면 CUDA 환경이 기본이 되므로 다른 양상을 보일 수 있으며, 문서상으로는 이러한 하드웨어별 백엔드 성능 격차가 명시되어 있지 않습니다.

온프레미스 배포 관점의 판단

LM Studio 0.4.0은 llmster 데몬을 통해 GUI 의존성을 끊어내고 경량 배포를 가능하게 했습니다. 하지만 온프레미스에서 실제 서비스로 운영하기 위해서는 모델 크기와 백엔드 선택이 치명적인 변수로 작용합니다.

문서와 벤치마크 자료를 종합해 보면, 소규모 단일 사용자나 프로토타입 용도, 혹은 작은 모델(2B 이하)을 활용한 고트래픽 서비스에는 LM Studio의 데몬 방식이 충분히 매력적입니다. 특히 AMD 환경에서는 ROCm 설정만 잘해도 Vulkan 대비 두 배 가까운 성능을 기대할 수 있습니다.`;

/** 본문 텍스트를 절/문단/문장 구조로 되살린다(첫 절 intro·마지막 절 opinion, 나머지 detail; 모든 문장에 카드 표식). */
function draftFromBody(body: string): Draft {
  const sections: DraftSection[] = [];
  let cur: DraftSection | null = null;
  for (const raw of body.split('\n\n')) {
    const b = raw.trim();
    if (!b) continue;
    const isHeading = !b.includes('\n') && b.length < 45 && !/[.다요]$/.test(b) && !b.startsWith('$');
    if (isHeading) { cur = { heading: b, role: 'detail', factIds: [], paragraphs: [] }; sections.push(cur); continue; }
    if (!cur) { cur = { role: 'intro', factIds: [], paragraphs: [] }; sections.push(cur); }
    cur.paragraphs.push(b.startsWith('$') ? [code(b)] : b.split(/(?<=[.!?])\s+/).map((t) => S(t, ['F1'])));
  }
  sections[sections.length - 1].role = 'opinion';
  return { title: 't', sections };
}

/** (의심) 표시된 모든 문장을 "맞는 절 없음"으로 판정하는 목 판정(최악의 판정). topic이 있으면 모든 항목에 붙인다 */
const judgeAll = (topic?: string) => (m: any) => {
  if (!sys(m).includes('절 내용-소제목 적합성')) return undefined;
  const entries = [...usr(m).matchAll(/^\s*(\d+)\.(\d+) \(의심\)/gm)].map((x) => ({ section: Number(x[1]), sentence: Number(x[2]), moveTo: null, ...(topic ? { topic } : {}) }));
  return JSON.stringify({ offTopic: entries });
};
const judgeNone = (m: any) => (sys(m).includes('절 내용-소제목 적합성') ? '{"offTopic":[]}' : undefined);

describe('실측 사본의 모든 절: 의심은 넉넉해도 결과는 무해하다', () => {
  it('draft-lms6: 문제 절(서버 배포 및 CLI)의 /v1/chat·권한 키 문장은 의심에 오른다', () => {
    const d = draftFromBody(LMS6_BODY);
    expect(d.sections.map((x) => x.heading)).toContain('병렬 요청을 위한 두 가지 설정');
    const f = sectionFitSuspects(d).find((x) => d.sections[x.s].heading === '서버 배포 및 CLI 사용 흐름')!;
    const t = f.sentences.map((x) => x.text);
    expect(t.some((x) => x.includes('/v1/chat'))).toBe(true);
    expect(t.some((x) => x.includes('권한 키'))).toBe(true);
  });

  for (const [name, body] of [['draft-lms6', LMS6_BODY], ['draft-lms5', LMS5_BODY]] as const) {
    it(`${name}: 판정이 비우면 글·소제목 불변`, async () => {
      const d = draftFromBody(body);
      const llm = mockLlm(judgeNone);
      const review: { sectionFit?: any } = {};
      expect(await fitSections(d, persona, { llm } as any, undefined, review)).toBe(d);
    });
    it(`${name}: 판정이 offTopic을 줘도 topic이 없으면 소제목·문장 불변(소제목 호출 없음)`, async () => {
      const d = draftFromBody(body);
      const llm = mockLlm(judgeAll());
      const out = await fitSections(d, persona, { llm } as any, undefined, {});
      expect(out).toBe(d);
      expect(llm.calls.every((c) => !sys(c.messages).includes('소제목 하나를 고치는 중'))).toBe(true);
    });
  }
});

describe('QA 합성 정상 글(Docker·PostgreSQL, 모든 문장 카드 표식)', () => {
  const sec = (heading: string, texts: string[], role = 'detail'): DraftSection => ({ heading, role, factIds: [], paragraphs: [texts.map((t) => S(t, ['F1']))] });
  const docker: Draft = {
    title: 'Docker 배포 운영 노트',
    sections: [
      { role: 'intro', factIds: [], paragraphs: [[S('Docker 배포를 정리합니다.')]] },
      sec('빌드 캐시와 레이어 최적화', ['Docker 빌드는 레이어 단위로 결과를 캐시합니다.', '자주 바뀌는 파일은 Dockerfile 뒤쪽에 둡니다.', '멀티스테이지 빌드는 최종 이미지에서 빌드 도구를 제거합니다.', '이미지 크기가 작을수록 배포 노드로 내려받는 시간이 짧아집니다.', '빌드 결과는 레지스트리에 태그 단위로 저장됩니다.']),
      sec('로그와 상태 점검', ['docker logs 명령은 컨테이너 표준 출력을 보여 줍니다.', '--since 옵션으로 최근 로그만 볼 수 있습니다.', 'docker ps로 컨테이너 상태를 확인합니다.', 'healthcheck는 주기적으로 상태를 점검합니다.', '재시작 정책은 비정상 종료 시 컨테이너를 다시 띄웁니다.']),
      { heading: '마무리', role: 'opinion', factIds: [], paragraphs: [[S('작게 시작하는 편이 낫다고 봅니다.')]] },
    ],
  };
  const pg: Draft = {
    title: 'PostgreSQL 튜닝 노트',
    sections: [
      { role: 'intro', factIds: [], paragraphs: [[S('PostgreSQL 튜닝을 정리합니다.')]] },
      sec('VACUUM과 트랜잭션 관리', ['VACUUM은 죽은 튜플을 정리합니다.', 'autovacuum은 임계값에 따라 자동으로 돌아갑니다.', '긴 트랜잭션은 정리를 막습니다.', 'idle in transaction 세션은 점검 대상입니다.', 'pg_stat_activity로 오래된 트랜잭션을 찾습니다.']),
      { heading: '마무리', role: 'opinion', factIds: [], paragraphs: [[S('한 번에 하나씩 바꿉니다.')]] },
    ],
  };

  for (const [name, d] of [['Docker', docker], ['PostgreSQL', pg]] as const) {
    it(`${name}: 의심이 나도 판정이 비우면 글·소제목 불변`, async () => {
      const llm = mockLlm(judgeNone);
      expect(await fitSections(d, persona, { llm } as any, undefined, {})).toBe(d);
    });
    it(`${name}: 판정이 offTopic을 줘도 topic이 없으면 소제목 불변·소제목 호출 없음`, async () => {
      const llm = mockLlm(judgeAll());
      expect(await fitSections(d, persona, { llm } as any, undefined, {})).toBe(d);
      expect(llm.calls.every((c) => !sys(c.messages).includes('소제목 하나를 고치는 중'))).toBe(true);
    });
  }

  it('로그↔logs, 이미지 낱말이 소제목과 겹침으로 인정된다(QA 원인): "로그와 상태 점검" 절의 docker logs 문장은 의심이 아니다', () => {
    const t = (sectionFitSuspects(docker).find((x) => docker.sections[x.s].heading === '로그와 상태 점검')?.sentences ?? []).map((x) => x.text);
    expect(t.some((x) => x.includes('docker logs'))).toBe(false);
    const t2 = (sectionFitSuspects(docker).find((x) => docker.sections[x.s].heading === '빌드 캐시와 레이어 최적화')?.sentences ?? []).map((x) => x.text);
    expect(t2.some((x) => x.includes('이미지 크기'))).toBe(false); // 소제목 낱말 "빌드"·... 와 "이미지"가 아니어도 빌드 낱말 공유
  });
});

describe('headingKeepsCoreAndTopic', () => {
  it('원 소제목 핵심 낱말을 유지하고 주제를 덧붙인 형태만 채택한다', () => {
    expect(headingKeepsCoreAndTopic('서버 배포 및 CLI 사용 흐름', '서버 배포·CLI와 상태 유지 API', '상태 유지 API')).toBe(true);
    expect(headingKeepsCoreAndTopic('서버 배포 및 CLI 사용 흐름', '상태 유지 API 정리', '상태 유지 API')).toBe(false); // 핵심 낱말 소실
    expect(headingKeepsCoreAndTopic('서버 배포 및 CLI 사용 흐름', '서버 배포와 CLI 사용 흐름 정리', '상태 유지 API')).toBe(false); // 주제 미포함
  });

  it('보정 후보가 핵심 낱말·주제를 갖추지 못하면 원 소제목을 유지한다', async () => {
    const d = realDraft();
    const llm = mockLlm(judgeAll('상태 유지 API'), (m) => (sys(m).includes('소제목 하나를 고치는 중') ? JSON.stringify({ action: 'rewrite', text: '완전히 다른 새 소제목' }) : undefined));
    const out = await fitSections(d, persona, { llm } as any, undefined, {});
    expect(out.sections.map((x) => x.heading)).toEqual(d.sections.map((x) => x.heading));
  });
});
