/**
 * 글 마무리 품질 유틸(순수 함수): 제목 형식 검사, 마커 제거 뒤 공백·구두점 정리, 문장 끝 마침표 보정,
 * 근접 중복 문장 제거, 출처 도메인 수 계산. 새 사실을 만들지 않고 "없애거나 다듬기만" 한다.
 */
import type { Draft, DraftSentence } from './write-types.js';
import type { CheapPolishReport } from './cheap-polish.js';

// ── 제목·소제목 형식 ────────────────────────────────────────────────

/** `owner/repo` 형태 토큰(저장소 경로). CI/CD·I/O·and/or 같은 흔한 표기는 제외한다. */
const SLASH_ALLOW = new Set(['and/or', 'input/output', 'read/write', 'on/off', 'yes/no', 'client/server', 'pre/post', 'train/test']);

export function findRepoPath(text: string): string | null {
  for (const m of text.matchAll(/(?<![\w./:-])([A-Za-z0-9][\w.-]*)\/([A-Za-z0-9][\w.-]*)(?![\w/-])/g)) {
    const [whole, a, b] = m;
    if (SLASH_ALLOW.has(whole.toLowerCase())) continue;
    if (/^\d+$/.test(a) && /^\d+$/.test(b)) continue; // 24/7, 1/2
    if (a === a.toUpperCase() && b === b.toUpperCase()) continue; // CI/CD, I/O
    if (a.length < 2 || b.length < 2) continue;
    return whole;
  }
  return null;
}

/**
 * 제목 금지 규칙의 프롬프트 문구(제목 재생성 프롬프트가 쓴다). titleViolations의 규칙을 바꾸면 여기도 함께 고친다
 * (quality.test.ts가 규칙별 대표 제목과 이 문구의 키워드를 짝지어 검사한다).
 */
export const TITLE_RULES_TEXT = `금지: 출처를 읽은·따라간 행위를 내세운 제목("~ 읽고 정리한 메모/후기", "~를 읽고", "릴리스 노트 정리", "~ 따라가 본 기록"), 출처 이름(README·공식 블로그 등)을 내세운 제목, 직접 해 봤다는 뜻("써 보니/설치해 보니"), 대괄호 머리표, "owner/repo" 경로, 마크다운 기호, 보고서형("X: Y 분석"·"~ 개요"), 문장형("~합니다/~입니다"·마침표), 메타("~를 정리합니다"·"~에 대해 알아보자"). 내용·관점(무엇이 어떻게 달라졌나·왜 눈에 걸리나)을 말하는 명사구나 질문으로 80자 이하.`;

/** 제목 위반 사유 목록(비면 통과): 머리표 `[...]`, 저장소 경로, 마크다운 기호, 너무 짧거나 긴 제목. */
export function titleViolations(title: string): string[] {
  const t = title.trim();
  const out: string[] = [];
  if (!t) return ['제목이 비었다'];
  if (/^\s*[\[【][^\]】]{1,40}[\]】]/.test(t)) out.push('제목 머리표([...]) 금지');
  else if (/[\[【][^\]】]*[\]】]/.test(t)) out.push('제목에 대괄호 표기 금지');
  const repo = findRepoPath(t);
  if (repo) out.push(`제목에 저장소 경로(${repo}) 금지 — 사람이 쓴 블로그 제목처럼`);
  if (/^#{1,6}\s|\*\*|`/.test(t)) out.push('제목에 마크다운 기호 금지');
  if (t.length > 80) out.push('제목이 너무 길다(80자 이하)');
  if (hasExperienceClaim(t)) out.push('제목에 직접 해 봤다는 뜻의 표현("설치해 보니" 등) 금지 — 자료를 읽은 입장');
  if (isReportTitle(t)) out.push('보고서형 제목("X: Y 분석", "~ 개요" 등) 금지 — 사람이 쓴 블로그 제목처럼');
  if (isSentenceTitle(t)) out.push('문장형 제목(마침표·"~합니다/~입니다/~했습니다"로 끝남) 금지 — 제목은 명사구·질문 등 제목답게');
  if (isMetaTitle(t)) out.push('보고서·메타 제목("~를 참고하여", "~를 정리합니다", "~에 대해 알아보자" 등) 금지 — 글이 무엇을 하는지가 아니라 내용을 말하는 제목');
  const srcName = sourceNameInTitle(t);
  if (srcName) out.push(`제목에 출처 이름("${srcName}") 금지 — 주제 대상을 내세우고 출처 종류는 본문에서`);
  if (isReadingMetaTitle(t)) out.push('출처 읽기형 제목("~ 읽고 정리한 메모/후기", "~를 읽고", "릴리스 노트 정리" 등) 금지 — 읽었다는 행위가 아니라 내용(무엇이 어떻게 달라졌나·왜 눈에 걸리나)을 말하는 제목');
  return out;
}

/**
 * 출처를 읽은 행위를 내세운 제목: "~ 읽고 정리한 메모/정리/후기", "~를 읽고"(읽기 동사가 있는 것만 — "로컬 LLM으로 노트 정리" 같은 제목은 통과).
 * "릴리스 노트"가 내용 대상인 제목("v1.0.0, 시맨틱 버저닝과 MoE 캐시가 바꾸는 것")은 통과한다(읽는 행위·정리 접미가 끝에 올 때만 거절).
 * "읽다가 ~가 눈에 걸린다"는 읽다가+서술형이라 걸리지 않는다.
 */
const READING_SRC_WORD = '(?:릴리[스즈]\\s*노트|공식\\s*블로그|블로그\\s*글?|공식\\s*문서|문서|README(?:\\.md)?|기사|발표(?:문|\\s*자료)?|공지|changelog)';
const READING_VERB = '(?:따라가\\s*본|훑어\\s*본|살펴\\s*본|읽어\\s*본|읽고\\s*정리한|보고\\s*정리한|읽은|훑은|따라간)';
const READING_META_TITLE_RES: RegExp[] = [
  /읽고\s*(?:\S+\s+){0,2}(?:정리(?:한|해\s*본|함|했다|했음|했습니다|해\s*봤다|해\s*보았다)?|메모|후기|기록|노트|리뷰)(?:\s*(?:메모|글|후기|기록|노트))?$/,
  /(?:를|을)\s*(?:읽고|읽어\s*보고|읽은\s*뒤)$/,
  // "릴리스 노트와 공식 블로그를 따라가 본 메모": 출처 낱말 + 읽기·따라가기류 동사 + 메모/정리/후기/기록으로 끝남(출처 낱말이 없으면 "MoE 캐시를 따라가 본 기록"은 통과)
  new RegExp(`${READING_SRC_WORD}.*${READING_VERB}\\s*(?:메모|정리|후기|노트\\s*정리|노트|기록)$`, 'i'),
];
export function isReadingMetaTitle(title: string): boolean {
  const t = title.trim().replace(/[.!?。]+$/g, '');
  return READING_META_TITLE_RES.some((re) => re.test(t));
}

// ── 용어 오기 교정표·소제목 단계 접두 ─────────────────────────────────

/** 자주 틀리는 외래어 표기의 작은 결정적 교정표(앞 표기 → 바른 표기). 오탐 없는 것만 둔다. */
export const TERM_FIXES: [RegExp, string][] = [
  [/버전링/g, '버저닝'], // 시맨틱 버전링 → 시맨틱 버저닝
  [/하이퍼\s?파라메터/g, '하이퍼파라미터'],
  [/파라메터/g, '파라미터'],
  [/레퍼지토리|레포지터리/g, '리포지토리'],
  [/어플리케이션/g, '애플리케이션'],
  // plateau의 오역("플레이트 현상" → 정체 현상). 앞에 "정체되는/정체하는"이 이미 있으면 "정체되는 현상"으로(같은 말 반복 방지)
  [/(정체(?:되|하)[가-힣]*\s)플(?:레이트|래토)\s?현상/g, '$1현상'],
  [/플(?:레이트|래토)\s?현상/g, '정체 현상'],
];
/** 교정표를 적용한다. 백틱 코드·URL은 건드리지 않는다. */
export function fixTerms(text: string): string {
  return text
    .split(/(`[^`]*`|https?:\/\/\S+)/)
    .map((part, i) => (i % 2 === 1 ? part : TERM_FIXES.reduce((acc, [re, to]) => acc.replace(re, to), part)))
    .join('');
}

/** "N단계:" 소제목 접두. */
export const STEP_PREFIX_RE = /^\s*\d+\s*단계\s*[:：]\s*/;
/** 절차(설치·사용 단계)를 따라가는 섹션 역할. 그 밖 역할(개념·동작·장단점·릴리스 소개)의 소제목엔 "N단계:" 접두를 붙이지 않는다. */
export const PROCEDURAL_ROLES = ['usage'];
/** 절차 절이 아닌(역할이 usage가 아닌) 섹션의 "N단계:" 접두를 뗀 소제목. 해당 없거나(역할 미상 포함) 떼면 비면 null. */
export function stepPrefixStripped(heading: string, role?: string): string | null {
  if (!STEP_PREFIX_RE.test(heading)) return null;
  if (!role || PROCEDURAL_ROLES.includes(role)) return null;
  const rest = heading.replace(STEP_PREFIX_RE, '').trim();
  return rest ? rest : null;
}

/** 문장처럼 끝나는 제목: 마침표, 또는 "~합니다/~입니다/~했습니다/~됩니다" 등 격식 서술형 종결. */
export function isSentenceTitle(title: string): boolean {
  const t = title.trim().replace(/["'”’)\]]+$/g, '');
  if (/[.。]$/.test(t)) return true;
  return /(?:습니다|입니다|합니다|됩니다|십니다|랍니다|해요|이에요|예요)[!.]?$/.test(t);
}

/** 글이 하는 일을 서술형으로 끝맺는 어미("정리합니다/살펴봅니다/알아보자/정리해 본다"). 제목이 이걸로 끝날 때만 메타 제목이다("메시지를 정리한 규칙" 같은 명사구는 통과). */
const META_ENDING = '(?:합니다|한다|하겠습니다|하자|봅니다|본다|보겠습니다|봅시다|보자|보죠|드립니다|드리겠습니다|드려요)[.!]?';
const META_VERB = '(?:정리|살펴|알아|짚어|분석|소개|다뤄|다루어|설명)(?:\\s*해)?';
const META_TITLE_RES: RegExp[] = [
  new RegExp(`(?:를|을)\\s*${META_VERB}\\s*${META_ENDING}$`),
  new RegExp(`에\\s*(?:대해|대하여|관해|관하여)\\s*${META_VERB}\\s*${META_ENDING}$`),
  /(?:알아보자|살펴보자|정리해\s*보자|짚어보자|알아봅시다|살펴봅시다|알아보겠습니다|살펴보겠습니다)[.!]?$/,
  /(?:정리|살펴보기|알아보기|소개)해?\s*(?:본|봅)니다[.!]?$/,
];
/** "~를 참고하여 …를 정리합니다"·"~에 대해 알아보자"처럼 글이 하는 일을 말하는 보고서·메타 제목. */
export function isMetaTitle(title: string): boolean {
  const t = title.trim();
  return META_TITLE_RES.some((re) => re.test(t));
}

const SRC_NOUN = '(?:웹\\s*문서|(?:관련|공식)\\s*(?:자료|문서|기사|웹\\s*페이지)|문서|자료|원문|기사|출처)';
const SRC_REF = '참고(?:하여|해서|하고)'; // "참고해 만든"·"참고용" 같은 형태는 제외
const SRC_REPORT = '(?:정리|살펴|분석|소개|설명|요약)'; // 출처를 보고 글이 하는 일(보고서·메타)
// 낱말 경계·형태를 제한한다("문서를 읽고 쓰는 협업 도구", "README 본문에서 시작하는 …", "README 읽기 좋은 …", "자료를 참고해 만든 …"은 통과).
// 애매한 일반 명사(문서·자료 등)는 보고 글이 하는 일(정리·살펴·분석…)과 함께 나올 때만 거절한다.
const SOURCE_NAME_RES: RegExp[] = [
  /\bREADME(?:\.md)?\s*(?:를|을)\s*(?:읽(?:고|어|은|으며)|보고|참고(?:하여|해서|하고)|정리|살펴)/i,
  /\bREADME(?:\.md)?\s*(?:로|으로)\s*읽/i,
  /\bREADME(?:\.md)?\s*(?:와|과|및)\s*(?:관련\s*)?(?:웹\s*)?(?:문서|자료|페이지)/i,
  /\bREADME(?:\.md)?\s*(?:정리|요약|분석|리뷰)(?![가-힣])/i,
  /(?:관련\s*)?웹\s*문서\s*(?:정리|요약)(?![가-힣])/,
  new RegExp(`(?<![가-힣])${SRC_NOUN}\\s*(?:를|을)\\s*${SRC_REF}\\s*(?:\\S+\\s+){0,6}${SRC_REPORT}`),
  new RegExp(`(?<![가-힣])${SRC_NOUN}\\s*(?:를|을)\\s*(?:읽고|보고)\\s*${SRC_REPORT}`),
  /(?<![가-힣])(?:문서|자료|원문|기사|출처)에서\s*(?:\S+\s+){0,3}읽(?:다|었다|는다)[.!]?$/,
];
/** 제목에 출처 이름(README·관련 웹 문서·"문서에서 읽다" 등)을 내세웠으면 그 구절, 아니면 null. */
export function sourceNameInTitle(title: string): string | null {
  for (const re of SOURCE_NAME_RES) {
    const m = re.exec(title);
    if (m) return m[0].trim();
  }
  return null;
}

/** 보고서 명사로 끝나는 제목어. */
const REPORT_NOUN = '(?:분석|고찰|개요|연구|평가|리뷰|소개|정리|가이드|심층\\s*분석|종합\\s*분석|총정리|해설)';
const REPORT_TITLE_RES = [
  new RegExp(`^[^:：]{2,}[:：]\\s*.+\\s${REPORT_NOUN}$`), // "X: Y 분석"
  /^[^:：]{2,}[:：]\s*.+(?:분석|고찰|개요|연구)$/, // "X: Y분석"
  /(?:^|\s)(?:에\s*대한\s*)?(?:분석|고찰|개요)$/, // "… 분석", "… 개요"
  /(?:에\s*대한|에\s*관한)\s*(?:분석|고찰|연구|소개)/,
  /\s및\s[^\s]+\s(?:분석|고찰|개요)$/,
];

/** "X: Y 분석"처럼 보고서 제목으로 읽히는지. */
export function isReportTitle(title: string): boolean {
  const t = title.trim();
  return REPORT_TITLE_RES.some((re) => re.test(t));
}

/**
 * 내용 없는 틀 이름·역할 설명 소제목("왜 이 글을 쓰나", "들어가며", "도입", "서론", "마치며", "결론", "정리", "요약" 등).
 * 프롬프트의 역할 설명(ROLE_GUIDE 등)을 모델이 소제목으로 옮긴 것을 거른다. 틀 이름 뒤에 내용이 붙은 소제목("결론: 팀이 쓰려면")은 허용하지 않는다(모두 틀 이름만 있는 경우만 거절).
 */
const META_HEADING_RES: RegExp[] = [
  /^(?:왜\s*)?이\s*글을\s*(?:쓰(?:나|냐|는가|는지|게\s*됐나|게\s*되었나|는\s*(?:이유|계기|까닭|배경|목적)|게\s*된\s*(?:이유|계기|까닭|배경|목적))|썼나|썼는가|쓴\s*(?:이유|계기|까닭|배경|목적))$/, // 왜 이 글을 쓰나 / 이 글을 쓰게 된 계기 (소제목 전체가 틀 이름일 때만)
  /^(?:이\s*)?글(?:을)?\s*(?:쓰는|쓴|쓰게\s*된)\s*(?:이유|계기|까닭|배경|목적)$/,
  /^(?:들어가며|들어가는\s*말|들어가기|시작하며|시작하는\s*말|여는\s*말|머리말|서문|서론|도입부?|인트로(?:덕션)?|intro(?:duction)?|오프닝|프롤로그)$/i,
  /^(?:마치며|마치는\s*말|맺으며|맺는\s*말|닫는\s*말|끝맺으며|결론|결어|맺음말|마무리|정리|요약|총정리|한\s*줄\s*요약|에필로그|conclusion|summary|outro|wrap[- ]?up)$/i,
  /^(?:설치(?:·|와|\s*및\s*)?사용\s*흐름|장단점(?:·|과|\s*및\s*)?한계(?:(?:·|,)?\s*걸리는\s*점)?|정리\s*의견)$/, // 역할 설명(ROLE_GUIDE) 그대로
];
export function isMetaHeading(heading: string): boolean {
  const t = heading.trim().replace(/[\s.:：!?？…]+$/g, '').replace(/^[#\-*\s]+/, '').trim();
  return META_HEADING_RES.some((re) => re.test(t));
}

/** 소제목 위반 사유: 머리표·마크다운·번호 매김·너무 긴 줄(문서식 소제목 방지). */
export function headingViolations(heading: string): string[] {
  const t = heading.trim();
  const out: string[] = [];
  if (/^[\[【]/.test(t)) out.push('소제목 머리표 금지');
  if (/^\d+[.)]\s|^제?\s?\d+\s?[장절부]/.test(t)) out.push('소제목 번호 매김 금지');
  if (/[.。]$/.test(t)) out.push('소제목 끝 마침표 금지');
  if (t.length > 50) out.push('소제목이 너무 길다(50자 이하)');
  if (isMetaHeading(t)) out.push('역할·틀 이름 소제목 금지(내용을 말하는 소제목만)');
  return out;
}

/**
 * 소제목이 문장형인가: 서술 어미(~습니다/니다/해요체 ~요/함/임/됨 …)로 끝난다. strict(검수 단계의 소제목 수정·재생성 채택용)면 평서 ~다 끝도 문장형.
 * 일반 규칙(headingViolations)에는 넣지 않는다 — statement 스타일 페르소나는 문장형 소제목이 정상이고 개요·compose는 그대로 둔다.
 * 길이 상한은 headingViolations(50자)가 이미 본다.
 */
export function isSentenceLikeHeading(heading: string, strict = false): boolean {
  const t = heading.trim().replace(/[\s.。!?？…]+$/g, '');
  if (/(?:습니다|입니다|니다)$/.test(t) || /(?:에요|예요|어요|아요|여요|해요|가요|와요|네요|군요|죠|지요|까요|세요|래요|워요|려요|돼요)$/.test(t)) return true;
  if (/(?:것임|있음|없음|됨|아님|이?었음)$/.test(t) || /(?<![포잠])함$/.test(t)) return true;
  // 평서 "~다" 끝은 개요의 구어체 소제목에도 흔해 수정 결과 채택(strict)에서만 문장형으로 본다
  return strict && /[가-힣]다$/.test(t);
}

/** 판단 역할(tradeoff·opinion) 절의 관점형 소제목("~의 시각", "걸리는 점") — 사실 주장이 아니라 리뷰어 근거 대조를 완화한다(수치·버전이 없을 때). */
export function isViewpointHeading(heading: string): boolean {
  const t = heading.trim();
  if (/\d/.test(t)) return false;
  return /(?:의\s*(?:시각|관점|입장|시선|생각)|걸리는\s*점|아쉬운\s*점|주의할\s*점|생각해\s*볼\s*점|내\s*생각|한계)$/.test(t);
}

const DEFAULT_HEADINGS: Record<string, string[]> = {
  concept: ['핵심 개념', '알아 둘 개념', '개념 짚어 보기'],
  how: ['동작 방식', '작동 원리', '내부 동작'],
  usage: ['사용 흐름', '쓰는 방법', '활용 방법'],
  tradeoff: ['걸리는 점과 한계', '남은 한계', '주의할 점'],
  opinion: ['정리하며', '덧붙이는 생각', '남는 생각'],
};
/** 역할이 없거나 표 밖인 intro 아닌 절용 일반 기본 소제목 */
const GENERIC_HEADINGS = ['더 살펴볼 점', '덧붙이는 이야기', '알아 둘 점'];
/**
 * 역할별 기본 소제목(사실 주장 없는 말). 다른 절이 이미 쓰는 것(taken)은 피한다. 역할 표·일반 목록이 모두 쓰였으면
 * 절 첫 문장 앞 두 어절(명사구)로 결정적 대안을 만들고, 그것도 안 되면 목록 첫 항목. intro 판정은 호출부(알 수 없는 역할도 일반 소제목을 받는다).
 */
export function defaultHeadingFor(role: string | undefined, taken: Iterable<string> = [], firstSentence?: string): string {
  const list = [...(role ? DEFAULT_HEADINGS[role] ?? [] : []), ...GENERIC_HEADINGS];
  const used = new Set([...taken].map((x) => x.trim()));
  const free = list.find((x) => !used.has(x));
  if (free) return free;
  const np = (firstSentence ?? '').replace(/\[(?:F|S)\d+\]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).join(' ').replace(/[.,!?。]+$/g, '');
  if (np.length >= 2 && !used.has(np) && headingViolations(np).length === 0 && !isSentenceLikeHeading(np, true)) return np;
  return list[0];
}
export function isDefaultHeading(heading: string): boolean {
  const h = heading.trim();
  return GENERIC_HEADINGS.includes(h) || Object.values(DEFAULT_HEADINGS).some((l) => l.includes(h));
}

// ── 문장 정리 ───────────────────────────────────────────────────────

/** 마커 제거로 생긴 구두점 앞 공백·중복 공백 정리. */
export function tidyText(s: string): string {
  return s
    .replace(/[ \t]+/g, ' ')
    // 구두점 앞 공백 제거. 단, 점이 경로·점 파일 꼴의 시작("./", "../", ".\", ".gitignore"처럼 점+영문 소문자)이면 공백을 지킨다(지우면 앞말에 붙는다)
    .replace(/\s+([,;:!?。，！？]|\.(?!\.?\/|\\|[a-z]))/g, '$1')
    .replace(/([.!?])\1{1,}(?=\s|$)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** 의견 표지 기본 목록(스타일 표지가 없어도 붙음을 고친다) */
const DEFAULT_OPINION_MARKERS = ['문서상으로는', '문서상으론', '자료상으로는'];

/**
 * 의견 표지 뒤에 공백 없이 다음 토큰이 붙은 것을 기계로 띄운다.
 * - "표지./include" → "표지 ./include": 점이 경로("./", ".\")의 시작이면 점은 두고 띄운다
 * - "표지. 다음"·"표지.다음" → "표지 다음": 표지 바로 뒤에 끼어든 마침표 제거
 * - 문장 첫머리 표지에 글자·경로가 바로 붙으면("문서상으로는이") 띄운다
 */
export function fixOpinionMarkerGlue(text: string, markers: string[] = []): string {
  let out = text;
  const list = [...new Set([...markers, ...DEFAULT_OPINION_MARKERS].map((m) => m.trim()).filter(Boolean))];
  for (const m of list) {
    const e = m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(${e})\\s+\\.\\s+(?=[/\\\\])`, 'g'), '$1 .'); // 표지 . /include
    out = out.replace(new RegExp(`(${e})\\.(?=[/\\\\])`, 'g'), '$1 .');
    out = out.replace(new RegExp(`(${e})\\s+\\.\\s+(?=\\S)`, 'g'), '$1 '); // 표지 . 다음(떠 있는 마침표)
    out = out.replace(new RegExp(`(${e})\\.\\s*(?=\\S)`, 'g'), '$1 ');
    out = out.replace(new RegExp(`(^|[.!?]\\s+)(${e})(?=[\\p{L}\\p{N}./~])`, 'gu'), '$1$2 ');
  }
  return out;
}

const TERMINAL_RE = /[.!?…。！？][)"'”’」』\]]*$/;

/** 문장 끝에 종결 부호가 없으면 마침표를 붙인다(글자·숫자·닫는 괄호/따옴표로 끝날 때만). */
export function ensureTerminalPunct(s: string): string {
  const t = s.trim();
  if (!t || TERMINAL_RE.test(t)) return t;
  if (/[\p{L}\p{N})\]"'”’」』%]$/u.test(t)) return `${t}.`;
  return t;
}

export function polishSentenceText(s: string): string {
  return ensureTerminalPunct(tidyText(s));
}

// ── 근접 중복 ───────────────────────────────────────────────────────

/** 숫자 토큰(천단위 쉼표 제거, 소수점 유지). */
export function numberTokens(s: string): string[] {
  return [...s.normalize('NFKC').matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/,(?=\d{3}(?!\d))/g, '')).sort();
}

const NEGATION_RE = /않|못(?=[하한할했되합해])|없|아니|아닌|불가|금지|비활성|\bnot\b|\bno\b|n't|\bnever\b|\bcannot\b|\bwithout\b/i;

/** 두 문장의 숫자 토큰 집합이나 부정 표지 유무가 다르면 true(= 같은 문형이어도 서로 다른 주장). */
export function claimsDiffer(a: string, b: string): boolean {
  const na = numberTokens(a);
  const nb = numberTokens(b);
  if (na.length !== nb.length || na.some((v, i) => v !== nb[i])) return true;
  if (possibilityOpposed(a, b)) return true;
  return hasNegation(a) !== hasNegation(b);
}

/** 조건절의 부정("~할 수 없는 경우")은 주장의 부정이 아니라 조건이라 제외하고 부정 표지를 찾는다. */
function hasNegation(s: string): boolean {
  return NEGATION_RE.test(s.replace(/(?:(?:수\s?없|하지\s?않|하지\s?못하|못하|않)[는을]?|불가능[한할]?)\s?(?:경우|때|상황|환경)/g, ''));
}

/** "가능한 경우"와 "불가능한 경우"처럼 가능↔불가능이 맞서면 다른 주장(양쪽 다 불가능이거나 둘 다 아닐 때만 같은 조건). */
function possibilityOpposed(a: string, b: string): boolean {
  const imp = (x: string) => /불가능/.test(x);
  const pos = (x: string) => /(?<!불)가능/.test(x);
  return (imp(a) && pos(b) && !imp(b)) || (imp(b) && pos(a) && !imp(a));
}

function normForSim(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function bigramCounts(s: string): Map<string, number> {
  const m = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

/** 문자 바이그램 Dice 계수(0~1). 공백·구두점 무시. */
export function sentenceSimilarity(a: string, b: string): number {
  const na = normForSim(a);
  const nb = normForSim(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ba = bigramCounts(na);
  const bb = bigramCounts(nb);
  let inter = 0;
  let total = 0;
  for (const v of ba.values()) total += v;
  for (const v of bb.values()) total += v;
  for (const [g, v] of ba) inter += Math.min(v, bb.get(g) ?? 0);
  return total === 0 ? 0 : (2 * inter) / total;
}

/** 재진술 비교용 작은 동의어 표(앞 낱말 → 대표 낱말). 한 글에서 같은 대상을 다르게 부르는 흔한 쌍만 둔다(컴퓨터↔기기처럼 별개 개념일 수 있는 쌍은 두지 않는다). */
export const SYNONYM_TABLE: [RegExp, string][] = [
  [/리포트|레포트/g, '보고서'],
  [/이용량/g, '사용량'],
  [/명령어/g, '명령'],
  [/메타\s?데이터/g, '메타데이터'],
  [/\blogs?\b/gi, '로그'], // docker logs ↔ "로그와 상태 점검"(절 적합성 검사의 소제목 낱말 겹침)
  // 대기열≡큐잉≡큐≡queue(요청 대기): "대기열에 들어갑니다" ↔ "큐잉되므로". 한글 낱말 안의 "큐"(큐브·큐레이션)는 건드리지 않는다
  [/\bqueu(?:e(?:d|s|ing)?|ing)\b/gi, '대기열'],
  // 긍정 활용형(큐잉되므로·큐잉합니다)은 통째로 낱말 하나로 — "대기열되므" 같은 조각을 만들지 않는다. 그 밖의 어미(큐잉되지 않습니다)는 뒤를 먹지 않고 보존한다("대기열 되지 않습니다")
  [/큐잉(?:되어서|되어|돼서|되므로|되면|되며|되고|되는|되도록|됩니다|된다|된|하여서|하여|해서|하므로|하면|하며|하고|하는|하도록|합니다|한다|한)/g, '대기열'],
  [/큐잉(?=[되돼하])/g, '대기열 '],
  [/큐잉/g, '대기열'],
  [/(?<![가-힣A-Za-z])큐(?=[이가을를은는에의와과로도만]|\s|$|[.,])/g, '대기열'],
];

/**
 * 조건-결과 쌍 표지(동의어 정규화 뒤): 같은 쌍을 두 문장이 모두 가지면 표현이 달라도 같은 주장 후보다.
 * 'limit-queue' = "요청이 한계·설정 수를 넘으면 대기열에 들어간다/큐잉된다". 주어(요청)와 넘음 표지와 대기열이 모두 있어야 한다.
 */
export function conditionResultPairs(text: string): Set<string> {
  const t = normalizeSynonyms(text);
  const out = new Set<string>();
  if (/요청/.test(t) && /(?:넘어서|넘으|넘는|넘어|초과|도달|한계|한도|상한)/.test(t) && /대기열/.test(t)) out.add('limit-queue');
  return out;
}
/** 두 문장이 같은 조건-결과 쌍을 공유하고 숫자·부정이 맞서지 않으면 true */
export function sharesConditionResult(a: string, b: string): boolean {
  const pa = conditionResultPairs(a);
  if (pa.size === 0) return false;
  const pb = conditionResultPairs(b);
  if (![...pa].some((x) => pb.has(x))) return false;
  return !claimsDiffer(a, b);
}
/** 동의어 표로 낱말을 대표형으로 바꾼다(재진술 후보 점수·내용어 손실 비교용, 본문은 바꾸지 않는다). */
export function normalizeSynonyms(text: string): string {
  let t = text;
  for (const [re, to] of SYNONYM_TABLE) t = t.replace(re, to);
  return t;
}

/** 재진술 후보 기준(절 안 문장 쌍): 글자 2-gram 포함도(짧은 쪽 대비)·Dice·최소 길이. 근거는 handoff(ai-social-intro-install-dedup). */
export const RESTATE_MIN_OVERLAP = 0.6;
export const RESTATE_MIN_DICE = 0.45;
export const RESTATE_MIN_CHARS = 14;

/**
 * 한국어 어형 변화(조사·어미·어순)에 둔감한 재진술 점수: 공백·구두점을 뺀 글자 2-gram 멀티셋으로
 * overlap = 겹침/짧은 쪽(한 문장이 다른 문장에 거의 들어 있으면 높다), dice = 2*겹침/전체. 둘 다 높아야 후보다.
 * 너무 짧은 문장(RESTATE_MIN_CHARS 미만)은 항상 후보가 아니다.
 */
export function restatementScore(a: string, b: string): { overlap: number; dice: number; shared: number; candidate: boolean } {
  const na = normForSim(normalizeSynonyms(a));
  const nb = normForSim(normalizeSynonyms(b));
  if (na.length < RESTATE_MIN_CHARS || nb.length < RESTATE_MIN_CHARS) return { overlap: 0, dice: 0, shared: 0, candidate: false };
  const ba = bigramCounts(na);
  const bb = bigramCounts(nb);
  let ta = 0;
  let tb = 0;
  let inter = 0;
  for (const v of ba.values()) ta += v;
  for (const v of bb.values()) tb += v;
  for (const [g, v] of ba) inter += Math.min(v, bb.get(g) ?? 0);
  const overlap = inter / Math.max(1, Math.min(ta, tb));
  const dice = (2 * inter) / Math.max(1, ta + tb);
  return { overlap, dice, shared: inter, candidate: overlap >= RESTATE_MIN_OVERLAP && dice >= RESTATE_MIN_DICE };
}

/** 코드·식별자 토큰(llama_set_warmup, llama.h, --defrag-thold, ggml-org/llama.cpp): 영문 낱말이 _ . - / 로 이어진 것. 버전 번호(v1.0.0)는 제외. */
function identifierTokens(s: string): Set<string> {
  const out = new Set<string>();
  for (const m of s.match(/--?[A-Za-z][A-Za-z0-9]*(?:[_.-][A-Za-z0-9]+)*|[A-Za-z][A-Za-z0-9]*(?:[_./-][A-Za-z0-9]+)+/g) ?? []) {
    const t = m.toLowerCase();
    if (/^v?\d+(?:\.\d+)+$/.test(t) || /^v\d/.test(t)) continue;
    out.add(t);
  }
  return out;
}

/**
 * 앵커 재진술 후보: 한 문장이 다른 문장의 세부(숫자·식별자)를 그대로 되풀이하면서 한쪽에만 버전 번호 같은 숫자가 더 붙어 claimsDiffer·2-gram 기준(0.6)에 걸리던 쌍.
 * ("llama.h에서 llama_set_warmup, 35개의 … 함수가 … 제거됨"과 "llama.h에서 llama_set_warmup과 35개의 지원 중단된 함수가 제거되어 …") 후보로만 올리고 삭제·병합은 LLM 판정·기존 검사가 정한다.
 * 조건: 숫자 토큰 집합이 한쪽이 다른 쪽의 부분집합이고 공통 숫자가 1개 이상, 공통 식별자 2개 이상, 2-gram 포함도 0.4 이상, 부정 표지 일치.
 */
export const ANCHOR_RESTATE_MIN_OVERLAP = 0.4;
export function anchoredRestatement(a: string, b: string): { candidate: boolean; overlap: number; shared: number } {
  const sc = restatementScore(a, b);
  const no = { candidate: false, overlap: sc.overlap, shared: sc.shared };
  if (sc.overlap < ANCHOR_RESTATE_MIN_OVERLAP) return no;
  const na = new Set(numberTokens(a));
  const nb = new Set(numberTokens(b));
  const common = [...na].filter((x) => nb.has(x));
  if (common.length === 0) return no;
  const sub = (x: Set<string>, y: Set<string>) => [...x].every((v) => y.has(v));
  if (!sub(na, nb) && !sub(nb, na)) return no;
  const ia = identifierTokens(a);
  const ib = identifierTokens(b);
  if ([...ia].filter((x) => ib.has(x)).length < 2) return no;
  // "더 이상 사용되지 않는(deprecated)"은 부정 주장이 아니라 상태 이름이라 부정 표지에서 뺀다
  const noDeprecated = (x: string) => x.replace(/(?:더\s*이상\s*)?사용되지\s*않는/g, '비권장');
  if (possibilityOpposed(a, b) || hasNegation(noDeprecated(a)) !== hasNegation(noDeprecated(b))) return no;
  return { candidate: true, overlap: sc.overlap, shared: sc.shared };
}

/** 드문 토큰: 코드 식별자·플래그(identifierTokens) + 수치+단위("35개", "8GB", "30%"). 절 간 반복 후보를 고를 때 두 문장이 공유하는 개수를 센다. */
export function rareTokens(s: string): Set<string> {
  const out = identifierTokens(s);
  // 용량 단위(GB 등)는 조사가 붙어도("12GB를 초과") 수치+단위로 본다. 다른 단위는 한글이 바로 붙으면("5분기") 제외
  for (const m of s.normalize('NFKC').matchAll(/(\d+(?:\.\d+)?)\s?(?:(개|가지|종|배|%|퍼센트|명|건|회|초|분|ms)(?![가-힣A-Za-z])|([KMGT]B)(?![A-Za-z]))|(\d+(?:\.\d+)?)(개|가지|종|배|명|건|회)/gi)) out.add(`${m[1] ?? m[4]}${(m[2] ?? m[3] ?? m[5]).toLowerCase()}`);
  return out;
}

/**
 * 절 간 앵커 재진술 후보: 다른 절의 두 문장이 드문 토큰(rareTokens)을 2개 이상 공유하고, 숫자 집합이 서로 포함 관계(한쪽이 다른 쪽의 부분집합, 둘 다 비어도 됨)이며 부정·가능 표지가 맞서지 않을 때.
 * "llama.h에서 llama_set_warmup과 35개의 더 이상 사용되지 않는 함수…"(버전 절)와 "35개의 deprecated 함수와 llama_set_warmup 등이 제거되어…수정이 필요"(한계 절)처럼 표현이 달라 2-gram 기준엔 안 걸리는 반복을 올린다.
 */
/** "추가·도입"과 "제거·삭제·폐지"처럼 반대 방향 서술이 맞서면 true(한쪽에만 추가류, 다른 쪽에만 제거류). */
function actionOpposed(a: string, b: string): boolean {
  const add = (x: string) => /추가|도입|신설|새로 지원|들어갔|생겼/.test(x);
  const rem = (x: string) => /제거|삭제|폐지|중단|사라/.test(x);
  return (add(a) && !rem(a) && rem(b) && !add(b)) || (add(b) && !rem(b) && rem(a) && !add(a));
}
/**
 * 설정 앵커 공유: 드문 토큰(rareTokens)으로는 1개뿐인 "같은 설정의 같은 값 변경" 쌍을 잡는다.
 * (a) 같은 플래그(--block-size)를 공유하고 숫자(16·64)를 2개 이상 공유하거나, (b) "이름 버전"(ROCm 7.2·ROCm 10.0)을 2개 이상 공유할 때만.
 * 수치만 같고 플래그·이름이 다른 쌍은 해당하지 않는다. keys는 소제목 대조용 이름(blocksize·rocm).
 */
export function settingAnchorShared(a: string, b: string): { shared: number; keys: string[] } {
  const flags = (s: string) => new Set([...identifierTokens(s)].filter((t) => t.startsWith('--')));
  const fa = flags(a);
  const sharedFlags = [...flags(b)].filter((t) => fa.has(t));
  const nb = new Set(numberTokens(b));
  const sharedNums = [...new Set(numberTokens(a))].filter((x) => nb.has(x));
  const keys = new Set<string>();
  let shared = 0;
  if (sharedFlags.length >= 1 && sharedNums.length >= 2) {
    shared = sharedFlags.length + sharedNums.length;
    for (const f of sharedFlags) keys.add(f.replace(/[^a-z0-9]/g, ''));
  }
  const vers = (s: string) => {
    const m = new Map<string, string>();
    for (const x of s.normalize('NFKC').matchAll(/(?<![A-Za-z0-9._-])([A-Za-z][A-Za-z0-9]{1,})\s?v?(\d+(?:\.\d+)+)(?![\d.])/g)) m.set(`${x[1].toLowerCase()} ${x[2]}`, x[1].toLowerCase());
    return m;
  };
  const va = vers(a);
  const sv = [...vers(b)].filter(([t]) => va.has(t));
  if (sv.length >= 2 && sv.length > shared) {
    shared = sv.length;
    for (const [, n] of sv) keys.add(n);
  }
  return { shared, keys: shared > 0 ? [...keys] : [] };
}

export function crossAnchoredRestatement(a: string, b: string, opts: { settings?: boolean } = {}): { candidate: boolean; shared: number } {
  const ra = rareTokens(a);
  const rb = rareTokens(b);
  let shared = [...ra].filter((x) => rb.has(x)).length;
  let viaSetting = false;
  if (shared < 2) {
    // 설정 앵커 확장은 절 간 후보 선정(opts.settings)에만 쓴다 — restatesAnyOf·planFactMoves 같은 다른 호출부 동작은 그대로
    if (!opts.settings) return { candidate: false, shared };
    const st = settingAnchorShared(a, b);
    if (st.shared < 2) return { candidate: false, shared };
    shared = st.shared;
    viaSetting = true;
  }
  const na = new Set(numberTokens(a));
  const nb = new Set(numberTokens(b));
  const sub = (x: Set<string>, y: Set<string>) => [...x].every((v) => y.has(v));
  if (!sub(na, nb) && !sub(nb, na)) return { candidate: false, shared };
  const noDeprecated = (x: string) => x.replace(/(?:더\s*이상\s*)?사용되지\s*않는/g, '비권장');
  // 설정 앵커 쌍은 한쪽이 값 변경에 결과 서술("~재사용되지 않습니다")을 덧붙인 복합문일 수 있어 부정 유무 차이는 보지 않는다(판정·병합 손실 검사가 걸러낸다)
  if (possibilityOpposed(a, b) || (!viaSetting && hasNegation(noDeprecated(a)) !== hasNegation(noDeprecated(b)))) return { candidate: false, shared };
  if (actionOpposed(a, b)) return { candidate: false, shared };
  return { candidate: true, shared };
}

/** 두 카드 quote가 같은 원문 문장에서 나온 것으로 볼 유사도(바이그램 Dice). */
export const QUOTE_EQUIVALENT_SIMILARITY = 0.85;

/** 두 quote가 같거나 거의 같은 원문 문장인가(정규화 후 동일 / 한쪽이 다른 쪽에 통째로 들어 있음 / 유사도 0.85 이상). */
export function quotesEquivalent(a: string, b: string): boolean {
  const na = normForSim(a);
  const nb = normForSim(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  if (short.length < 20) return false; // 짧은 quote는 정규화 후 같을 때만("문장 1"·"문장 10" 같은 오탐 방지)
  if (long.includes(short)) return true;
  const nums = (x: string) => numberTokens(x).join(',');
  if (nums(a) !== nums(b)) return false; // 숫자만 다른 문장은 다른 사실
  return sentenceSimilarity(a, b) >= QUOTE_EQUIVALENT_SIMILARITY;
}

/**
 * 사실 묶음: quote가 같거나 거의 같은 카드(같은 원문 문장에서 나온 중복 카드)를 한 묶음으로 본다.
 * 반환 함수는 카드 id → 묶음 대표 id(묶음이 아니면 자기 자신).
 */
export function buildFactBundles(quotes: Map<string, string>): (id: string) => string {
  const ids = [...quotes.keys()];
  const parent = new Map<string, string>(ids.map((id) => [id, id]));
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(x, r);
    return r;
  };
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      if (quotesEquivalent(quotes.get(ids[i])!, quotes.get(ids[j])!)) parent.set(find(ids[j]), find(ids[i]));
    }
  }
  return (id: string) => (parent.has(id) ? find(id) : id);
}

/** 최종 본문 근접 중복 임계값. 같은 사실을 어순·어미만 바꾼 문장이 0.7~0.85 구간에 몰린다(다른 사실의 같은 문형은 0.35 안팎). */
export const NEAR_DUPLICATE_THRESHOLD = 0.7;
/** 수정(revision) 문장을 삽입할 때 쓰는 더 엄격한 임계값 — 고친 문장이 이미 있는 문장을 되풀이하지 않게. */
export const REWRITE_DUPLICATE_THRESHOLD = 0.6;
const MIN_DUP_CHARS = 10;

/** 한 문장이 다른 문장을 거의 그대로 포함하는 경우(수정문 + 원문 이어붙임)도 중복으로 본다. */
export function isNearDuplicate(a: string, b: string, threshold = NEAR_DUPLICATE_THRESHOLD): boolean {
  const na = normForSim(a);
  const nb = normForSim(b);
  if (na.length < MIN_DUP_CHARS || nb.length < MIN_DUP_CHARS) return na === nb && na.length > 0;
  if (claimsDiffer(a, b)) return false; // 숫자·부정만 다른 문장은 다른 주장이다(같은 문형이라도 중복 아님)
  if (sentenceSimilarity(a, b) >= threshold) return true;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  return short.length >= 20 && long.includes(short);
}

/** 문장이 소제목을 그대로(정규화 후 동일·거의 동일) 되풀이한 것인가. 소제목보다 훨씬 긴 문장은 아니다. */
export function isHeadingEcho(sentence: string, heading: string): boolean {
  const ns = normForSim(sentence);
  const nh = normForSim(heading);
  if (!ns || !nh) return false;
  if (ns === nh) return true;
  if (ns.length > nh.length * 1.35 + 2 || nh.length > ns.length * 1.35 + 2) return false;
  return nh.length >= 4 && sentenceSimilarity(sentence, heading) >= 0.85;
}

/** 소제목 뒤에 붙는 서술어뿐인 꼬리("이 있습니다", "를 살펴봅니다", "입니다", "에 대해 알아봅니다" …). 내용(새 정보)이 없다. */
const BARE_PREDICATE_TAIL =
  /^(?:(?:이|가|은|는|을|를|도|에\s*대해서?|에\s*대하여|에\s*관해서?|에\s*관하여|에\s*대한\s*(?:이야기|내용|설명))\s*)?(?:있(?:습니다|었습니다|다|어요)|(?:이|입)니다|이다|이에요|예요|(?:살펴|알아|짚어|정리|설명|소개|다뤄|다루어|이야기해)\s*(?:보겠습니다|봅니다|봅시다|본다|보자|보죠|드립니다|드리겠습니다|합니다|한다|하겠습니다)|다룹니다|다룬다|다루겠습니다)$/;

/**
 * 소제목에 서술어만 붙인 문장인가("구조상 확인해야 할 한계와 주의점이 있습니다."): 소제목으로 시작하고 남은 꼬리가
 * "이 있습니다/를 살펴봅니다/입니다/에 대해 알아봅니다"뿐이라 새 내용이 없다. 꼬리에 다른 말이 있으면(실제 정보) 에코가 아니다.
 */
export function isPredicateOnlyHeadingEcho(sentence: string, heading: string): boolean {
  const clean = (x: string) => x.normalize('NFC').trim().replace(/[\s.。!?？…:：]+$/g, '').replace(/^[#\-*\s]+/, '').replace(/\s+/g, ' ');
  const s = clean(sentence);
  const h = clean(heading);
  if (h.length < 4 || s.length <= h.length || !s.startsWith(h)) return false;
  return BARE_PREDICATE_TAIL.test(s.slice(h.length).trim());
}

/** 소제목에 "~는 …에서 드러납니다/나옵니다" 식으로 붙어도 새 정보가 되지 않는 일반 낱말(어간 접두 비교). */
const ECHO_FILLER = ['명확', '분명', '뚜렷', '제약', '사항', '드러', '나타', '나오', '존재', '있습', '있다', '주요', '여러', '다음', '가지', '부분', '내용', '측면', '요소', '특징', '문제', '결국', '크게', '실제', '대표', '핵심', '아래', '이하', '들이', '것들'];
export const isEchoFiller = (w: string) => ECHO_FILLER.some((f) => w.startsWith(f));
/** 소제목에서 뽑은 핵심 낱말: 조사·어미를 뗀 2글자 이상 한글 줄기(영문은 3자 이상). */
function echoStems(text: string): string[] {
  const out = new Set<string>();
  for (const w of text.replace(/\[(?:F|S)\d+\]/g, '').match(/[A-Za-z][A-Za-z0-9._-]*|[가-힣]+/g) ?? []) {
    if (/^[A-Za-z]/.test(w)) { if (w.length >= 3) out.add(w.toLowerCase()); continue; }
    let stem = w;
    for (let i = 0; i < 2; i++) { const m = stem.replace(/(?:으로써|으로서|으로|에서는|에서|에게|에는|들은|들이|들을|들|하고|이고|입니다|합니다|됩니다|와|과|은|는|이|가|을|를|의|도|에|로|만)$/, ''); if (m.length < 2) break; stem = m; }
    if (stem.length >= 2) out.add(stem);
  }
  return [...out];
}

/**
 * 소제목 핵심 낱말을 포함하고 소제목 밖의 새 내용어가 (일반 낱말 빼고) 없는 문장인가
 * ("단점과 한계는 명확한 제약 사항들에서 드러납니다." → 에코. "단점과 한계는 릴레이 의존에서 나옵니다." → 새 낱말 릴레이·의존이 있어 에코 아님).
 * 숫자·영문 낱말이 있으면 새 정보라 에코가 아니다. 호출부가 "섹션 첫 문장·근거 표식 없음"을 따로 정한다.
 */
export function isLooseHeadingEcho(sentence: string, heading: string): boolean {
  if (/\d/.test(sentence)) return false;
  const hs = echoStems(heading).filter((w) => !isEchoFiller(w));
  if (hs.length === 0 || heading.replace(/\s+/g, '').length < 4) return false;
  const ss = echoStems(sentence);
  const have = hs.filter((h) => ss.some((w) => w === h || w.startsWith(h) || h.startsWith(w)));
  if (have.length < Math.max(1, Math.ceil(hs.length * 0.6))) return false;
  const extra = ss.filter((w) => !isEchoFiller(w) && !hs.some((h) => w === h || w.startsWith(h) || h.startsWith(w)) && !/^(?:드러납|나옵|나타납|존재합|있습|보입)/.test(w) && !/(?:습니다|입니다|니다)$/.test(w));
  return extra.length === 0;
}

/**
 * 섹션 문단들에서 소제목을 되풀이한 문장(마침표가 붙은 소제목 줄 등)을 지운다(제자리). 명령 줄은 건드리지 않는다. 지운 문장 목록을 돌려준다.
 * 모델이 소제목 줄을 본문에 에코하면 종결 부호 보정이 "소제목." 문장을 만들어 리뷰어 판정·원문 대조를 낭비하므로 기계로 걷는다.
 */
export function stripHeadingEchoes(paragraphs: DraftSentence[][], heading: string | undefined): string[] {
  const removed: string[] = [];
  if (!heading) return removed;
  for (const para of paragraphs) {
    for (let i = para.length - 1; i >= 0; i--) {
      if (!para[i].code && (isHeadingEcho(para[i].text, heading) || isPredicateOnlyHeadingEcho(para[i].text, heading))) removed.unshift(...para.splice(i, 1).map((x) => x.text));
    }
  }
  // 넓은 판정: 섹션 첫 문장(근거 표식 없음)이 소제목 낱말 + 일반 낱말뿐이면 지운다(절에 문장이 하나 더 남을 때만)
  const first = paragraphs[0]?.[0];
  if (first && !first.code && first.cardIds.length === 0 && !(first.srcIds?.length) && paragraphs.flat().filter((x) => !x.code).length >= 2 && isLooseHeadingEcho(first.text, heading)) {
    removed.unshift(...paragraphs[0].splice(0, 1).map((x) => x.text));
  }
  for (let p = paragraphs.length - 1; p >= 0; p--) if (paragraphs[p].length === 0) paragraphs.splice(p, 1);
  return removed;
}

export interface PolishReport {
  /** 소제목을 그대로 되풀이해 지운 본문 문장 */
  removedHeadingEchoes?: string[];
  /** 근접 중복으로 제거된 문장 */
  removedDuplicates: { removed: string; keptSimilarTo: string }[];
  /** 같은 섹션·같은 카드의 의미 중복을 하나로 합친 기록(합쳐져 사라진 문장) */
  mergedDuplicates: { removed: string; keptSimilarTo: string; scope?: 'article' }[];
  /** 공백·구두점·마침표가 보정된 문장 수 */
  tidied: number;
  /** 명령을 예고했지만 다음 줄에 `$ 명령`이 없어 지운 문장 */
  removedAnnouncements?: string[];
  /** 짧게 끊긴 문단을 합쳐 줄어든 문단 수(문장 변경 없음) */
  mergedParagraphs?: number;
  /** 주어 없는 이어짐 문장을 앞 문단에 붙인 문장 수 */
  attachedContinuations?: number;
  /** 도입이 길어 소제목 절로 나눈 기록 */
  introSplit?: IntroSplitReport;
  /** LLM 없는 싼 결정적 정리 기록(ai-social-cheap-polish): 인접 같은 내용 문장·앞 절 재언급·영문 복수 약어·마지막 절 1문장 문단 결합 */
  cheap?: CheapPolishReport;
}

export interface PolishOptions {
  /** 카드 id → 사실 묶음 대표 id. 있으면 같은 원문 문장에서 나온 카드끼리도 중복 판정에서 같은 근거로 본다 */
  bundleOf?: (id: string) => string;
  /** true면 같은 섹션의 짧은 문단(각 2문장 이하) 3개 이상 연속을 합친다(검증을 다 마친 최종 단계에서만) */
  mergeShortParagraphs?: boolean;
  /** true면 주어 없는 이어짐 문장이 문단 첫머리면 앞 문단에 붙인다(검수 전 원문 문단 구조는 건드리지 않도록 최종 단계에서만) */
  attachContinuations?: boolean;
  /** true면 소제목 없는 도입이 문단 상한을 넘거나 설치·명령 문단이 섞였을 때 그 문단부터 소제목 절로 나눈다(최종 단계에서만) */
  splitIntroOverflow?: boolean;
  /** attachContinuations 때 분할 출처 외에 붙여도 되는 문장(검수 중 삭제·병합으로 새로 문단 첫머리가 된 문장 등) */
  attachEligible?: (s: DraftSentence) => boolean;
}

/**
 * 최종 다듬기(원본 불변): 문장 텍스트 공백·구두점 정리 + 종결 부호 보정 → 근접 중복 문장 제거(앞선 것을 남기고
 * 제거된 문장의 근거 카드는 남긴 문장에 합친다) → 빈 문단·섹션 정리.
 */
export function polishDraft(input: Draft, opts: PolishOptions = {}): { draft: Draft; report: PolishReport } {
  const draft: Draft = JSON.parse(JSON.stringify(input));
  const report: PolishReport = { removedDuplicates: [], mergedDuplicates: [], tidied: 0 };
  const kept: DraftSentence[] = [];

  for (const sec of draft.sections) {
    if (sec.heading) sec.heading = tidyText(sec.heading);
    for (const para of sec.paragraphs) {
      for (let i = 0; i < para.length; i++) {
        const s = para[i];
        if (s.code) continue; // 명령 줄은 글자 그대로 둔다
        const t = polishSentenceText(s.text);
        if (t !== s.text) report.tidied++;
        s.text = t;
      }
      for (let i = para.length - 1; i >= 0; i--) {
        if (!para[i].text) para.splice(i, 1);
      }
    }
    const echoes = stripHeadingEchoes(sec.paragraphs, sec.heading);
    if (echoes.length > 0) report.removedHeadingEchoes = [...(report.removedHeadingEchoes ?? []), ...echoes];
    sec.paragraphs = sec.paragraphs.map((para) => {
      const out: DraftSentence[] = [];
      for (const s of para) {
        if (s.code) {
          const same = kept.find((k) => k.code && k.text === s.text);
          if (same) {
            report.removedDuplicates.push({ removed: s.text, keptSimilarTo: same.text });
            continue;
          }
          kept.push(s);
          out.push(s);
          continue;
        }
        const dup = kept.find((k) => !k.code && isNearDuplicate(k.text, s.text));
        if (dup) {
          for (const id of s.cardIds) if (!dup.cardIds.includes(id)) dup.cardIds.push(id);
          for (const id of s.srcIds ?? []) if (!(dup.srcIds ?? []).includes(id)) dup.srcIds = [...(dup.srcIds ?? []), id];
          report.removedDuplicates.push({ removed: s.text, keptSimilarTo: dup.text });
          continue;
        }
        kept.push(s);
        out.push(s);
      }
      return out;
    });
  }
  for (const sec of draft.sections) report.mergedDuplicates.push(...mergeSemanticDuplicates(sec, { bundleOf: opts.bundleOf }));
  // 글 전체: 같은 사실 묶음을 근거로 한 같은 내용 문장이 다른 섹션·문단에 또 나오면 뒤 것을 지운다
  const sectionOf = new Map<DraftSentence, number>();
  draft.sections.forEach((sec, i) => sec.paragraphs.forEach((para) => para.forEach((x) => sectionOf.set(x, i))));
  report.mergedDuplicates.push(...mergeSemanticDuplicates({ paragraphs: draft.sections.flatMap((sec) => sec.paragraphs) }, { bundleOf: opts.bundleOf, sectionOf }));
  const announcements = removeDanglingAnnouncements(draft);
  if (announcements.length > 0) report.removedAnnouncements = announcements;
  draft.sections = draft.sections
    .map((sec) => ({ ...sec, paragraphs: sec.paragraphs.filter((p) => p.length > 0) }))
    .filter((sec) => sec.paragraphs.length > 0);
  // 분할·삭제·이동으로 주어 없는 이어짐 문장이 문단 첫머리가 됐으면 앞 문단에 붙인다(섹션 안에서만)
  if (opts.attachContinuations) {
    let attached = 0;
    for (const sec of draft.sections) {
      const r = attachContinuationParagraphs(sec.paragraphs, { eligible: opts.attachEligible });
      attached += r.moved;
      sec.paragraphs = r.paragraphs;
    }
    if (attached > 0) report.attachedContinuations = attached;
  }
  if (opts.mergeShortParagraphs) {
    let merged = 0;
    for (const sec of draft.sections) {
      const r = mergeShortParagraphs(sec.paragraphs);
      merged += sec.paragraphs.length - r.length;
      sec.paragraphs = r;
    }
    if (merged > 0) report.mergedParagraphs = merged;
  }
  if (opts.splitIntroOverflow) {
    const split = splitIntroOverflow(draft);
    if (split) report.introSplit = split;
  }
  return { draft, report };
}

// ── 도입 넘침 분리 ──────────────────────────────────────────────────

/** 도입(소제목 없는 첫 부분)에 둘 수 있는 최대 문단 수. 넘는 문단부터 소제목 절로 나눈다. */
export const INTRO_MAX_PARAGRAPHS = 2;
/** 개인 동기 문장("제가 이 자료에 주목한 이유는 …") — 본론 문단 첫머리에 있으면 도입 쪽으로 옮긴다. */
const MOTIVE_SENTENCE_RE = /^(?:제가|저는|저에게는?|개인적으로)\s[^.!?]*(?:주목|눈여겨|관심|이유는|계기)/;
/** 한 번에 도입 끝으로 옮기는 동기 문장 최대 수 */
const MAX_MOVED_MOTIVES = 2;
/** 앞 문장을 가리키는 지시어·접속어로 시작하는 문장(홀로 두면 깨진다) */
const DANGLING_LEAD_RE = /^(?:이|그|해당|이러한|그러한|이와|그와|이를|이에|이는|그는|그래서|따라서|그러나|하지만|또한|또|그리고|이때|이후|그 때문에|이 때문에)(?:\s|$|,)/;
/** 설치·명령·데몬 절차 신호(도입에 두지 않을 본론 내용) */
const INSTALL_SIGNAL_RE = new RegExp(
  [
    // 명령 토큰 + 인자(옵션·하위 명령·URL·스크립트): "docker 이미지"·"npm 생태계"처럼 도구 이름만 언급한 것은 신호가 아니다
    String.raw`\b(?:curl|wget)\s+(?:-\S+|https?:\S+|스크립트)`,
    String.raw`\b(?:npm|pnpm|yarn|pip3?|brew|apt(?:-get)?|docker|cargo|go)\s+(?:-\S+|install|i|add|run|pull|build|get|exec|compose)\b`,
    String.raw`\b(?:git\s+clone|sudo\s+\S+|chmod\s+\S+)`,
    String.raw`\.(?:ps1|sh)\b`,
    String.raw`\blms\s+[a-z]+`,
    // 설치 절차 서술(동사·과정형): "설치를 진행·설치가 완료", 또는 "설치 절차/방법은 … 실행·입력·수행".
    // "설치가 간단"·"설치한 뒤"·"설치 안내 문구가 깔끔"·"설치 안내를 보면"·"설치를 안내"처럼 언급·평가뿐인 것은 제외
    String.raw`설치(?:를|가)?\s*(?:진행|완료)`,
    String.raw`설치\s*(?:절차|방법|과정)(?:은|는|이|가)?[^.!?]*(?:실행|입력|수행|따라|거쳐|내려받)`,
  ].join('|'),
);

export interface IntroSplitReport {
  /** 도입에서 소제목 절로 나눈 문단 수 */
  movedParagraphs: number;
  heading: string;
  /** 본론 첫머리에서 도입으로 옮긴 개인 동기 문장 */
  movedMotive?: string;
}

/**
 * 소제목 없는 첫 절(도입)이 상한(INTRO_MAX_PARAGRAPHS)을 넘거나, 둘째 문단부터 설치·명령 내용(코드 줄·설치 신호)이 나오면
 * 그 문단부터 뒤를 새 절(기본 소제목)로 나눈다. 나뉘는 문단 첫머리의 개인 동기 문장은 도입 끝 문단으로 옮긴다.
 * 문장 내용은 바꾸지 않는다(결정적). 짧은 정상 도입(1~2문단, 설치 신호 없음)은 건드리지 않는다.
 */
export function splitIntroOverflow(draft: Draft): IntroSplitReport | undefined {
  const intro = draft.sections[0];
  if (!intro || intro.heading || intro.paragraphs.length < 2) return undefined;
  if (intro.role !== 'intro') return undefined; // 개요가 도입으로 기록한 절만(역할 없는 초안·고정 문서는 건드리지 않는다)
  const instally = (para: DraftSentence[]) => para.some((x) => x.code || INSTALL_SIGNAL_RE.test(x.text));
  const cut = intro.paragraphs.findIndex((para, i) => i >= INTRO_MAX_PARAGRAPHS || (i >= 1 && instally(para)));
  if (cut < 1) return undefined;
  const rest = intro.paragraphs.splice(cut);
  // 분리 구간 어느 문단이든(마지막 문단 포함) 문단 첫머리의 개인 동기 문장은 도입 끝 문단으로 옮긴다(문장 단위). 도입 끝이 코드 줄이면 옮기지 않는다
  const moved: string[] = [];
  const tail = intro.paragraphs[intro.paragraphs.length - 1];
  if (!tail.some(isBlockSentence)) {
    for (const para of rest) {
      while (moved.length < MAX_MOVED_MOTIVES && para.length > 0 && !isBlockSentence(para[0]) && MOTIVE_SENTENCE_RE.test(para[0].text)) {
        const m = para.shift()!;
        tail.push(m);
        moved.push(m.text);
      }
      // 문단 중간·끝의 동기 문장: 옮긴 뒤 이어지는 문장이 없거나(문단 끝), 이어지는 문장이 지시어·이어짐으로 시작하지 않아 홀로 서도 깨지지 않을 때만
      for (let i = 1; i < para.length && moved.length < MAX_MOVED_MOTIVES; i++) {
        const next = para[i + 1];
        if (isBlockSentence(para[i]) || !MOTIVE_SENTENCE_RE.test(para[i].text)) continue;
        if (next && (isBlockSentence(next) || startsAsContinuation(next.text) || DANGLING_LEAD_RE.test(next.text.trim()))) continue;
        const [m] = para.splice(i, 1);
        tail.push(m);
        moved.push(m.text);
        i--;
      }
    }
  }
  for (let i = rest.length - 1; i >= 0; i--) if (rest[i].length === 0) rest.splice(i, 1);
  const movedMotive = moved.length > 0 ? moved.join(' ') : undefined;
  if (rest.length === 0) return movedMotive ? { movedParagraphs: 0, heading: '', movedMotive } : undefined;
  const installRole = rest.some(instally);
  const role = installRole ? 'usage' : undefined;
  const taken = draft.sections.map((x) => x.heading ?? '').filter(Boolean);
  const heading = defaultHeadingFor(role, taken, rest.flat().find((x) => !x.code)?.text);
  // 근거 카드 배정은 도입 것을 그대로 물려받는다(문장 근거는 문장마다 따로 있고, 절 단위 관문이 빈 배정을 거부하지 않게).
  // 역할은 역할이 기록된 초안(도입 role 있음)에만 단다 — 역할 없는 초안에 붙이면 필수 역할 관문이 "사라졌다"로 오판한다
  draft.sections.splice(1, 0, { heading, ...(intro.role && role ? { role } : {}), factIds: [...intro.factIds], paragraphs: rest });
  return { movedParagraphs: rest.length, heading, ...(movedMotive ? { movedMotive } : {}) };
}

// ── 주어 없는 이어짐 문장 문단 붙이기 ───────────────────────────────

const CONTINUATION_PRED_RE = /(?:하며|하고|하여|해서|해도|하면서|하면서도|되며|되고|되어|되면서|으며|으면서|이며|이고|가며|오며|나며|라며|며|면서|면서도|므로|는데|은데|지만|으나|고)$/;
/** '고'로 끝나는 흔한 명사(연결어미 ~고로 오판하지 않는다) */
const NOUN_GO_RE = /^(?:보고|광고|최고|재고|통고|신고|예고|경고|공고|선고|원고|상고|부고|사고|홍보고|고)$/;
/** 앞 문장을 가리키는 지시·연속 수식어(문단 첫 낱말이 이것이면 목적어로 시작해도 앞 문장을 잇는 것으로 본다) */
const ANAPHORIC_FIRST_RE = /^(?:이전|앞서|해당|위|동일|같은|이|그|각|이러한|그러한|이와|그와)$|마다$/;
const SUBJECT_TOKEN_RE = /(?:은|는|이|가|도|께서|에는|에서는|으로는|로는|와는|과는)$/;
/** 문단을 새로 여는 순서·범위 부사(주어 없이도 새 문단 시작으로 자연스럽다) */
const STEP_ADVERB_RE = /^(?:이제|먼저|우선|보통|이후|그다음|다음|그럼|곧|바로|그리고|또)$/;

/** 이미지 줄("(이미지: …)")·코드 줄: 문단 경계를 넘어 붙이지 않는 문장 */
export function isBlockSentence(x: DraftSentence): boolean {
  return !!x.code || /^[(（]?\s*(?:이미지|사진|그림)\s*[:：]/.test(x.text.trim());
}

/**
 * 문단 첫 문장이 주어·주제 없이 앞 문장의 대상을 잇는 이어짐 후보인가(넓은 판정: 분할 경계 회피용).
 * 첫 서술어가 연결어미(~하며·~하고·~하여·~해서·~해도·~가며·~면서·~므로·~는데·~지만·~고 …)이고, 그 서술어까지의 낱말에 주어·주제 표지(은·는·이·가·도·에는…)가 없을 때 true.
 * 코드 줄·URL·목록 표지로 시작하는 문장과 "~에 따르면,"·"~위해서는" 같은 문두 부사구로 시작하는 정상 문단 시작은 아니다.
 */
export function startsAsContinuation(text: string): boolean {
  const t = text.replace(/\[(?:F|S)\d+\]/g, '').replace(/\s+/g, ' ').trim();
  if (!t || /^[$>!`'"“‘(\[#*•·-]|^https?:/.test(t) || /^\d+[.)]\s/.test(t)) return false;
  for (const raw of t.split(' ')) {
    const tok = raw.replace(/[,，、]+$/, '');
    if (!tok) continue;
    if (NOUN_GO_RE.test(tok)) continue; // "보고·광고·최고·재고"처럼 '고'로 끝나는 명사는 연결어미가 아니다
    if (CONTINUATION_PRED_RE.test(tok)) return true;
    if (/(?:없이|같이|달리)$/.test(tok)) continue; // "~없이"의 이는 주격이 아니라 부사형 어미
    if (SUBJECT_TOKEN_RE.test(tok)) return false;
    if (/[.!?。]$/.test(raw)) return false; // 연결어미 서술어 없이 문장이 끝나면 자기 완결
  }
  return false;
}

/**
 * 좁은 판정(이미 끊긴 문단을 붙일 때): 넓은 판정에 더해, 첫 낱말이 영문·숫자로 시작하는 고유명사(Docker를·Ollama를),
 * 장소·수단 부사어(~에서·~에·~으로·~부터), 순서 부사(이제·먼저…)면 새 문단을 여는 단계 문장으로 보고 이어짐으로 치지 않는다.
 */
export function isStrongContinuation(text: string): boolean {
  const t = text.replace(/\[(?:F|S)\d+\]/g, '').replace(/\s+/g, ' ').trim();
  if (!startsAsContinuation(t)) return false;
  const toks = t.split(' ').map((x) => x.replace(/[,，、]+$/, '')).filter(Boolean);
  const first = toks[0];
  if (/^[A-Za-z0-9]/.test(first)) return false;
  if (/(?:에서|에게|에|으로|로|부터|까지)$/.test(first) || STEP_ADVERB_RE.test(first)) return false;
  // 목적어(을·를)로 시작하는 단계 문장: 첫 낱말이 바로 목적어("쿠버네티스를 설치하고 …")이거나, 목적어 구가 여러 낱말이고 서술어가 2개 이상 나열되며
  // 앞 문장을 가리키는 수식어(이전·해당·~마다…)로 시작하지 않으면 새 문단을 여는 단계 문장이다.
  // 실측 두 쌍은 "요청마다"(~마다)·"이전 응답 ID를"(이전)이 앞 문장을 가리키는 낱말이라 계속 이어짐이다.
  const objAt = toks.findIndex((x) => /[을를]$/.test(x));
  const predAt = toks.findIndex((x) => CONTINUATION_PRED_RE.test(x) && !NOUN_GO_RE.test(x));
  if (objAt >= 0 && (predAt < 0 || objAt < predAt)) {
    if (objAt === 0) return false;
    const preds = toks.filter((x) => CONTINUATION_PRED_RE.test(x) && !NOUN_GO_RE.test(x)).length + (/[.!?。]?$/.test(t) && /(?:니다|요|다)[.!?。]?$/.test(t) ? 1 : 0);
    if (preds >= 2 && !ANAPHORIC_FIRST_RE.test(first)) return false;
  }
  return true;
}

/**
 * 한 섹션의 문단 배열에서, 문단 첫 문장이 이어짐 문장(isStrongContinuation)이면 그 문장(과 바로 뒤 이어짐 문장들)을 앞 문단 끝으로 옮긴다.
 * 코드·이미지 줄 문단은 경계로 보고 넘지 않는다. 합친 문단이 max(기본 4)문장을 넘으면 붙이지 않는다.
 * onlySplitOrigin(기본 true)이면 splitLongParagraphs가 낸 분할 경계(문장 splitStart 표식)에서만 붙인다 — LLM이 직접 나눠 쓴 문단은 건드리지 않는다.
 * 새 배열을 돌려주고 문장은 그대로다. 옮긴 문장 수를 같이 돌려준다.
 */
export function attachContinuationParagraphs(
  paragraphs: DraftSentence[][],
  opts: { onlySplitOrigin?: boolean; max?: number; eligible?: (s: DraftSentence) => boolean } = {},
): { paragraphs: DraftSentence[][]; moved: number } {
  const onlySplit = opts.onlySplitOrigin ?? true;
  // 분할 출처(splitStart) 외에 호출부가 허용하는 문장(예: 삭제·병합 뒤 새로 문단 첫머리가 된 문장)
  const allowed = (x: DraftSentence) => !onlySplit || !!x.splitStart || !!opts.eligible?.(x);
  const max = opts.max ?? 4;
  const out: DraftSentence[][] = [];
  let moved = 0;
  for (const para of paragraphs) {
    const prev = out.at(-1);
    if (!prev || prev.length === 0 || prev.some(isBlockSentence) || para.some(isBlockSentence)) {
      out.push(para.slice());
      continue;
    }
    let k = 0;
    while (k < para.length && allowed(para[k]) && isStrongContinuation(para[k].text)) k++;
    // 분할 출처 경계에서 붙이면 1문장 꼬리가 남는 경우(분할 폴백)는 붙이지 않는다
    const tail = k > 0 && k < para.length && para.length - k === 1 && !!para[0].splitStart;
    if (k === 0 || tail || prev.length + k > max) {
      out.push(para.slice());
      continue;
    }
    prev.push(...para.slice(0, k));
    moved += k;
    if (k < para.length) out.push(para.slice(k));
  }
  return { paragraphs: out, moved };
}

/** 분할 출처 표식(splitStart)을 지운다(발행 본문에 남기지 않는 내부 표식). */
export function clearSplitMarks(draft: Draft): void {
  for (const sec of draft.sections) for (const para of sec.paragraphs) for (const x of para) delete x.splitStart;
}

// ── 짧게 끊긴 문단 합치기 ───────────────────────────────────────────

/** 이 문장 수 이하인 문단을 "짧은 문단"으로 본다. */
export const SHORT_PARAGRAPH_MAX = 2;
/** 짧은 문단이 이만큼 이상 연속될 때만 합친다. */
export const SHORT_RUN_MIN = 3;
const MERGED_PARAGRAPH_MAX = 4;

/**
 * 같은 섹션에서 짧은 문단(각 2문장 이하, 명령 줄 문단 제외)이 3개 이상 이어지면 문장은 그대로 두고 문단만 묶어 2~4문장 문단으로 만든다.
 * 문단 경계는 지키며(원래 문단을 쪼개지 않음) 4문장 상한을 넘기지 않는다. 새 배열을 돌려준다.
 */
export function mergeShortParagraphs(paragraphs: DraftSentence[][]): DraftSentence[][] {
  const isShort = (p: DraftSentence[]) => p.length <= SHORT_PARAGRAPH_MAX && !p.some((x) => x.code);
  const out: DraftSentence[][] = [];
  let i = 0;
  while (i < paragraphs.length) {
    if (!isShort(paragraphs[i])) {
      out.push(paragraphs[i++]);
      continue;
    }
    let j = i;
    while (j < paragraphs.length && isShort(paragraphs[j])) j++;
    const run = paragraphs.slice(i, j);
    i = j;
    if (run.length < SHORT_RUN_MIN) {
      out.push(...run);
      continue;
    }
    const groups: DraftSentence[][] = [];
    let cur: DraftSentence[] = [];
    for (const para of run) {
      if (cur.length > 0 && cur.length + para.length > MERGED_PARAGRAPH_MAX) {
        groups.push(cur);
        cur = [];
      }
      cur = cur.concat(para);
      if (cur.length >= 3) {
        groups.push(cur);
        cur = [];
      }
    }
    if (cur.length > 0) {
      const last = groups.at(-1);
      if (last && last.length + cur.length <= MERGED_PARAGRAPH_MAX) groups[groups.length - 1] = last.concat(cur);
      else groups.push(cur);
    }
    out.push(...groups);
  }
  return out;
}

// ── 명령 예고 문장(다음 줄에 명령이 없으면 삭제) ────────────────────

const SHELL_NAMES = 'Windows|윈도우|PowerShell|파워셸|터미널|셸|쉘|명령\\s?프롬프트|CMD|bash|zsh';
const COMMAND_ANNOUNCE_RES = [
  /(?:다음|아래|이하)\s?(?:과\s?같은\s?)?(?:설치\s?|실행\s?)?(?:명령(?:어)?|커맨드|스크립트)/,
  /(?:명령(?:어)?|커맨드|스크립트)[은는을를]?\s?(?:다음|아래|이렇|이래|이와)/,
  // 주어 없는 예고만: 명령 앞 낱말이 주어(…은/는/이/가)면 사실 서술("서버는 해당 명령을 실행합니다")이라 제외
  /(?<![은는이가]\s)(?<![은는이가])(?:특정|해당|적절한|필요한)\s?(?:명령(?:어)?|커맨드)[을를]?\s?(?:사용|실행|입력|이용)(?:합니다|하세요|해요|하면 됩니다|해야 합니다|하는 것이 좋습니다|할 수 있습니다)[.!]?$/,
  new RegExp(`(?:${SHELL_NAMES})[^.!?]{0,24}(?:에서는?|에서도)\\s?[^.!?]{0,24}?(?:사용합니다|사용하세요|사용해요|사용하면 됩니다|사용해야 합니다|이용합니다|실행합니다|실행하세요|입력합니다|입력하세요)\\.?$`, 'i'),
];

/** 명령을 예고하는 문장인가("Windows 환경에서는 PowerShell을 사용합니다", "설치 명령은 다음과 같습니다", "아래 명령으로 설치합니다"). */
export function isCommandAnnouncement(text: string): boolean {
  return COMMAND_ANNOUNCE_RES.some((re) => re.test(text.trim()));
}

/**
 * 명령을 예고했는데 같은 섹션의 바로 다음 문장이 `$ 명령` 줄이 아니면 그 예고 문장을 지운다(제자리 수정). 지운 문장 목록.
 */
export function removeDanglingAnnouncements(draft: Draft): string[] {
  const removed: string[] = [];
  for (const sec of draft.sections) {
    const flat = sec.paragraphs.flat();
    const dead = new Set<DraftSentence>();
    flat.forEach((s, i) => {
      if (s.code || !isCommandAnnouncement(s.text)) return;
      if (flat[i + 1]?.code) return;
      dead.add(s);
      removed.push(s.text);
    });
    if (dead.size > 0) sec.paragraphs = sec.paragraphs.map((para) => para.filter((x) => !dead.has(x))).filter((para) => para.length > 0);
  }
  return removed;
}

// ── 새로 붙은 조건·인과 연결어 ──────────────────────────────────────

interface ConnectiveDef {
  name: string;
  re: RegExp;
  /** 문장에서 걷어낼 수 있는 접속 부사(true)인가, 문장 구조에 얽힌 표현(false → 걷어내지 못하고 문장 삭제) */
  strippable: boolean;
}

const CONNECTIVES: ConnectiveDef[] = [
  { name: '이 경우', re: /이(?:런)?\s?경우/, strippable: true },
  { name: '이때', re: /이때/, strippable: true },
  { name: '그 결과', re: /그\s?결과/, strippable: true },
  { name: '따라서', re: /따라서/, strippable: true },
  { name: '그래서', re: /그래서/, strippable: true },
  { name: '덕분에', re: /덕분에/, strippable: false },
  { name: '때문에', re: /때문에/, strippable: false },
];

/** after에는 있고 before에는 없는 조건·인과 연결어 이름들(수정·이음이 새로 덧붙인 연결어). */
export function addedConnectives(before: string, after: string): string[] {
  return CONNECTIVES.filter((c) => c.re.test(after) && !c.re.test(before)).map((c) => c.name);
}

// ── 의미 중복(같은 카드·같은 섹션) ──────────────────────────────────

/** 문자 바이그램 포함도: 짧은 쪽 바이그램이 긴 쪽에 얼마나 들어 있나(0~1). */
export function bigramContainment(a: string, b: string): number {
  const ba = bigramCounts(normForSim(a));
  const bb = bigramCounts(normForSim(b));
  let sa = 0;
  let sb = 0;
  for (const v of ba.values()) sa += v;
  for (const v of bb.values()) sb += v;
  const small = sa <= sb ? sa : sb;
  if (small === 0) return 0;
  let inter = 0;
  for (const [g, v] of ba) inter += Math.min(v, bb.get(g) ?? 0);
  return inter / small;
}

/**
 * 같은 섹션 안에서 같은 사실 카드를 근거로 한 두 문장이 내용이 겹치는 것으로 볼 임계값.
 * 문자 n-gram만으로는 "같은 문형에 낱말만 다른" 문장과 "같은 말을 되풀이한" 문장이 구분되지 않아
 * (1) 짧은 문장이 긴 문장에 거의 통째로 들어 있거나(포함도), (2) 섹션 안에서 흔하지 않은 어간(한글 앞 2글자)을 3개 이상 공유할 때만 본다.
 */
export const SEMANTIC_CONTAINMENT_STRICT = 0.75;
export const SEMANTIC_STEM_SHARED = 3; // 공유 어간 수
export const SEMANTIC_STEM_RATIO = 0.3; // 짧은 문장 어간 대비 공유 비율
/** 섹션 문장의 이 비율 이상(문장 4개 이상일 때)에 나오는 어간은 문형 어휘라 공유로 세지 않는다. */
export const SEMANTIC_COMMON_STEM_RATIO = 0.4;

/** "README에 따르면", "(daemon)" 같은 출처 표지·괄호 보충을 걷어낸 핵심 문장(중복 비교용). */
export function coreText(s: string): string {
  return s
    .replace(/\([^)]*\)/g, '')
    .replace(/^[^,.]{0,24}?(?:에\s?따르면|에서는|에서도|를\s?보면|을\s?보면|기준으로는?)[,\s]+/, '')
    .trim();
}

export function stemSet(s: string): Set<string> {
  return new Set(
    s
      .normalize('NFKC')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 2)
      .map((t) => (/[가-힣]/.test(t) ? t.slice(0, 2) : t))
  );
}

/** 문장 묶음에서 너무 흔한 어간(문형 어휘). 문장이 4개 미만이면 빈 집합. */
export function commonStems(sentences: string[]): Set<string> {
  const out = new Set<string>();
  if (sentences.length < 4) return out;
  const df = new Map<string, number>();
  for (const t of sentences) for (const st of stemSet(coreText(t))) df.set(st, (df.get(st) ?? 0) + 1);
  for (const [st, n] of df) if (n / sentences.length >= SEMANTIC_COMMON_STEM_RATIO) out.add(st);
  return out;
}

/** 의미 중복 여부: 근거 카드가 겹치고(둘 다 마커 있음), 내용이 겹치며, 숫자·부정이 같을 때만. common = 섹션의 흔한 어간(공유로 세지 않음). */
export function isSemanticDuplicate(a: DraftSentence, b: DraftSentence, common: Set<string> = new Set(), bundleOf?: (id: string) => string): boolean {
  if (a.code || b.code) return false;
  if (a.cardIds.length === 0 || b.cardIds.length === 0) return false;
  // 같은 카드이거나 같은 "사실 묶음"(같은 원문 문장에서 나온 카드)을 근거로 해야 한다
  const shares = a.cardIds.some((x) => b.cardIds.some((y) => x === y || (bundleOf !== undefined && bundleOf(x) === bundleOf(y))));
  if (!shares) return false;
  if (claimsDiffer(a.text, b.text)) return false;
  const ca = coreText(a.text);
  const cb = coreText(b.text);
  if (normForSim(ca).length < MIN_DUP_CHARS || normForSim(cb).length < MIN_DUP_CHARS) return false;
  if (bigramContainment(ca, cb) >= SEMANTIC_CONTAINMENT_STRICT && sentenceSimilarity(ca, cb) >= 0.4) return true;
  const sa = [...stemSet(ca)].filter((t) => !common.has(t));
  const sb = new Set([...stemSet(cb)].filter((t) => !common.has(t)));
  const shared = sa.filter((t) => sb.has(t)).length;
  return shared >= SEMANTIC_STEM_SHARED && shared / Math.min(sa.length, sb.size) >= SEMANTIC_STEM_RATIO;
}

/** b에 a에는 없는 사실(숫자·영문 이름/용어·길게 덧붙은 절)이 있는가. */
function hasExtraFacts(a: string, b: string): boolean {
  const na = new Set(numberTokens(a));
  if (numberTokens(b).some((n) => !na.has(n))) return true;
  const words = (x: string) => new Set((x.normalize('NFKC').match(/[A-Za-z][A-Za-z0-9_.-]{2,}/g) ?? []).map((w) => w.toLowerCase()));
  const wa = words(a);
  if ([...words(b)].some((w) => !wa.has(w))) return true;
  return normForSim(b).length > normForSim(a).length * 1.3;
}

/**
 * 한 섹션 안의 의미 중복 문장을 하나로 합친다(제자리 수정): 더 긴(정보가 많은) 문장을 앞선 위치에 남기고
 * 근거 카드를 합치며 다른 문장은 지운다. 새 문장을 만들지 않는다. 합친 기록을 돌려준다.
 */
export function mergeSemanticDuplicates(
  sec: { paragraphs: DraftSentence[][] },
  opts: {
    bundleOf?: (id: string) => string;
    /**
     * 글 전체 병합용: 문장 → 섹션 번호. 같은 섹션 쌍은 건너뛰고(섹션별 병합이 처리), 섹션이 다른 쌍은 앞 문장 자리를 유지하고 뒤 문장만 지운다.
     * 단 뒤 문장에만 있는 사실(새 숫자·영문 고유명사·길게 덧붙은 절)이 있으면 둘 다 유지한다. 지운 문장의 카드는 남은 문장이 승계한다.
     */
    sectionOf?: Map<DraftSentence, number>;
  } = {}
): { removed: string; keptSimilarTo: string; scope?: 'article' }[] {
  const log: { removed: string; keptSimilarTo: string; scope?: 'article' }[] = [];
  const flat: { para: DraftSentence[]; s: DraftSentence }[] = sec.paragraphs.flatMap((para) => para.map((s) => ({ para, s })));
  const dead = new Set<DraftSentence>();
  const common = commonStems(flat.map((x) => x.s.text));
  for (let i = 0; i < flat.length; i++) {
    if (dead.has(flat[i].s)) continue;
    for (let j = i + 1; j < flat.length; j++) {
      if (dead.has(flat[j].s)) continue;
      const a = flat[i].s;
      const b = flat[j].s;
      if (opts.sectionOf && opts.sectionOf.get(a) === opts.sectionOf.get(b)) continue;
      if (!isSemanticDuplicate(a, b, common, opts.bundleOf)) continue;
      if (opts.sectionOf && hasExtraFacts(a.text, b.text)) continue; // 뒤 문장에만 있는 사실이 있으면 지우지 않는 쪽이 안전
      for (const id of b.cardIds) if (!a.cardIds.includes(id)) a.cardIds.push(id);
      for (const id of b.srcIds ?? []) if (!(a.srcIds ?? []).includes(id)) a.srcIds = [...(a.srcIds ?? []), id];
      const keepB = !opts.sectionOf && normForSim(b.text).length > normForSim(a.text).length;
      log.push({ removed: keepB ? a.text : b.text, keptSimilarTo: keepB ? b.text : a.text, ...(opts.sectionOf ? { scope: 'article' as const } : {}) });
      if (keepB) a.text = b.text;
      dead.add(b);
    }
  }
  if (dead.size > 0) {
    for (const para of sec.paragraphs) {
      for (let i = para.length - 1; i >= 0; i--) if (dead.has(para[i])) para.splice(i, 1);
    }
  }
  return log;
}

// ── 출처 도메인 ─────────────────────────────────────────────────────

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'gov', 'ac', 'or', 'ne', 'go']);

/** URL → 도메인(소문자, www 제거, 등록 가능한 도메인 근사: 마지막 두 라벨, co.kr류는 세 라벨). 파싱 실패는 ''. */
export function sourceDomain(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
  if (/^\d+(\.\d+){3}$/.test(host) || host.includes(':')) return host;
  const labels = host.split('.');
  if (labels.length <= 2) return host;
  const n = labels.length;
  return SECOND_LEVEL.has(labels[n - 2]) && labels[n - 1].length === 2 ? labels.slice(-3).join('.') : labels.slice(-2).join('.');
}

export function distinctDomains(urls: Iterable<string>): string[] {
  return [...new Set([...urls].map(sourceDomain).filter(Boolean))];
}

// ── AI 티 표현 기계 검사 ────────────────────────────────────────────
// 사람 블로그 조사(.agents/handoff/blog-style-research.md)에서 지난 글(UBt06VkjUEE)에 반복된 보고서투 표현 목록.
// 발견되면 해당 문장만 수정(또는 삭제)하도록 검증 루프가 되돌린다. 목록·임계값은 quality.test.ts가 고정한다.

export interface AiTellRule {
  id: string;
  re: RegExp;
  /** 수정 요청에 쓰는 설명 */
  message: string;
}

export const AI_TELL_RULES: AiTellRule[] = [
  { id: 'next-section', re: /다음(?:\s*섹션)?(?:에서는?|으로는|엔)\s?[^.!?]{0,60}?(?:살펴|알아|다루|짚어|확인|보겠|보고자|보도록)/, message: '"다음에서는 ~살펴보겠습니다" 식의 섹션 예고 문장' },
  { id: 'will-look', re: /(?:살펴|알아|짚어|다뤄|따져|확인해)\s?보(?:겠습니다|겠다|겠어요|고자\s?합니다|도록\s?하겠|려\s?합니다)/, message: '"~살펴보겠습니다" 식의 안내 문장' },
  { id: 'need-to-look', re: /(?:살펴볼|짚어볼|따져볼|검토할|고려할|확인할|파악할|점검할|모니터링할)\s?필요가\s?(?:있|많)/, message: '"~살펴볼 필요가 있습니다" 식의 보고서투' },
  { id: 'will-act', re: /작용할\s?(?:것|수)|요인으로\s?작용/, message: '"~로 작용할 것입니다" 식의 추측성 단정' },
  { id: 'seom', re: /(?:는|ㄴ|한|은)\s?셈(?:입니다|이다|이에요|이죠|이지요|이라)/, message: '"~하는 셈입니다" 식의 풀이 어미' },
  { id: 'intent', re: /의도(?:로|라고|인\s?것으로)\s?(?:읽|보|해석)|의도(?:한|된)\s?것으로\s?(?:보|읽|해석)/, message: '"~의도로 읽힙니다" 식의 의도 추측' },
  { id: 'design', re: /위한\s?(?:설계|구조|장치|메커니즘)(?:로|라고|처럼|인\s?것으로)?\s?(?:보|읽|판단)/, message: '"~위한 설계로 보입니다" 식의 설계 의도 추측' },
  { id: 'importance', re: /의\s?중요성/, message: '"~의 중요성" 식의 추상 명사' },
  { id: 'conclusion', re: /결론적으로|시사하는\s?바|라고\s?(?:할|볼)\s?수\s?있(?:습니다|다)|것으로\s?기대됩니다/, message: '"결론적으로/시사하는 바/~라고 할 수 있다" 식의 상투구' },
];

// ── 부재 주장 · 영어 섞임 · 번역투 ───────────────────────────────────

/** 문서·자료를 주어로 "없다/비어 있다/알 수 없다"를 말하는 표현(부재 주장). 원문에 그 주제가 실제로 없는지 리뷰어가 대조해야 한다. */
const DOC_SUBJECT = '(?:문서|원문|README|리드미|자료|기사|보도|저장소|페이지|가이드|논문|출처)';
/** 주어(문서류) 뒤 조사. 글쓴이 자신의 작성 방식("README에 나온 내용만 담았고 …없습니다")은 사이에 만·과거형이 끼어 걸리지 않는다. */
const DOC_PARTICLE = '(?:에는|에서는|에서도|에도|에서|에|상으로는|상|만으로는|만으론|은|는|이|가)';
const ABSENCE_PRED = '(?:비어\\s?있|비어있|나와\\s?있지\\s?(?:않|못)|나오지\\s?(?:않|못)|(?:명시|언급|기재|공개|설명)(?:되어|돼|되)?\\s?(?:있)?지\\s?(?:않|못)|적혀\\s?있지\\s?(?:않|못)|밝혀(?:져\\s?있)?지\\s?(?:않|못)|다루(?:어)?지\\s?(?:않|못)|(?:알|확인할)\\s?수\\s?없|없(?:습니다|다|어|으며|고|음)|(?:단정|확인|알|판단)하기\\s?어렵)';
const ABSENCE_RES = [
  new RegExp(`${DOC_SUBJECT}${DOC_PARTICLE}\\s?[^.!?。만었았했]{0,14}?${ABSENCE_PRED}`),
  /\b(?:not|isn['’]t|aren['’]t|never)\s+(?:documented|specified|mentioned|described|covered|stated)\b|\bundocumented\b|\bno\s+(?:documentation|details?)\b/i,
];

/** 문서의 부재·공백을 말하는 표현이 있으면 그 구절(없으면 null). */
export function findAbsenceClaim(text: string): string | null {
  for (const re of ABSENCE_RES) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

/** 위반 사유 접두: 한국어 글 안의 번역 안 된 영어 일반명사구 / 번역투. 오탐이 글 폐기·문장 삭제로 이어지지 않도록 "고쳐 쓰기만" 하고 끝내 못 고치면 원문 그대로 둔다. */
export const ENGLISH_MIX_PREFIX = '영어 섞임:';
export const TRANSLATIONESE_PREFIX = '번역투:';
export const CJK_MIX_PREFIX = '한자·가나 섞임:';
/** 한글·라틴 외 문자(키릴·그리스·아랍·히브리·태국·데바나가리·아르메니아·조지아) 낱말이 본문에 섞임(soft: 고쳐 쓰기만). */
export const FOREIGN_MIX_PREFIX = '외국 문자 섞임:';
export const SOFT_REASON_PREFIXES = [ENGLISH_MIX_PREFIX, TRANSLATIONESE_PREFIX, CJK_MIX_PREFIX, FOREIGN_MIX_PREFIX] as const;
export const isSoftReason = (r: string): boolean => SOFT_REASON_PREFIXES.some((p) => r.startsWith(p));

/** 한 단어만으로도 일반명사라 번역해야 하는 영어(고유명사·제품명은 대문자/목록 밖이라 제외). */
const EN_COMMON_SINGLE = new Set(['agent', 'agents', 'session', 'sessions', 'message', 'messages', 'messaging', 'server', 'servers', 'client', 'clients', 'network', 'networks', 'team', 'teammates', 'workflow', 'workflows', 'tool', 'tools', 'plugin', 'plugins', 'daemon', 'relay', 'relays', 'traffic', 'inbox', 'channel', 'channels', 'layer', 'protocol', 'encryption', 'encrypted', 'framework', 'library', 'repository', 'assistant', 'assistants']);
/** 소문자 그대로 쓰는 것이 자연스러운 약어·도구·용어(두 단어 이상 구에서 걸러 낸다). */
const EN_ALLOW = new Set(['npm', 'npx', 'git', 'curl', 'bash', 'zsh', 'sudo', 'docker', 'node', 'pnpm', 'yarn', 'pip', 'uv', 'cargo', 'brew', 'http', 'https', 'json', 'yaml', 'toml', 'cli', 'api', 'sdk', 'mcp', 'llm', 'gpu', 'cpu', 'ssh', 'tls', 'url', 'oss', 'p2p', 'e2e', 'e2ee', 'readme', 'github', 'localhost']);

const QUOTED_RE = /["“”‘’「」『』«»][^"“”‘’「」『』«»\n]{1,200}["“”‘’「」『』«»]|'[^'\n]{1,200}'/g;

/**
 * 한국어 문장 속 번역 안 된 영어 일반명사구를 찾는다.
 * 제외: 백틱 코드·URL·경로·식별자(숫자·_.:/@ 포함), 원문 인용 따옴표 안, 대문자로 시작하는 낱말이 낀 구(고유명사·제품명·약어), 글 제목에 나오는 구(주제 이름), 허용 약어·도구명.
 * 검출: 소문자 낱말 2개 이상이 이어진 구(각 3자+), 또는 일반명사 목록의 낱말 하나에 한국어 조사가 바로 붙은 것(예: "coding agents를", "agent를"). 괄호 원어 표기("릴레이(relay)")는 제외.
 */
export function englishMixReasons(text: string, title = ''): string[] {
  if ((text.match(/[가-힣]/g) ?? []).length < 3) return [];
  const cleaned = text
    .replace(/`[^`]*`/g, ' ')
    .replace(/(?<=[가-힣])\s?\([A-Za-z][A-Za-z -]*\)/g, '') // 번역 + 괄호 원어 표기("릴레이(relay)")
    .replace(QUOTED_RE, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\[(?:F|S)\d+\]/g, ' ');
  const titleLc = title.toLowerCase();
  const out: string[] = [];
  const re = /(?<![A-Za-z0-9_./@:-])[A-Za-z][A-Za-z-]*(?: [A-Za-z][A-Za-z-]*)*(?![A-Za-z0-9_./@:-])/g;
  for (const m of cleaned.matchAll(re)) {
    const words = m[0].split(' ');
    const at = m.index ?? 0;
    const after = cleaned.slice(at + m[0].length, at + m[0].length + 1);
    if (/[0-9_.@/:]/.test(after) || (at > 0 && /[0-9_./@:]/.test(cleaned[at - 1]))) continue; // 식별자·경로·버전
    if (words.some((w) => /^[A-Z]/.test(w) || /[A-Z]/.test(w.slice(1)))) continue; // 고유명사·약어·camelCase
    if (words.some((w) => EN_ALLOW.has(w.toLowerCase()))) continue;
    if (titleLc && titleLc.includes(m[0].toLowerCase())) continue; // 글 제목에 나온 주제 이름
    const phrase = m[0];
    if (words.length >= 2 && words.every((w) => w.length >= 3)) out.push(phrase);
    else if (words.length === 1 && EN_COMMON_SINGLE.has(words[0]) && /^[이가을를은는의에도와과로으]/.test(after)) out.push(phrase); // 조사가 바로 붙은 경우만("agents를"). 주제 용어 단독("relay 모드")은 제외
  }
  return [...new Set(out)].map((p) => `${ENGLISH_MIX_PREFIX} "${p}"은(는) 번역 안 된 영어 일반명사구 — 자연스러운 한국어로 풀어 쓰세요(고유명사·제품명·명령·코드는 그대로 둠)`);
}

/** 번역투 표현(작은 목록). 각 항목은 자연스러운 한국어 대안을 안내한다. */
export const TRANSLATIONESE_RULES: { id: string; re: RegExp; message: string }[] = [
  { id: 'run-cmd', re: /(?:을|를)\s?구동(?:합니다|한다|해요|하며|하고|하는|해)/, message: '"~를 구동합니다"(영어 run/drive의 직역) — "실행합니다/돌립니다/처리합니다" 등 자연스러운 동사로' },
  { id: 'establish', re: /(?:을|를)\s?확립(?:하|합|한|해)/, message: '"~를 확립합니다"(establish의 직역) — "보장합니다/맺습니다/확인해 줍니다" 등으로' },
  { id: 'by-passive', re: /에\s?의(?:해|해서)\s?(?:수행|제공|관리|처리|지원|사용|실행|전달)/, message: '"~에 의해 수행/제공됩니다"(수동태 직역) — 능동형으로' },
  { id: 'have', re: /(?:을|를)\s?가지고\s?있(?:습니다|다|어요|으며|고)/, message: '"~를 가지고 있습니다"(have의 직역) — "~가 있습니다/~를 갖췄습니다"로' },
  // "beyond the desktop app image"류 비유 직역. "X의 이미지를 넘어"는 이미지(영상)가 아닌 평판·인상 뜻이라 한국어로는 뜻이 흐리다. "~를 벗어나"·다른 "~를 넘어" 표현은 자연스러워 잡지 않는다
  { id: 'beyond-image', re: /의\s?이미지(?:를|에서)\s?넘어(?:서는|서|선)?(?![가-힣])/, message: '"~의 이미지를 넘어"(beyond the … image의 직역) — 뜻이 흐리니 원문이 말하는 사실("데스크톱 앱 외에 서버에서도 실행할 수 있게 됐다"처럼)로 풀어 쓰세요' },
];

/**
 * 버전·빌드 표기를 뺀다: 점이 2개 이상인 번호("0.4.0", "1.2.3"), v 접두 번호("v2", "v1.0"), 빌드 번호("Build 3", "빌드 2").
 * 점이 1개인 소수("0.4배", "2.5")와 단위가 붙은 수(배·%·GB·초 등)는 버전이 아니라 측정값이라 남긴다. 한글 앞에서는 \b가 안 맞아 명시적 경계(영문·숫자가 아닌 앞 문자)를 쓴다.
 */
function stripVersionTokens(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/(?<![A-Za-z0-9])(?:build|빌드)\s?\d+(?!\d)/gi, ' ')
    .replace(/(?<![A-Za-z0-9.])v\d+(?:\.\d+)*(?![\d.]|\s?(?:배|%|퍼센트|[KMGT]B|초|ms|명|건|회|개))/gi, ' ')
    .replace(/(?<![\d.])\d+(?:\.\d+){2,}(?![\d.]|\s?(?:배|%|퍼센트|[KMGT]B|초|ms|명|건|회|개))/gi, ' ');
}

/**
 * claimsDiffer가 숫자 차이로 갈랐지만 그 차이가 버전·빌드 표기뿐이면 true(버전·빌드 표기를 뺀 숫자가 같고 가능·부정 표지가 맞서지 않을 때).
 * 한쪽에만 "0.4.0 Build 3"이 병합돼 붙은 같은 요지 문장을 절 간 재진술 후보로 올리는 데만 쓴다. 숫자 자체가 다른 쌍(기본값 4 ↔ 8)은 false.
 */
export function differsOnlyByVersion(a: string, b: string): boolean {
  if (!claimsDiffer(a, b)) return false;
  const sa = stripVersionTokens(a);
  const sb = stripVersionTokens(b);
  const na = numberTokens(sa);
  const nb = numberTokens(sb);
  if (na.length !== nb.length || na.some((v, i) => v !== nb[i])) return false;
  return !possibilityOpposed(a, b) && hasNegation(a) === hasNegation(b);
}

export function translationeseReasons(text: string): string[] {
  return TRANSLATIONESE_RULES.filter((r) => r.re.test(text)).map((r) => `${TRANSLATIONESE_PREFIX} ${r.message}`);
}

/**
 * 한국어 문장에 섞인 한자(CJK 통합 한자)·히라가나·가타카나(예: "포트를 하나만 열어转发하려면")를 찾는다.
 * 제외: 백틱 코드·URL·[F#]/[S#] 마커, 출처 원문에 그 글자열이 그대로 있는 고유명사 표기(sourceText). 한글이 3자 미만인 문장(명령·고유명사 나열)은 보지 않는다.
 * 영어 섞임·번역투처럼 고쳐 쓰기만 하고 삭제하지 않는다(soft).
 */
const CJK_RUN_RE = /[\u3040-\u309f\u30a0-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g;
export function cjkMixReasons(text: string, sourceText = ''): string[] {
  if ((text.match(/[가-힣]/g) ?? []).length < 3) return [];
  const cleaned = text.replace(/`[^`]*`/g, ' ').replace(/https?:\/\/\S+/g, ' ').replace(/\[(?:F|S)\d+\]/g, ' ');
  const runs = [...new Set(cleaned.match(CJK_RUN_RE) ?? [])].filter((r) => !sourceText.includes(r));
  return [
    ...runs.map((r) => `${CJK_MIX_PREFIX} "${r}"은(는) 한국어 글에 섞인 한자·일본어 문자 — 자연스러운 한국어로 바꾸세요(코드·URL·원문 고유명사 표기는 그대로 둠)`),
    ...foreignScriptReasons(text),
  ];
}

/**
 * 러시아어 등 원문의 단위 표기(수치 바로 뒤 Гб·Мб·Тб·кб·ГГц·МГц, "N тыс.")를 표준 표기(GB·MB·TB·KB·GHz·MHz, N천)로 바꾼다.
 * 수치 뒤에 붙은 경우만 바꾼다(수치 없는 낱말은 그대로 두어 외국 문자 검출이 맡는다). 결정적, LLM 없음.
 * 수치 대조(기계 대조)에서 근거 원문과 문장을 같은 표기로 보게 하는 정규화이기도 하다(원문 인용 quote 자체는 바꾸지 않는다).
 */
export function normalizeForeignUnits(text: string): string {
  return text
    // 뒤에 키릴·라틴 글자·숫자가 이어지면 다른 낱말(Гбит 등)이라 제외. 한글 조사(의·와)는 이어져도 된다
    // 수치와 단위 사이는 줄바꿈 아닌 공백 여러 칸까지 허용
    .replace(/(?<=\d[^\S\r\n]*)(?:гб|гбайт)(?![\p{Script=Cyrillic}A-Za-z\d])/giu, 'GB')
    .replace(/(?<=\d[^\S\r\n]*)(?:мб|мбайт)(?![\p{Script=Cyrillic}A-Za-z\d])/giu, 'MB')
    .replace(/(?<=\d[^\S\r\n]*)(?:тб|тбайт)(?![\p{Script=Cyrillic}A-Za-z\d])/giu, 'TB')
    .replace(/(?<=\d[^\S\r\n]*)(?:кб|кбайт)(?![\p{Script=Cyrillic}A-Za-z\d])/giu, 'KB')
    .replace(/(?<=\d[^\S\r\n]*)ггц(?![\p{Script=Cyrillic}A-Za-z\d])/giu, 'GHz')
    .replace(/(?<=\d[^\S\r\n]*)мгц(?![\p{Script=Cyrillic}A-Za-z\d])/giu, 'MHz')
    // тыс.·тысяч·тысяча·тысячи만(тысячелетий 같은 다른 낱말은 제외)
    .replace(/(?<=\d)[^\S\r\n]*(?:тысячи|тысяча|тысяч|тыс\.?)(?![\p{Script=Cyrillic}A-Za-z])/giu, '천');
}

/** 백틱 코드·URL 조각 분리(캡처 그룹이라 홀수 인덱스가 코드·URL). */
const CODE_URL_SPLIT_RE = /(`[^`]*`|https?:\/\/\S+)/;

/**
 * normalizeForeignUnits를 본문 문장에 적용한다. 백틱 코드·URL은 건드리지 않는다.
 * 따옴표 인용 안의 "숫자+단위"는 바꾼다(단위는 표준 표기가 맞고, 인용 낱말 보존은 단위 외 낱말에만 적용).
 */
export function normalizeForeignUnitsOutsideCode(text: string): string {
  return text
    .split(CODE_URL_SPLIT_RE)
    .map((part, i) => (i % 2 === 1 ? part : normalizeForeignUnits(part)))
    .join('');
}

// 키릴·그리스·히브리·아랍·태국·데바나가리 + 아르메니아(0530-058F)·조지아(10A0-10FF)
// 키릴 확장(2DE0-2DFF·A640-A69F·1C80-1C8F)도 포함
const FOREIGN_RUN_RE = /[ⷠ-ⷿꙀ-ꚟᲀ-᲏԰-֏Ⴀ-ჿͰ-Ͽἀ-῿Ѐ-ԯ֐-ۿ฀-๿ऀ-ॿ]{2,}/g;
// 외국 문자 낱말 검출 보조 상수(모듈 상수: 호출마다 만들지 않음)
const ARABIC_DIGITS_RE = /[٠-٩۰-۹]+/g;
/** 문장 첫 토큰 앞(공백·문장부호·불릿뿐이거나 문장 끝 부호 뒤) */
const SENTENCE_START_RE = /^[\s\p{P}\p{S}]*$|[.!?。]\s*$/u;
/** 키릴 고유명사 꼴: 첫 글자만 대문자, 나머지 소문자 */
const PROPER_CYRILLIC_RE = /^(?=\p{Script=Cyrillic})\p{Lu}\p{Ll}+$/u;
/**
 * 한국어 문장에 섞인 외국 문자 낱말(러시아어 "видеопамяти", 그리스어 등)을 찾는다. 원문에 있어도 본문엔 번역해 쓴다(원문이 러시아어면 원문에 항상 있다).
 * 제외: 백틱 코드·URL·[F#]/[S#] 마커·따옴표 안 인용·수치 뒤 표준화 가능한 단위(normalizeForeignUnits가 먼저 바꿈)·한 글자·그리스 1~2자 수식 기호·아랍권 숫자·
 * 문장 중간의 첫 글자만 대문자인 키릴 낱말(고유명사). 한글 3자 미만 문장은 보지 않는다.
 */
export function foreignScriptReasons(text: string): string[] {
  if ((text.match(/[가-힣]/g) ?? []).length < 3) return [];
  const cleaned = normalizeForeignUnits(text)
    .replace(/`[^`]*`/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\[(?:F|S)\d+\]/g, ' ')
    .replace(QUOTED_RE, ' ')
    .replace(ARABIC_DIGITS_RE, ' '); // 아랍권 숫자는 낱말이 아니라 숫자
  // 고유명사로 보고 제외: 문장 중간의 "첫 글자만 대문자 + 나머지 소문자" 키릴 낱말(Яндекс)만. 문장 첫 토큰·전체 대문자 약어(ОЗУ)·그리스 대문자는 검출
  // 그리스 1~2자는 수식 기호(α, β, αβ)라 제외
  const runs = new Set<string>();
  for (const m of cleaned.matchAll(FOREIGN_RUN_RE)) {
    const r = m[0];
    const before = cleaned.slice(0, m.index ?? 0);
    const sentenceStart = SENTENCE_START_RE.test(before);
    if (!sentenceStart && PROPER_CYRILLIC_RE.test(r)) continue;
    if (r.length <= 2 && /^\p{Script=Greek}+$/u.test(r)) continue;
    runs.add(r);
  }
  return [...runs].map((r) => `${FOREIGN_MIX_PREFIX} "${r}"은(는) 한국어 글에 섞인 외국 문자 낱말 — 자연스러운 한국어로 번역하거나 빼세요(수치 단위는 GB·MB 같은 표준 표기, 코드·URL·따옴표 인용은 그대로 둠)`);
}

/**
 * 지어낸 직접 경험·전문(傳聞) 표현: 우리는 자료를 읽고 정리하는 입장이라 "직접 해 봤다", "제 경험상", "동료가 쓰고 있다", "주변에서 쓴다"는 금지다.
 * 허용: 부정("직접 돌려보진 않았다"), 읽기·확인 대상이 문서인 경우("README를 읽어 보니", "문서를 정리해 보니", "로그(원문)를 확인해 보니").
 */
const ACTION_VERBS = '(?:써|설치해|설치|돌려|실행해|사용해|테스트해|깔아|구동해|띄워|만들어|해)';
const TRIED_RE = new RegExp(`${ACTION_VERBS}\\s?(?:보니|봤|보았|본\\s?결과|본\\s?뒤)(?!\\s?(?:진|지|는)?\\s?(?:않|못))`);
const HEARSAY_RES = [
  /(?:제|내|저의)\s?경험(?:상|으로는|에 따르면|에 비추어)/,
  /(?:직접|제가|내가)\s?(?:써|사용해|겪어|경험해)\s?(?:본|봤|보니)/,
  /(?:동료|지인|친구|선배|후배|팀원|회사\s?사람|주변\s?사람|커뮤니티\s?사람)[이가들은는]*\s?(?:이미\s?)?(?:쓰고|사용하고|도입해|써서|써 본|쓰는|쓴다고|쓰더라)/,
  /주변에서\s?(?:쓰|사용|많이\s?쓰|들)/,
  /(?:써 본|사용해 본|써본|사용해본)\s?사람들?(?:이|은|들은|의)/,
];
/** 읽기·확인 대상이 문서·원문일 때의 "~해 보니"는 정당한 표현(문서를 정리해 보니, 로그를 확인해 보니). 해당 구간을 지우고 검사한다. */
const DOC_READING_RE = /(?:문서|README|리드미|원문|로그|릴리스\s?노트|모델\s?카드|논문|글|자료|공지|가이드|페이지|내용|기사|코드)[을를이가은는도]?\s?(?:다시\s?|꼼꼼히\s?|찬찬히\s?)?(?:읽어|읽다|정리해|확인해|살펴|훑어|비교해|따라가|들여다)\s?(?:보니|봤|보았|보면|본)/g;

export function hasExperienceClaim(text: string): boolean {
  const t = text.replace(DOC_READING_RE, ' ');
  return TRIED_RE.test(t) || HEARSAY_RES.some((re) => re.test(t));
}

/**
 * URL·꺾쇠 자리표시자를 문장에서 지우면 생기는 깨진 명령 흔적: "curl -fsSL | bash"(URL이 사라짐), "join ''"(<link>가 사라짐).
 * 명령은 `$ 명령` 줄로만 보여 주고 문장에서는 이름만 말해야 한다.
 */
export function brokenCommandReasons(text: string): string[] {
  const out: string[] = [];
  if (/\b(?:curl|wget)\b(?:\s+-{1,2}[\w-]+)*\s*\|/.test(text)) out.push('URL이 지워진 깨진 명령(curl/wget … |) — 명령 전체는 `$` 줄로만, 문장에서는 이름만');
  if (/(?:^|\s)(?:''|"")(?:\s|$|[.,])/.test(text)) out.push("빈 따옴표('')가 남은 깨진 명령·자리표시자 — 명령 전체는 `$` 줄로만");
  return out;
}

/** 한 문장의 AI 티 표현 설명 목록(비면 통과). 명령 줄은 검사하지 않는다. */
export function sentenceAiTells(text: string): string[] {
  return AI_TELL_RULES.filter((r) => r.re.test(text)).map((r) => r.message);
}

const DEMONSTRATIVE_RE = /이러한|이렇게|이와\s?같은|이와\s?같이|이런|이처럼/;
/** 문단 하나에서 지시어("이러한/이렇게/…")가 문장 수 대비 이 비율 이상이면(2회 이상) 과다. */
export const DEMONSTRATIVE_PARA_RATIO = 0.34;
/** 글 전체에서 지시어 문장 허용치 = max(2, 문장 수 × 이 비율). 넘는 뒤쪽 문장은 과다. */
export const DEMONSTRATIVE_ARTICLE_RATIO = 0.08;

/** 섹션 끝(마지막 문장)의 요약·정리 문장 패턴. 마지막 섹션(마무리)에는 적용하지 않는다. */
const SECTION_SUMMARY_RES = [
  /^(?:이처럼|이렇듯|이와\s?같이|결국|요약하면|정리하면|종합하면|한마디로|즉[,\s])/,
  /(?:이러한|이런|이렇게)[^.!?]{0,40}(?:알\s?수\s?있|보여\s?줍|보여줍|의미합|의미한|뜻합|말해\s?줍|말해줍)/,
];

export function isSectionSummarySentence(text: string): boolean {
  return SECTION_SUMMARY_RES.some((re) => re.test(text.trim()));
}

export interface UnitKey {
  s: number;
  p: number;
  q: number;
}

export const unitKey = (s: number, p: number, q: number): string => `${s}:${p}:${q}`;

/**
 * 초안 전체의 AI 티 검사 → 문장 위치별 사유. 문장 표현(AI_TELL_RULES) + 섹션 끝 요약 문장(마지막 섹션 제외)
 * + 지시어 과다(문단 비율·글 전체 허용치).
 */
export function findAiTells(draft: Draft): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (k: string, r: string) => {
    const list = out.get(k) ?? [];
    if (!list.includes(r)) list.push(r);
    out.set(k, list);
  };
  const total = draft.sections.reduce((n, sec) => n + sec.paragraphs.reduce((m, p) => m + p.length, 0), 0);
  let articleDemo = 0;
  const allowance = Math.max(2, Math.floor(total * DEMONSTRATIVE_ARTICLE_RATIO));
  const lastSec = draft.sections.length - 1;
  draft.sections.forEach((sec, s) => {
    sec.paragraphs.forEach((para, p) => {
      const demoIdx: number[] = [];
      para.forEach((sent, q) => {
        if (sent.code) return;
        for (const r of sentenceAiTells(sent.text)) add(unitKey(s, p, q), `AI 티 표현: ${r}`);
        for (const r of [...englishMixReasons(sent.text, draft.title), ...translationeseReasons(sent.text)]) add(unitKey(s, p, q), r);
        if (DEMONSTRATIVE_RE.test(sent.text)) {
          demoIdx.push(q);
          articleDemo++;
          if (articleDemo > allowance) add(unitKey(s, p, q), 'AI 티 표현: "이러한/이렇게" 지시어를 글 전체에서 너무 자주 씀');
        }
      });
      if (demoIdx.length >= 2 && demoIdx.length / para.length >= DEMONSTRATIVE_PARA_RATIO) {
        for (const q of demoIdx.slice(1)) add(unitKey(s, p, q), 'AI 티 표현: 한 문단에서 "이러한/이렇게" 지시어가 반복됨');
      }
      if (s < lastSec && p === sec.paragraphs.length - 1 && para.length > 0) {
        const q = para.length - 1;
        if (!para[q].code && isSectionSummarySentence(para[q].text)) add(unitKey(s, p, q), 'AI 티 표현: 섹션 끝에서 앞 내용을 되풀이하는 요약 문장');
      }
    });
  });
  return out;
}

// ── 지시어로 시작하는 문장(가지치기 뒤 문맥 끊김 검출) ────────────────

const DANGLING_START_RES = [
  /^(?:이러한|이렇게|이와\s?같(?:은|이)|이처럼|이런|이렇듯|이에\s|이로\s?인|이를\s|이는\s|이때|이\s?때문에|그\s?때문에|그래서|그러나|그런데|그렇다면|그렇기\s?때문에|하지만|또한|따라서|여기서|위\s?(?:와|의)\s|앞서)/,
  /^(?:이|그|저)\s?[가-힣A-Za-z0-9_-]{1,12}(?:은|는|이|가|을|를|도|에서|에|와|과|의)\s/,
];

/** 앞 문장이 있어야 이해되는 지시어·접속어로 시작하는 문장인가. */
export function startsDangling(text: string): boolean {
  const t = text.trim();
  return DANGLING_START_RES.some((re) => re.test(t));
}

// ── 이모지·ㅋㅋ·말투 일관성 ─────────────────────────────────────────

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const LAUGH_RE = /[ㅋㅎ]{2,}/g;

export function countEmoji(text: string): number {
  return (text.match(EMOJI_RE) ?? []).length;
}
export function countLaughter(text: string): number {
  return (text.match(LAUGH_RE) ?? []).length;
}

export type EndingClass = 'hapsyo' | 'haeyo' | 'da' | 'eumseum';

/** 문장 종결 말투 분류(애매하면 null). 끝의 구두점·이모지·자모·말줄임은 무시한다. */
export function classifyEnding(text: string): EndingClass | null {
  const t = text
    .trim()
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[ㅋㅎㅠㅜ]+/g, '')
    .replace(/[\s.!?…~)"'”’」』\]]+$/g, '')
    .trim();
  if (!t) return null;
  if (/(?:습니다|ㅂ니다|입니다|됩니다|합니다|습니까|ㅂ니까|십시오|니다)$/.test(t)) return 'hapsyo';
  if (/(?:요|죠|지요)$/.test(t)) return 'haeyo';
  if (/(?:음|슴|함|임|됨|듯|봄|움|큼|듦)$/.test(t)) return 'eumseum';
  if (/다$/.test(t)) return 'da';
  return null;
}

/**
 * 문장이 끝나지 않은 조각인가(연결어미·명사·관형형으로 끊긴 문장). 판정을 뒤집어, 말투와 무관하게 "완결 종결어미"로 끝나지 않으면 조각이다.
 * 완결: classifyEnding이 분류하는 합니다/해요/평서/음슴 어미, 또는 ~네·~지·~군·~구나·~거든·~잖아·~자.
 * (음슴체는 조각이 아니라 말투 위반이라 별도로 다룬다.)
 * 제외: 코드 줄·명령·URL·이미지·참고·목록 표지(-*•·①1.)·소제목형(라벨: 값)·질문·인용/백틱/괄호/숫자·영문으로 끝난 문장.
 */
export function isFragmentSentence(text: string): boolean {
  let t = text.replace(/\[(?:F|S)\d+\]/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (/^[$>]/.test(t) || /^!\[/.test(t)) return false;
  t = t.replace(/https?:\/\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]+/g, '').replace(/\s+/g, ' ').trim(); // URL은 걷어낸 나머지로 판정. URL 문자 집합은 ASCII로 제한(URL 직후 한글 서술어를 삼키지 않는다)
  if (!t) return false;
  if (/^(?:[-*•·▪◦‣○●■□▶▷※→]|[①-⑳⑴-⒇ⓐ-ⓩ]|\(?\d+[.)]|\(?[a-zA-Z가-힣][.)])\s*/.test(t)) return false; // 목록 표지
  if (/^(?:사진|이미지|그림|출처|참고|참고 자료|링크|관련 글)\s*[:：]/.test(t)) return false; // 이미지·참고 줄
  if (/[?？]\s*$/.test(t)) return false;
  const hasTerminal = /[.!…]\s*$/.test(t);
  if (!hasTerminal && /^[^:：.!?]{1,30}[:：]\s/.test(t)) return false; // 소제목형(라벨: 값, 라벨에 공백 허용: "문제 1: …")
  // 끝의 따옴표·괄호 묶음·구두점을 걷어낸 몸통으로 판정한다("독자 몫(v2)." → "독자 몫", '"직접 확인".' → "직접 확인", '"열려 있습니다."' → "열려 있습니다")
  let stripped = t.replace(/\p{Extended_Pictographic}/gu, '').replace(/[ㅋㅎㅠㅜ]+/g, '');
  for (let guard = 0; guard < 6; guard++) {
    const next = stripped
      .replace(/[\s.!…~]+$/g, '')
      .replace(/\s*[(（][^()（）]*[)）]$/, '')
      .replace(/\s*\[[^\[\]]*\]$/, '')
      .replace(/["“”'‘’「」『』]+$/, '');
    if (next === stripped) break;
    stripped = next;
  }
  if (!stripped) return false;
  if (/[?？`]$/.test(stripped)) return false; // 질문·백틱(코드)으로 끝남
  const last = stripped.slice(-1);
  if (!(last >= '가' && last <= '힣')) {
    // 영문·숫자로 끝나면 한국어 술어가 없는 "~은/는 X." 주제+명사 구조일 때만 조각("지원 버전은 v1.0.0."). 그 밖(코드 식별자 등)은 판정하지 않는다
    // 마지막 "~은/는" 뒤가 영문·숫자·기호 토큰과 나열 조사(와/과/및/또는/랑)뿐이면 명사구 끝("지원 범위는 macOS와 Linux.", "가격은 $5.", '문서는 "README".')
    const topics = [...stripped.matchAll(/[가-힣](?:은|는)\s+/g)];
    const at = topics.length > 0 ? topics[topics.length - 1].index! + topics[topics.length - 1][0].length : -1;
    if (at < 0) return false;
    const rest = stripped.slice(at);
    return rest.replace(/[A-Za-z0-9$%#@+._\-/:,&*"'“”‘’]+/g, '').replace(/\s*(?:와|과|및|또는|랑|이나|나)\s*/g, '').trim() === '';
  }
  if (classifyEnding(stripped)) return false;
  // 완결 종결어미 화이트리스트(합니다·해요·~다 외): ~네·~지·~군·~구나·~거든·~잖아·~자, 평서·해체 ~더라·~리라·~어라·~이야·~거야·~이냐·~걸·~할게 등
  if (endsWithColloquialComplete(stripped)) return false;
  return true;
}

const hangulJong = (c: string | undefined): number => (c && c >= '가' && c <= '힣' ? (c.charCodeAt(0) - 0xac00) % 28 : -1);

/**
 * 평서·해체·반말·옛말투 완결 어미(합니다·해요·~다 밖). 어간+어미 조합을 받침·모음 규칙으로 받는다.
 * 일부러 제외: "~던데"·"~더라고"(연결 가능), "~하게"(부사형과 구분 불가), "~이만", 명사로 흔한 끝(독자의 자·분야의 야·이해·주소 등).
 */
function endsWithColloquialComplete(s: string): boolean {
  // 연결어미 예외를 완결 판정보다 먼저: ~니까(설치하니까)·~길래·~기에. 단 ㅂ니까(합니까·입니까·습니까)는 완결 의문
  if (/니까$/.test(s)) return hangulJong(s[s.length - 3]) === 17;
  if (/(?:길래|기에)$/.test(s)) return false;
  if (/(?:가지|목적지|여지|소지|종지|경지|산지|기지|거주지|원산지|한지|중지|사지)$/.test(s)) return false; // 명사로 끝난 "~지"("세 가지")
  // 고정 어미: 네·지·군·구나·구먼·구려·구만·거든·잖아·까(~ㄹ까)·냐·걸·더라·리라·어라·아라·여라·해라·하라·거라·너라·렴·려무나·려나·는가·인가·던가·은가
  if (/(?:네|지|군|구나|구먼|구려|구만|거든|잖아|까|냐|걸|더라|리라|어라|아라|여라|해라|하라|거라|너라|렴|려무나|려나|는가|인가|던가|은가|한가)$/.test(s)) return true;
  // 청유·약속: ~자(하자·보자·가자·읽자…)·~마(하마·주마·보마·가마·오마)·~세(하세·해 보세·가세…)·~소(하소·보소·가소…)·~오(하오·이오·겠소 …)
  if (/(?:하자|보자|가자|읽자|먹자|쓰자|하마|주마|보마|가마|오마|(?:하|보|가|오|읽|쓰|먹|드|들)세|(?:하|보|가|오|드|먹|읽)소|하오|이오|렇소|겠소|했소|았소|었소|있소|없소)$/.test(s)) return true;
  // ~ㄹ래·~ㄹ게(할래·볼래·올래·갈래 / 할게·볼게·올게·줄게): 앞 음절 받침이 ㄹ이거나 "을래·을게"
  const n = s.length;
  if (n >= 2 && (s[n - 1] === '래' || s[n - 1] === '게') && (hangulJong(s[n - 2]) === 8 || s[n - 2] === '을')) return true;
  // 과거·추측 + 어(했어·됐어·였어·봤어·겠어 …), 형용사·존재 어간 + 아/어/야(좋아·맞아·괜찮아·있어·없어·같아·아니야·알아·몰라)
  if (/(?:았|었|였|했|됐|갔|왔|봤|썼|겠|랐|났|쳤|줬|켰)어$/.test(s)) return true;
  if (/(?:좋아|맞아|괜찮아|있어|없어|알아|같아|싫어|많아|적어|작아|짧아|빨라|느려|쉬워|어려워|아니야|이야|거야|몰라)$/.test(s)) return true;
  // 단독 구어: 그래·어때·이래·저래·그러게·글쎄
  if (/(?:그래|어때|이래|저래|그러게|글쎄|봐|줘)$/.test(s)) return true;
  return false;
}

/** 말투 불일치로 볼 최소 문장 수·비율(이 이상일 때만 불일치 문장들을 위반으로 올린다). */
export const REGISTER_MISMATCH_MIN = 3;
export const REGISTER_MISMATCH_RATIO = 0.2;

/** 합니다체 글에서 자연스러운 구어 섞임(질문·~데요/~네요/~죠)은 불일치로 보지 않는다. */
function acceptableMix(register: string, cls: EndingClass, text: string): boolean {
  if (register === 'hapsyo' && cls === 'haeyo') return /[?？]\s*$/.test(text.trim()) || /(?:데요|네요|죠|지요|까요|군요)[.!?…\s]*$/.test(text.trim());
  if (register === 'haeyo' && cls === 'da') return /[?？]\s*$/.test(text.trim());
  return false;
}

export interface StyleProfileLike {
  register: 'hapsyo' | 'haeyo' | 'da' | 'eumseum';
  emoji: 'none' | 'minimal' | 'light';
  laughter: 'none' | 'rare' | 'some';
}
const EMOJI_LIMIT = { none: 0, minimal: 2, light: 4 } as const;
const LAUGH_LIMIT = { none: 0, rare: 2, some: 4 } as const;

/**
 * 페르소나 문체 프로필 대비 위반(문장 위치별 사유): 이모지·ㅋㅋ 허용치 초과, 글 안 말투(종결어미) 불일치.
 * 말투 불일치는 일관성 있게 쓰라는 요구라, 어긋난 문장이 3개 이상이고 전체의 20% 이상일 때만 위반으로 올린다.
 */
export function findStyleViolations(draft: Draft, style: StyleProfileLike): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (k: string, r: string) => out.set(k, [...(out.get(k) ?? []), r]);
  let emoji = 0;
  let laugh = 0;
  const mism: string[] = [];
  let classified = 0;
  draft.sections.forEach((sec, s) =>
    sec.paragraphs.forEach((para, p) =>
      para.forEach((sent, q) => {
        if (sent.code) return;
        const k = unitKey(s, p, q);
        const e = countEmoji(sent.text);
        if (e > 0) {
          emoji += e;
          if (emoji > EMOJI_LIMIT[style.emoji]) add(k, `문체 프로필: 이모지는 ${style.emoji === 'none' ? '쓰지 않는다' : `글 전체 ${EMOJI_LIMIT[style.emoji]}개 이하`}`);
        }
        const l = countLaughter(sent.text);
        if (l > 0) {
          laugh += l;
          if (laugh > LAUGH_LIMIT[style.laughter]) add(k, `문체 프로필: ㅋㅋ·ㅎㅎ는 ${style.laughter === 'none' ? '쓰지 않는다' : `글 전체 ${LAUGH_LIMIT[style.laughter]}번 이하`}`);
        }
        const cls = classifyEnding(sent.text);
        if (cls) {
          classified++;
          if (cls !== style.register && !acceptableMix(style.register, cls, sent.text)) mism.push(k);
          // 음슴체는 비율과 무관하게 항상 위반(페르소나 말투로 허용하지 않는다)
          if (cls === 'eumseum' && style.register !== 'eumseum') add(k, `문체 프로필: 음슴체(~함/~임/~됨/~듯)는 쓰지 않는다 — 이 문장만 끝맺음을 ${style.register}로 고칠 것`);
        } else if (isFragmentSentence(sent.text)) {
          add(k, '문체 프로필: 끝나지 않은 조각 문장(연결어미·명사로 끊김) — 서술어까지 글의 말투로 끝맺은 완결 문장으로 고치고, 내용이 없는 단서 문장이면 삭제');
        }
      })
    )
  );
  if (mism.length >= REGISTER_MISMATCH_MIN && classified > 0 && mism.length / classified >= REGISTER_MISMATCH_RATIO) {
    for (const k of mism) if (!(out.get(k) ?? []).some((r) => r.includes('음슴체'))) add(k, `문체 프로필: 글 전체 종결 말투를 ${style.register}로 일관해야 한다(이 문장만 어미를 맞춰 고칠 것)`);
  }
  return out;
}

// ── 제목 틀 반복 ─────────────────────────────────────────────────────

/** 제목의 "틀" 낱말: 서술어·연결 어미로 끝나는 어절("읽다가", "걸린다", "보인다"). 주제 이름·명사는 틀이 아니다. */
export function titleFrameTokens(title: string): string[] {
  const words = title.normalize('NFC').replace(/[…·.,!?:;"'“”‘’()\[\]~\-—]+/g, ' ').split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  for (const w of words) if (/^[가-힣]{2,}$/.test(w) && /(?:다가|한다|린다|는다|인다|있다|없다|보다|쓰다|읽다|다|나요|까|네요|군요)$/.test(w) && w.length >= 3) out.add(w);
  return [...out];
}

/** 최근 글 발췌("제목 - 본문…" 또는 제목만)에서 제목 부분을 뽑는다. */
export function titleOfRecent(text: string): string {
  const line = text.split('\n')[0];
  const at = line.indexOf(' - ');
  return (at > 0 ? line.slice(0, at) : line).trim().slice(0, 100);
}

/**
 * 제목이 최근 제목들과 같은 틀인가("…를 읽다가 … 눈에 걸린다" 반복). 틀 낱말(서술어·연결 어미 어절)이 둘 이상 겹치거나, 끝 두 어절이 같으면 같은 틀.
 * 반환은 겹친 최근 제목(없으면 null). 제목 앞부분 중복(isRepeatedTitle)과 별개이고, 폐기 사유가 아니라 제목 재생성 유도에만 쓴다.
 */
export function findRepeatedTitleFrame(title: string, recent: string[]): string | null {
  const mine = titleFrameTokens(title);
  const tail = (t: string) => t.normalize('NFC').replace(/[…·.,!?:;"'“”‘’]+/g, ' ').split(/\s+/).filter(Boolean).slice(-2).join(' ');
  const myTail = tail(title);
  for (const r of recent) {
    const rt = titleOfRecent(r);
    if (!rt) continue;
    const shared = titleFrameTokens(rt).filter((w) => mine.includes(w));
    if (shared.length >= 2 || (myTail.length >= 5 && myTail === tail(rt) && myTail.split(' ').length === 2)) return rt;
  }
  return null;
}
