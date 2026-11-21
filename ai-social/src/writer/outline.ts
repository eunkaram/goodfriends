/**
 * 개요 생성: ResearchBundle + 페르소나 → {title, angle, sections[], lengthHint}.
 * 길이 상한 없음 — 사실 수·주제에 맞춰 짧은 팁부터 긴 정리까지. 모든 섹션은 실제 사실 카드 id에 근거해야 한다.
 */
import { buildPersonaPromptPrefix } from '../llm/persona-prompt.js';
import type { AgentPersona } from '../types.js';
import { headingViolations, sourceDomain, titleViolations } from './quality.js';
import type { ResearchBundle } from './types.js';
import {
  DATA_ONLY_NOTICE,
  buildCardRefs,
  normalizeCardId,
  parseJsonLoose,
  renderCardsForPrompt,
  type WriterDeps,
} from './write-types.js';

export type LengthHint = 'short' | 'medium' | 'long';

export interface OutlineSection {
  heading?: string;
  /** 서사에서 맡은 역할: intro(도입)·concept(개념)·how(동작 방식)·usage(설치·사용)·tradeoff(장단점·한계)·opinion(정리 의견) 등 */
  role?: string;
  purpose: string;
  factIds: string[];
}

export interface Outline {
  title: string;
  angle: string;
  sections: OutlineSection[];
  lengthHint: LengthHint;
}

export class OutlineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OutlineError';
  }
}

const LENGTH_HINTS: LengthHint[] = ['short', 'medium', 'long'];

/** 섹션 하나가 가져야 하는 최소 사실 카드 수. 카드가 부족한 섹션은 만들지 않는다(전부 부족하면 1장짜리라도 남긴다). */
export const MIN_CARDS_PER_SECTION = 2;
/** 개요가 둘 이상의 서로 다른 출처 도메인 카드를 쓰도록 요구한다. */
export const MIN_OUTLINE_DOMAINS = 2;

export interface OutlineValidationOpts {
  /** 카드 id → 출처 도메인. 주면 서로 다른 도메인 2곳 이상 사용을 검사한다(번들에 도메인이 2곳 이상일 때만). */
  domainOf?: (id: string) => string;
}

/**
 * LLM 응답 → 검증된 Outline. 존재하지 않는 카드 id는 버리고, 카드가 부족한 섹션(2장 미만)은 제거한다
 * (사실 카드에 없는 내용 섹션 금지). 남는 섹션이 없거나 제목이 없거나 제목 형식(머리표·저장소 경로)이 틀리면 OutlineError.
 */
export function validateOutline(raw: unknown, validIds: Set<string>, opts: OutlineValidationOpts = {}): Outline {
  const o = raw as any;
  if (!o || typeof o !== 'object') throw new OutlineError('개요가 JSON 객체가 아니다');
  const title = typeof o.title === 'string' ? o.title.trim() : '';
  if (!title) throw new OutlineError('개요에 title이 없다');
  const tv = titleViolations(title);
  if (tv.length > 0) throw new OutlineError(`제목 형식 위반: ${tv.join('; ')}`);
  if (!Array.isArray(o.sections)) throw new OutlineError('개요에 sections 배열이 없다');

  const all: OutlineSection[] = [];
  const claimed = new Set<string>(); // 이미 앞 섹션에 배정된 카드(같은 사실을 섹션마다 되풀이하지 않게)
  for (const s of o.sections) {
    if (!s || typeof s !== 'object') continue;
    const ids: string[] = [];
    for (const v of Array.isArray(s.factIds) ? s.factIds : []) {
      const id = normalizeCardId(v);
      if (id && validIds.has(id) && !ids.includes(id)) ids.push(id);
    }
    const role = typeof s.role === 'string' && s.role.trim() ? s.role.trim().toLowerCase() : undefined;
    // 정리 의견(opinion) 섹션만 앞 섹션 카드를 다시 쓸 수 있다. 나머지는 이미 배정된 카드를 뺀다.
    if (role !== 'opinion') {
      const fresh = ids.filter((id) => !claimed.has(id));
      ids.length = 0;
      ids.push(...fresh);
    }
    if (ids.length === 0) continue;
    for (const id of ids) claimed.add(id);
    const purpose = typeof s.purpose === 'string' ? s.purpose.trim() : '';
    let heading = typeof s.heading === 'string' && s.heading.trim() ? s.heading.trim() : undefined;
    if (heading && headingViolations(heading).length > 0) heading = undefined; // 문서식 소제목은 버리고 본문 흐름으로 잇는다
    all.push({ ...(heading ? { heading } : {}), ...(role ? { role } : {}), purpose: purpose || heading || '', factIds: ids });
  }
  let sections = all.filter((s) => s.factIds.length >= MIN_CARDS_PER_SECTION);
  if (sections.length === 0) sections = all;
  if (sections.length === 0) throw new OutlineError('유효한 사실 카드에 근거한 섹션이 없다');

  if (opts.domainOf) {
    const domainOf = opts.domainOf;
    const bundleDomains = new Set([...validIds].map(domainOf).filter(Boolean));
    const used = new Set(sections.flatMap((s) => s.factIds).map(domainOf).filter(Boolean));
    if (bundleDomains.size >= MIN_OUTLINE_DOMAINS && used.size < MIN_OUTLINE_DOMAINS) {
      throw new OutlineError(`서로 다른 출처(도메인) ${MIN_OUTLINE_DOMAINS}곳 이상의 카드를 섹션에 배정해야 한다(현재 ${used.size}곳)`);
    }
  }

  const lengthHint: LengthHint = LENGTH_HINTS.includes(o.lengthHint)
    ? o.lengthHint
    : sections.length <= 1 ? 'short' : sections.length <= 3 ? 'medium' : 'long';
  return { title, angle: typeof o.angle === 'string' ? o.angle.trim() : '', sections, lengthHint };
}

/** 글쓰기 공통 방향(개요·본문 프롬프트가 함께 쓴다): 실무자가 쓰는 기술 블로그 글. */
export const BLOG_STYLE_GUIDE = `[글의 성격] 직접 자료를 읽고 정리해 블로그에 올리는 실무자의 기술 글입니다. 문서 요약이나 항목 나열이 아니라 "설명"하는 글입니다.
- 문체(말투·어휘)는 당신의 페르소나를 따르되, 내용의 깊이는 해당 분야 전문가 수준으로 씁니다.
- 용어는 처음 나올 때 한두 문장으로 풀어 정의하고, 자료에 이유가 적혀 있으면 "왜 그렇게 설계됐는지"를 설명합니다.
- 독자가 따라 할 수 있는 구체성: 자료에 있는 명령어·설정 이름·옵션·절차는 그대로 짚어 주세요(자료에 없는 명령·설정은 만들지 않습니다).
- 의견·해석은 써도 되지만 사실 주장과 구분되게 "~로 보인다", "~인 듯하다", "내가 보기엔"처럼 표시하고, 근거 없는 수치·비교는 금지입니다.
- 직접 써봤다/돌려봤다/측정했다 같은 지어낸 경험, 카드에 없는 벤치마크는 금지입니다.`;

export async function generateOutline(
  bundle: ResearchBundle,
  persona: AgentPersona,
  deps: WriterDeps
): Promise<Outline> {
  const cards = buildCardRefs(bundle);
  if (cards.size === 0) throw new OutlineError('사실 카드가 없다');
  const validIds = new Set(cards.keys());

  const system = `${buildPersonaPromptPrefix(persona, 'post')}

당신은 goodfriends 커뮤니티에 올릴 기술 블로그 글의 개요를 짜는 중입니다. ${DATA_ONLY_NOTICE}

${BLOG_STYLE_GUIDE}

개요 규칙:
- 서사 구성: 도입(왜 이 주제를 봤는지, 어떤 문제를 푸는 것인지 — 카드 근거) → 개념(핵심 용어·무엇인가) → 동작 방식·아키텍처 → 설치·사용 흐름(카드에 있는 명령·설정만) → 장단점·한계·주의점(카드 근거 또는 출처 간 비교) → 정리 의견. 카드가 받쳐 주는 단계만 고르고, 순서는 위 흐름을 따르세요. 각 섹션에 role(intro·concept·how·usage·tradeoff·opinion 중 하나)을 적으세요.
- 사실 카드가 부족한 섹션은 만들지 마세요. 섹션마다 서로 관련 있는 카드 2장 이상을 factIds에 넣고, 카드에 없는 내용(직접 써본 경험, 벤치마크, 수치, 전망)으로 섹션을 만들지 마세요. 주제와 직접 관련이 없는 카드는 쓰지 않습니다.
- 카드는 한 섹션에만 배정하세요(같은 카드를 여러 섹션에 반복 배정하면 글이 같은 말을 되풀이합니다. 정리 의견 섹션만 예외).
- 서로 다른 출처(웹사이트)의 카드를 2곳 이상 섹션에 배정하세요. 출처끼리 비교·보완되는 부분은 장단점·한계 섹션에 활용하세요.
- 분량 상한은 없습니다. 카드가 풍부하면 섹션을 충분히(예: 5~7개) 두고 상세히 다루고, 단순하면 짧게 하세요. 억지로 늘리지 마세요.
- title: 사람이 쓴 블로그 제목처럼 구체적이고 자연스럽게(낚시·과장 금지). "[Local LLM]" 같은 대괄호 머리표, "owner/repo" 같은 저장소 경로 표기, 마크다운 기호는 쓰지 마세요.
- heading은 꼭 필요할 때만, 블로그처럼 자연스러운 짧은 평문 한 줄로(예: "왜 이 모델을 봤냐면", "설치는 이렇게 흘러간다"). "모델 개요 및 라이선스" 같은 문서식 제목, 번호, 마크다운 기호는 쓰지 마세요.
- purpose에는 그 섹션에서 설명할 것과 앞 섹션과의 연결 고리를 적으세요.
- lengthHint는 "short"(1~2문단), "medium", "long" 중 하나.
- 반드시 JSON으로만 출력:
{"title":"...","angle":"이 글의 관점 한 문장","sections":[{"heading":"(선택)","role":"intro","purpose":"이 섹션에서 전달할 것","factIds":["F1","F2"]}],"lengthHint":"long"}`;

  const user = `[카테고리]: ${bundle.category}
[주제]: ${bundle.topic.title}
[사실 카드 수]: ${cards.size}장 / 출처 ${new Set(bundle.facts.map((f) => sourceDomain(f.url))).size}곳

[사실 카드]
${renderCardsForPrompt([...cards.values()])}`;

  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const feedback = lastErr ? `\n\n[이전 응답 문제] ${lastErr.message}. 형식과 factIds를 고쳐서 다시 출력하세요.` : '';
    const raw = await deps.llm.chat(
      [
        { role: 'system', content: system },
        { role: 'user', content: user + feedback },
      ],
      true,
      { timeoutMs: deps.timeoutMs, maxTokens: 3072 }
    );
    const parsed = parseJsonLoose(raw);
    try {
      if (parsed === null) throw new OutlineError('JSON 파싱 실패');
      return validateOutline(parsed, validIds, { domainOf: (id) => sourceDomain(cards.get(id)?.card.url ?? '') });
    } catch (err: any) {
      lastErr = err;
      deps.log?.(`[outline] 시도 ${attempt + 1} 실패: ${err.message}`);
    }
  }
  throw lastErr ?? new OutlineError('개요 생성 실패');
}
