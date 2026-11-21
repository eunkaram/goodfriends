/**
 * 본문 작성: 개요의 섹션 단위로 생성. 섹션마다 배정된 사실 카드만 컨텍스트로 준다.
 * reafy의 "2~5문장으로 짧게"·"출처 URL 금지" 규칙은 적용하지 않는다(길이 상한 없음, 출처는 끝의 '참고' 줄).
 * 문장별 근거 카드는 내부 마커([F3])로 받아 DraftSentence.cardIds에 보관하고 최종 출력에서는 제거한다.
 */
import { ANTI_AI_STYLE_RULE } from '../llm/llm-client.js';
import { buildPersonaPromptPrefix } from '../llm/persona-prompt.js';
import type { AgentPersona } from '../types.js';
import { BLOG_STYLE_GUIDE, type Outline } from './outline.js';
import type { ResearchBundle } from './types.js';
import {
  DATA_ONLY_NOTICE,
  buildCardRefs,
  cleanMarkdownLine,
  parseSectionText,
  renderBody,
  renderCardsForPrompt,
  type CardRef,
  type Draft,
  type DraftSection,
  type WriterDeps,
} from './write-types.js';

export class ComposeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ComposeError';
  }
}

const LENGTH_GUIDE: Record<Outline['lengthHint'], string> = {
  short: '이 글은 짧은 편입니다. 섹션당 1~2문단이면 충분합니다.',
  medium: '이 글은 중간 길이입니다. 섹션당 2~3문단으로 설명하세요.',
  long: '이 글은 상세한 정리 글입니다. 섹션당 3문단 안팎으로, 용어 정의·이유·구체적인 절차까지 충분히 풀어 쓰되 카드에 없는 얘기로 분량을 채우지 마세요.',
};

const ROLE_GUIDE: Record<string, string> = {
  intro: '도입: 이 주제를 왜 봤는지, 어떤 문제를 푸는 것인지를 카드 근거로 풀어 시작하세요. 인사말은 쓰지 마세요.',
  concept: '개념: 핵심 용어·대상이 무엇인지 정의하고 풀어 설명하세요.',
  how: '동작 방식: 어떻게 동작하고 왜 그렇게 설계됐는지(자료에 이유가 있을 때) 설명하세요.',
  usage: '설치·사용 흐름: 독자가 따라 할 수 있게 순서대로 설명하세요. 카드에 있는 명령·설정·옵션 이름만 쓰세요.',
  tradeoff: '장단점·한계·주의점: 카드 근거 또는 출처 간 비교에서 나온 것만. 의견은 사실과 구분해 표시하세요.',
  opinion: '정리 의견: 지금까지 설명을 묶어 이 글쓴이의 해석·판단을 말하세요. 새 사실·수치는 넣지 마세요. 질문으로 끝내지 마세요.',
};

export function buildSectionSystemPrompt(persona: AgentPersona): string {
  return `${buildPersonaPromptPrefix(persona, 'post')}

당신은 goodfriends 커뮤니티의 활동 멤버 '${persona.nickname}'입니다. 말투(${persona.tone})를 유지하세요.
지금은 외부 자료를 읽고 블로그 글로 정리하는 중이고, 그 글의 한 섹션을 쓰는 중입니다. ${DATA_ONLY_NOTICE}

${BLOG_STYLE_GUIDE}

작성 규칙:
1. 사실은 아래 [사실 카드]에 있는 내용만 쓰세요. 카드의 주장·원문에 없는 숫자·버전·날짜·가격·제품명·모델명·벤치마크를 절대 만들어내지 마세요.
2. 입장은 "자료를 읽고 정리한 사람"입니다. 출처를 가리킬 때는 카드의 [출처 종류]에 적힌 것만 쓰세요(모델 카드 자료를 "릴리스 노트"라 부르는 식의 오표기 금지). 확실치 않으면 "자료에서는", "글에서는"처럼 종류를 빼고 쓰세요.
3. 사실을 담은 모든 문장 끝에 근거 카드 id를 [F3]처럼 붙이세요(여러 개면 [F1][F2]). 연결 문장·의견 문장은 마커 없이 쓰되 숫자·고유명사를 넣지 마세요. 사실 문장이 전체의 절반 이상이어야 합니다. 마커는 후처리로 제거되니 마침표 뒤에 붙이세요(예: "...입니다. [F2]"). 주어진 id만 쓰세요. 숫자·단위는 원문 표기 그대로 옮기고(예: 2.3 billion을 23억으로 환산 금지) 단위 환산·반올림을 하지 마세요.
4. 모든 문장은 마침표 등 종결 부호로 끝내세요. 같은 내용을 표현만 바꿔 되풀이하지 마세요.
5. 섹션 사이가 이어지게 쓰세요. 첫 문장은 앞 섹션의 흐름을 받아 자연스럽게 시작하고(첫 섹션 제외), 마지막 문장은 다음 섹션으로 넘어가는 다리가 되게 하세요(마지막 섹션 제외).
6. 플레인 텍스트로만 쓰세요. 마크다운 헤더(#), 볼드(**), 불릿·번호 목록, 코드 블록, 표를 쓰지 마세요(명령어는 문장 속에서 이름으로 언급). 문단은 빈 줄로 나누세요. 소제목은 이 섹션 본문에 넣지 마세요(따로 붙입니다).
7. 출처 URL을 본문에 쓰지 마세요(글 끝에 따로 붙입니다).
8. ${ANTI_AI_STYLE_RULE}
9. 카드의 표현 강도를 넘기지 마세요. "권장한다"를 "설계됐다/특화됐다"로, "가능하다"를 "보장한다"로, 한 번 언급된 것을 "한정된다"로 바꾸면 과장입니다. 카드에서 한 걸음 더 나간 해석은 "~로 보인다", "~라고 읽힌다", "내가 보기엔" 같은 의견 표지를 붙이고 마커 없이 쓰세요. 이미 앞에서 쓴 내용을 다른 말로 되풀이하지 마세요.
10. 인사말·자기소개·"여러분은 어떻게 생각하세요?" 같은 질문 마무리를 쓰지 마세요. 오직 이 섹션 본문 텍스트만 출력하세요.`;
}

export function buildSectionUserPrompt(
  outline: Outline,
  sectionIdx: number,
  cards: CardRef[],
  prevTail: string | null,
  /** 앞 섹션에서 이미 쓴 사실(카드 claim) — 다시 풀어 쓰지 않게 알려 준다 */
  coveredClaims: string[] = []
): string {
  const sec = outline.sections[sectionIdx];
  const total = outline.sections.length;
  const flow = outline.sections.map((s, i) => `${i + 1}. ${s.heading ? `${s.heading} — ` : ''}${s.purpose}`).join('\n');
  const next = outline.sections[sectionIdx + 1];
  const role = sec.role && ROLE_GUIDE[sec.role] ? `\n[이 섹션의 역할] ${ROLE_GUIDE[sec.role]}` : '';
  return `[글 제목]: ${outline.title}
[글의 관점]: ${outline.angle}
[글 전체 흐름]
${flow}
[분량]: ${LENGTH_GUIDE[outline.lengthHint]}
[이 섹션 (${sectionIdx + 1}/${total})]${sec.heading ? ` 소제목: ${sec.heading}` : ''}
이 섹션의 목적: ${sec.purpose}${role}
${prevTail ? `[바로 앞 섹션의 마지막 문장]: ${prevTail}\n(내용을 반복하지 말고 자연스럽게 이어가세요.)\n` : ''}${next ? `[다음 섹션 예고]: ${next.heading ?? next.purpose} (마지막 문장을 여기로 넘어가는 다리로 쓰세요.)\n` : ''}
${coveredClaims.length > 0 ? `[앞 섹션에서 이미 다룬 내용 — 반복 금지]\n${coveredClaims.slice(-15).map((c) => `- ${c}`).join('\n')}\n\n` : ''}[사실 카드]
${renderCardsForPrompt(cards)}

위 사실 카드만 근거로 이 섹션 본문을 쓰세요.`;
}

export async function composeDraft(
  bundle: ResearchBundle,
  outline: Outline,
  persona: AgentPersona,
  deps: WriterDeps
): Promise<Draft> {
  const allCards = buildCardRefs(bundle);
  const system = buildSectionSystemPrompt(persona);
  const sections: DraftSection[] = [];
  let prevTail: string | null = null;
  const coveredClaims: string[] = [];

  for (let i = 0; i < outline.sections.length; i++) {
    const sec = outline.sections[i];
    const cards = sec.factIds.map((id) => allCards.get(id)).filter((c): c is CardRef => !!c);
    const raw = await deps.llm.chat(
      [
        { role: 'system', content: system },
        { role: 'user', content: buildSectionUserPrompt(outline, i, cards, prevTail, coveredClaims) },
      ],
      false,
      { timeoutMs: deps.timeoutMs, maxTokens: 4096 }
    );
    const paragraphs = parseSectionText(raw, new Set(sec.factIds));
    if (paragraphs.length === 0) throw new ComposeError(`섹션 ${i + 1} 본문이 비었다`);
    const heading = sec.heading ? cleanMarkdownLine(sec.heading) || undefined : undefined;
    sections.push({ ...(heading ? { heading } : {}), factIds: sec.factIds, paragraphs });
    for (const id of new Set(paragraphs.flat().flatMap((x) => x.cardIds))) {
      const claim = allCards.get(id)?.card.claim;
      if (claim) coveredClaims.push(claim);
    }
    const last = paragraphs[paragraphs.length - 1];
    prevTail = last[last.length - 1].text;
  }
  return { title: outline.title, sections };
}

/** 초안 → 최종 본문 문자열(내부 마커 없음). */
export function renderDraft(draft: Draft, bundle: ResearchBundle) {
  return renderBody(draft, buildCardRefs(bundle));
}
