/**
 * 페르소나별 블로그 문체 프로필. 데이터는 content/blog-styles.json(페르소나 id 키) — SQLite·마이그레이션과 무관하게
 * 코드가 id로 읽는다. 근거: .agents/handoff/blog-style-research.md (사람 블로그 6편 A~F의 문체 조사),
 * .agents/handoff/gpters-style-research.md (gpters.org/b2b/blog 19편 조사 G~H — 결론 먼저·문장형 소제목·수치 단서·한계 절·글쓴이 페르소나).
 * 프로필은 "말투·이야기 진행·내용 구성"만 정한다. 사실·근거 규칙(카드 근거, 지어낸 경험 금지)은 프로필과 무관하게 항상 적용된다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STYLES_PATH = path.join(__dirname, 'content', 'blog-styles.json');

/** 한 글 안에서 일관해야 하는 종결 말투(분류). */
/** 종결 말투 분류. 'eumseum'(~함/~임)은 글 속 어미 분류·교정 대상일 뿐 페르소나 프로필에 쓸 수 없다(REGISTERS에 없음, 2026-11: 음슴체 사용 금지). */
export type Register = 'hapsyo' | 'haeyo' | 'da' | 'eumseum';
/** 페르소나 프로필이 가질 수 있는 말투(음슴체 제외). */
export const REGISTERS: Register[] = ['hapsyo', 'haeyo', 'da'];
export const REGISTER_LABEL: Record<Register, string> = {
  hapsyo: '합니다체(~합니다, ~입니다)',
  haeyo: '해요체(~해요, ~거든요, ~죠?)',
  da: '평서체(~다, ~이다)',
  eumseum: '음슴체(~함, ~임, ~인 듯)',
};

/** 종결 어미 금지 목록(다른 말투로 새지 않게 프롬프트에 못박는다). */
export const REGISTER_BAN: Record<Register, string> = {
  hapsyo: '"~해요/~이에요/~거든요/~더라고요/~네요"와 "~한다/~이다/~했다", "~함/~임"으로 끝내지 마세요',
  haeyo: '"~합니다/~입니다/~됩니다/~습니다"와 "~한다/~이다/~했다", "~함/~임"으로 끝내지 마세요(인용·고유명사 제외, 모든 문장이 ~요/~죠/~네요/~더라고요 계열)',
  da: '"~합니다/~입니다"와 "~해요/~이에요", "~함/~임"으로 끝내지 마세요',
  eumseum: '"~합니다/~입니다", "~해요/~이에요", "~한다/~이다/~했다"로 끝내지 마세요(문장 끝은 ~함/~임/~듯/~됨 같은 음슴체)',
};

/** 이모지 허용 수준: none=0개, minimal=글 전체 2개 이하, light=4개 이하(페르소나가 이모지를 자주 쓰는 성격일 때). */
export type EmojiLevel = 'none' | 'minimal' | 'light';
export const EMOJI_LEVELS: EmojiLevel[] = ['none', 'minimal', 'light'];
export const EMOJI_MAX: Record<EmojiLevel, number> = { none: 0, minimal: 2, light: 4 };
/** ㅋㅋ·ㅎㅎ 허용 수준: none=0회, rare=글 전체 2회 이하, some=4회 이하. */
export type LaughterLevel = 'none' | 'rare' | 'some';
export const LAUGHTER_LEVELS: LaughterLevel[] = ['none', 'rare', 'some'];
export const LAUGHTER_MAX: Record<LaughterLevel, number> = { none: 0, rare: 2, some: 4 };

/** 도입 방식 — 모두 "왜 이 글을 쓰나"로 시작한다(개념 정의로 시작 금지). */
export type IntroStyle = 'trigger' | 'reader-questions' | 'conclusion-first' | 'aphorism-twist' | 'self-define' | 'result-scope';
export const INTRO_STYLES: IntroStyle[] = ['trigger', 'reader-questions', 'conclusion-first', 'aphorism-twist', 'self-define', 'result-scope'];
export const INTRO_GUIDE: Record<IntroStyle, string> = {
  trigger: '계기로 시작: 이 자료를 읽게 된 이유나 읽다가 걸린 의문 한두 문장(자료 제목·내용에서 든 궁금증에 한정 — 개인사·지인 추천·업무 경험을 지어내지 않는다) → 이 글에서 따라갈 것 한 줄.',
  'reader-questions': '독자가 할 법한 질문 두세 개를 짧게 늘어놓고(자료 내용으로 풀리는 질문만) → "나도 이 부분이 궁금해서 읽어 봤다"로 받는다.',
  'conclusion-first': '결론부터: 읽고 난 뒤의 판단 한 줄을 먼저 말하고 → 왜 이 자료를 읽게 됐는지·그 판단의 이유를 풀어 간다(판단은 자료 해석 범위 안에서).',
  'aphorism-twist': '누구나 아는 통념·흔한 말로 시작해 "하지만"으로 한 번 뒤집는다(실존 인물 인용·출처 불명 격언 금지) → 그래서 이 자료를 읽어 봤다.',
  'self-define': '한 줄로 이 글의 정체를 스스로 규정한다(예: "이건 로컬에서 돌리는 추론 서버의 이번 버전 사양 이야기"처럼 대상과 범위를 먼저 규정 — 출처를 읽은 행위를 내세우거나 직접 해 봤다는 뜻은 금지) → 짧은 배경 한두 문장.',
  'result-scope': '결과부터(gpters식): 첫 문단 첫 문장에 자료가 보여 주는 핵심 결과 하나를 카드의 숫자와 함께 말하고 → 둘째 문단에 자료의 범위(무엇을·몇 건·언제 기준인지, 카드에 있는 만큼만)를 밝히고 → 이 글이 무엇을 따라가는지 한 줄. 인사·자기소개로 시작하지 않는다.',
};

/** 소제목 스타일. */
export type HeadingStyle = 'question' | 'situation' | 'step' | 'claim' | 'definition' | 'casual-question' | 'statement';
export const HEADING_STYLES: HeadingStyle[] = ['question', 'situation', 'step', 'claim', 'definition', 'casual-question', 'statement'];
export const HEADING_GUIDE: Record<HeadingStyle, string> = {
  question: '독자 질문형("그럼 설정은 어디서 하나요?" 식, 구체적으로)',
  situation: '상황 서술형("~할 경우", "~가 필요할 때"로 통일)',
  step: '단계형("1단계: 동작", "문제 1: …" — 설치·사용 절차가 실제로 있는 글의 절차 섹션(role=usage)에만. 릴리스 소개·개념·동작 방식·장단점 섹션에는 "N단계:" 접두를 붙이지 말고 내용을 말하는 소제목으로. 번호는 "N단계:" 형태로만)',
  claim: '주장형 문장(제목이 곧 결론, 예: "A보다 B가 먼저다" 식 — 자료가 받쳐 주는 주장만)',
  definition: '"X란?", "X의 장점", "X의 단점", "어떤 경우에 유용할까?" 식의 짧은 라벨',
  'casual-question': '구어 질문형("주요 특징은?", "뭐가 달라졌나?" 식으로 짧게)',
  statement: '결론 문장형(gpters식): 소제목만 이어 읽어도 글 줄거리가 되도록, 그 절의 결론을 글의 종결 말투 그대로 완결 문장으로("~는 ~였어요", "~는 ~가 맡는다" 식, 30자 안팎, 마침표 없이). 숫자가 있는 절은 카드의 숫자를 소제목에 넣어도 된다. 소제목과 그 절 첫 문장이 같은 말을 되풀이하지 않게 첫 문장은 근거·장면부터 시작한다.',
};

/** 제목 스타일("X: Y 분석" 같은 보고서형 제목 금지). */
export type TitleStyle = 'plain' | 'question' | 'claim' | 'log' | 'result-comma';
export const TITLE_STYLES: TitleStyle[] = ['plain', 'question', 'claim', 'log', 'result-comma'];
export const TITLE_GUIDE: Record<TitleStyle, string> = {
  plain: '읽다가 든 생각이 담긴 자연스러운 평서형 한 줄(예: "~를 읽다가 ~가 눈에 걸린다" — "써 보니/설치해 보니/돌려 보니"처럼 직접 해 봤다는 뜻은 금지)',
  question: '독자가 궁금해할 질문형 한 줄',
  claim: '글의 결론·관점을 한 줄로 말하는 주장형',
  'result-comma': '결과 + 쉼표 + 반전 디테일(gpters식, 예: "사례 13개, 초안은 에이전트·승인은 사람" 꼴): 앞은 대상과 핵심 숫자, 뒤는 읽는 사람이 의외로 여길 한 가지를 명사구로 끝낸다("~합니다/~해요"로 끝내지 않는다, 숫자는 카드에 있는 것만).',
  log: '변화·기록형("~ 달라진 점", "v1.2 사양 변경 정리" 식으로 대상과 바뀐 핵심을 명사구로 담는다 — 읽기·따라가기 같은 행위나 "메모/후기"로 끝내지 않고, "~를 읽고", "~ 노트 정리"처럼 출처를 내세운 제목과 직접 해 봤다는 뜻은 금지)',
};

/** 전개 틀(사람 블로그 조사의 A~F). 한 페르소나가 둘을 갖고 글마다 번갈아 쓴다. */
export type Frame = 'practice' | 'claims' | 'argument' | 'progress' | 'review' | 'steps' | 'finding-log' | 'case-blocks';
export const FRAMES: Frame[] = ['practice', 'claims', 'argument', 'progress', 'review', 'steps', 'finding-log', 'case-blocks'];
export const FRAME_GUIDE: Record<Frame, string> = {
  practice:
    '입문 실습기형(조사 A): 가볍게 계기를 말하고(intro) → 이게 뭔지 구어로 풀고 → 설치·사용 흐름을 따라가고(명령은 원문 그대로) → 걸리는 점·한계는 따로 한 섹션(tradeoff)으로 짚고 → 읽고 느낀 점을 정리 의견(opinion)으로 쓴다. opinion이 마지막 섹션이고, 가볍게 다음에 읽어 볼 것은 그 opinion 섹션 끝에서 한두 문장으로 맺는다(별도 섹션으로 빼지 않는다).',
  claims:
    '주장 정리형(조사 B): 독자의 의문(intro) → "처음엔 이렇게 이해했는데 읽고 보니 관점이 바뀌었다"(자료로 설명되는 만큼만) → 소제목마다 주장 하나씩 근거와 함께 → 주장이 통하지 않는 조건·걸리는 점은 한 섹션(tradeoff) → 결론 한 줄 + 바로 할 일/하지 말 일을 정리 의견(opinion)으로 마지막에.',
  argument:
    '논증형(조사 C): 흔한 통념이나 기대로 시작해(intro) 긍정 → "하지만" 반전 → 상황별로 따져 보기(~할 경우) → 반대 입장도 한 번 인정하고 한계·걸리는 점을 한 섹션(tradeoff)으로 둔다("물론 ~는 아니다") → 짧은 결론을 정리 의견(opinion)으로 마지막에.',
  progress:
    '진행형 보고(조사 D): 독자 고민(intro) → 공감 → 결론부터 → 소제목 "질문 — 한 줄 주장" 형태로 왜/어떻게를 짧은 문답처럼 → 아직 걸리는 점·한계를 한 섹션(tradeoff)으로 → "나도 아직 읽는 중/한가운데"라는 진행형 상태의 요약 세 가지를 정리 의견(opinion)으로 마지막에 둔다.',
  review:
    '도구 소개·평가형(조사 E): 내가 겪은(읽다 걸린) 문제(intro) → 다룰 범위 한 줄 → "X란?" → 어떻게 동작하나 → 장점 → 단점·걸리는 점(tradeoff 섹션) → 어떤 경우에 쓸 만한가 → 평가 + 최종 판단은 읽는 사람 몫이라는 단서(페르소나 말투의 완결된 문장)를 정리 의견(opinion)으로 마지막에. 장단점 길이를 억지로 맞추지 않는다.',
  steps:
    '단계 기록형(조사 F): 한 줄 자기 규정과 짧은 배경(intro) → 1단계·2단계… 순서대로(원문의 명령·설정을 그대로, 절차를 따라가는 usage 섹션에만 "N단계:") → 막힐 만한 곳·제약은 "문제 1:" 식으로 따로 묶어 한 섹션(tradeoff)으로 → 결론 2가지 + 한 문장 일반화 + 기준이 된 문서·버전을 정리 의견(opinion)으로 마지막에.',
  'finding-log':
    '발견 기록형(gpters 조사 G): 결론부터 한 줄 + 왜 이 자료를 골랐나(자료에서 든 의문, intro) → 자료가 무엇을 어떤 조건으로 비교·측정했나 → "숫자로 보면"(카드의 수치만, 수치마다 누가 잰 값인지·조건을 붙인다) → 의외였던 점 하나 → 이 자료로 말할 수 없는 것·한계(tradeoff 섹션) → 그래서 내 판단(opinion, 마지막). 섹션 길이는 발견이 있는 곳만 길게.',
  'case-blocks':
    '사례 묶음형(gpters 조사 H): 결론부터(사례들의 공통점 한 줄, intro) → 자료 범위(몇 건·언제 기준) → 원칙 하나당 한 섹션, 각 섹션 안을 "자료에선 이렇게 한다(카드 근거) → 처음엔 이렇게 이해했는데 → 우리 같은 상황이라면" 세 박자로 쓴다(라벨·글머리표 없이 문장으로) → 사례들이 말해 주지 않는 것·적용이 걸리는 곳은 한 섹션(tradeoff) → 마지막에 원칙들을 한 문장씩 다시 묶고 가장 먼저 해 볼 것 하나를 정리 의견(opinion)으로.',
};

/** 마무리 방식. */
export type ClosingStyle = 'next-post' | 'action-list' | 'generalization' | 'status' | 'question' | 'limits-recheck';
export const CLOSING_STYLES: ClosingStyle[] = ['next-post', 'action-list', 'generalization', 'status', 'question', 'limits-recheck'];
export const CLOSING_GUIDE: Record<ClosingStyle, string> = {
  'next-post': '가볍게 다음에 읽어 볼 것을 예고하며 끝낸다(새 사실 없이, "다음엔 ~도 읽어 볼까 한다" 수준).',
  'action-list': '독자가 바로 할 일을 문장으로 두세 가지 나열하고 끝낸다(첫째/둘째 표기 없이 자연스럽게, 근거는 카드 범위 안).',
  generalization: '한 문장으로 일반화·정리하고 끝낸다(새 사실·수치 금지, 평가 뒤에 최종 판단은 독자가 직접 확인해서 내리라는 단서를 페르소나 말투의 완결된 한 문장으로 덧붙인다. 연결어미(해서·하고 등)로 끊긴 조각이 아니라 서술어까지 끝맺는다).',
  status: '아직 확인하지 못한 것·읽는 중인 상태로 끝낸다("아직 ~는 모르겠다" — 진행형 솔직함).',
  'limits-recheck': '한계 → 직접 확인하는 순서로 끝낸다(gpters식): 이 자료가 말해 주지 않는 것(표본·측정 주체·버전·기간)을 한두 문장으로 솔직히 적고 → 읽는 사람이 직접 확인해 보려면 무엇부터 볼지 두세 가지를 "먼저 ~, 그다음 ~" 문장으로(번호·글머리표 없이, 카드 범위 안).',
  question: '이 글 주제에 대한 구체적인 질문 하나로 끝낸다("여러분은 어떻게 생각하세요?" 같은 일반 질문 금지, 독자 상황을 묻는 한 줄).',
};

/**
 * 글쓴이 페르소나(gpters 조사): 사람 블로그는 "누가·왜 쓰는지"가 글마다 같은 결로 드러난다.
 * 지어낸 경험이 아니라 "읽는 사람으로서의 관심·버릇"만 담는다(정확성 규칙은 항상 우선).
 */
export interface WriterPersona {
  /** 글쓴이 한 줄 정체(직업·입장 — 이 관점에서 자료를 읽는다) */
  identity: string;
  /** 이 사람이 블로그 글을 쓰는 이유(무엇이 궁금해서 읽고 정리하나) */
  motive: string;
  /** 자료에서 먼저 찾는 것·반복해서 쓰는 핵심어/비유(1~2개) */
  lens: string;
  /** 숫자·수치를 다루는 버릇(카드에 있는 숫자만 — 어떻게 붙이고 단서를 다나) */
  numbers: string;
  /** 한계·불확실성을 적는 버릇 */
  honesty: string;
  /** 독자를 부르는 방식 */
  reader: string;
  /** 피하는 것(이 사람답지 않은 글버릇) */
  avoid: string;
}
const WRITER_KEYS: (keyof WriterPersona)[] = ['identity', 'motive', 'lens', 'numbers', 'honesty', 'reader', 'avoid'];

export interface BlogStyle {
  register: Register;
  /** 글 안에서 반복되는 말버릇 2~3개(연결어·표지) */
  tics: string[];
  emoji: EmojiLevel;
  laughter: LaughterLevel;
  intro: IntroStyle;
  headingStyle: HeadingStyle;
  titleStyle: TitleStyle;
  /** 전개 틀 2개 — 글마다 하나를 고른다(같은 틀 반복 방지) */
  frames: Frame[];
  /** 의견 표지 2~3개("제가 이해한 흐름은", "솔직히" …) */
  opinionMarkers: string[];
  closing: ClosingStyle;
  /** 그 페르소나 고유의 덧붙임(선택) */
  extra?: string;
  /** true면 명령·코드 이름을 문장 속 `백틱`으로 감싸는 것을 허용한다(goodfriends 본문은 평문이라 백틱이 그대로 보이지만 개발 블로그에선 자연스럽다). */
  inlineCode?: boolean;
  /** 글쓴이 페르소나(선택, 있으면 문체 블록 앞에 붙는다) */
  writer?: WriterPersona;
}

/** 페르소나 id 10명 — 모두 프로필이 있어야 한다(테스트로 고정). */
export const PERSONA_IDS = [
  'gf-qna', 'gf-idea', 'gf-free', 'gf-frontier', 'gf-local', 'gf-agents', 'gf-aiservice', 'gf-coding', 'gf-automation', 'gf-creative',
] as const;

/** 프로필 한 건 검증. 문제 목록(비면 통과). */
export function validateBlogStyle(s: any): string[] {
  const out: string[] = [];
  if (!s || typeof s !== 'object') return ['프로필이 객체가 아니다'];
  const inSet = (v: unknown, set: readonly string[]) => typeof v === 'string' && set.includes(v);
  if (!inSet(s.register, REGISTERS)) out.push('register');
  if (!Array.isArray(s.tics) || s.tics.length < 2 || s.tics.length > 3 || s.tics.some((t: unknown) => typeof t !== 'string' || !t.trim())) out.push('tics(2~3개)');
  if (!inSet(s.emoji, EMOJI_LEVELS)) out.push('emoji');
  if (!inSet(s.laughter, LAUGHTER_LEVELS)) out.push('laughter');
  if (!inSet(s.intro, INTRO_STYLES)) out.push('intro');
  if (!inSet(s.headingStyle, HEADING_STYLES)) out.push('headingStyle');
  if (!inSet(s.titleStyle, TITLE_STYLES)) out.push('titleStyle');
  if (!Array.isArray(s.frames) || s.frames.length < 2 || new Set(s.frames).size !== s.frames.length || s.frames.some((f: unknown) => !inSet(f, FRAMES))) out.push('frames(서로 다른 2개 이상)');
  if (!Array.isArray(s.opinionMarkers) || s.opinionMarkers.length < 2 || s.opinionMarkers.length > 3 || s.opinionMarkers.some((t: unknown) => typeof t !== 'string' || !t.trim())) out.push('opinionMarkers(2~3개)');
  if (!inSet(s.closing, CLOSING_STYLES)) out.push('closing');
  if (s.extra !== undefined && typeof s.extra !== 'string') out.push('extra');
  if (s.inlineCode !== undefined && typeof s.inlineCode !== 'boolean') out.push('inlineCode');
  if (s.writer !== undefined) {
    const w = s.writer;
    if (!w || typeof w !== 'object' || WRITER_KEYS.some((k) => typeof w[k] !== 'string' || !w[k].trim() || w[k].length > 200)) out.push('writer(7개 항목, 각 200자 이하)');
  }
  return out;
}

/** 프로필이 없는 페르소나(테스트용·신규 계정)의 기본 문체: 담백한 합니다체, 계기 도입, 도구 소개형. */
export const DEFAULT_BLOG_STYLE: BlogStyle = {
  register: 'hapsyo',
  tics: ['다만', '정확히는'],
  emoji: 'none',
  laughter: 'none',
  intro: 'trigger',
  headingStyle: 'claim',
  titleStyle: 'plain',
  frames: ['review', 'claims'],
  opinionMarkers: ['제가 이해한 흐름은', '솔직히'],
  closing: 'generalization',
};

let cache: Record<string, BlogStyle> | null = null;

export function loadBlogStyles(filePath = STYLES_PATH): Record<string, BlogStyle> {
  if (filePath === STYLES_PATH && cache) return cache;
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, unknown>;
  const out: Record<string, BlogStyle> = {};
  for (const [id, raw] of Object.entries(data)) {
    const problems = validateBlogStyle(raw);
    if (problems.length > 0) throw new Error(`blog-styles.json: ${id} 프로필 오류 — ${problems.join(', ')}`);
    out[id] = raw as BlogStyle;
  }
  if (filePath === STYLES_PATH) cache = out;
  return out;
}

/** 페르소나 id의 문체 프로필(없으면 기본 문체). */
export function getBlogStyle(personaId: string): BlogStyle {
  return loadBlogStyles()[personaId] ?? DEFAULT_BLOG_STYLE;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 글(주제)마다 프로필의 틀 중 하나를 결정적으로 고른다. avoid(최근에 쓴 틀)가 있으면 그것을 피한다. */
export function pickFrame(style: BlogStyle, seed: string, avoid?: Frame): Frame {
  const choices = style.frames.filter((f) => f !== avoid);
  const pool = choices.length > 0 ? choices : style.frames;
  return pool[hash(seed) % pool.length];
}

/**
 * 위의 페르소나 지침(systemPrompt)에 이모지·ㅋㅋ·번호 목록·글머리표·볼드·백틱 같은 서식 습관이 있어도
 * 블로그 글에서는 이 문체 블록과 작성 규칙이 우선한다(한 프롬프트 안에서 지시가 충돌하지 않게 우선순위를 못박는다).
 */
export const FORMAT_PRECEDENCE =
  '- [서식 우선순위] 위 페르소나 지침에 이모지·ㅋㅋ·번호 목록·글머리표·볼드·백틱 같은 서식 습관이 있어도, 이 블로그 글에서는 이 문체 블록과 작성 규칙이 우선합니다. 번호·글머리표로 나열할 내용은 "먼저/그다음" 같은 문장으로 풀어 쓰세요.';

/** 페르소나 지침(DB 사본 포함)에 음슴체(~함/~임) 말투 언급이 남아 있어도 위 종결 말투가 우선한다. */
export const REGISTER_PRECEDENCE =
  '- [말투 우선순위] 위 페르소나 지침에 "~함/~임" 같은 음슴체나 다른 종결 말투 언급이 있어도, 이 블로그 글의 종결 말투는 위 "종결 말투" 한 가지입니다. 음슴체("~함/~임/~됨/~있음/~인 듯")로 끝내지 마세요.';

/** 개요·본문 프롬프트에 넣는 "이 페르소나의 블로그 문체" 블록. */
export function renderWriterBlock(w: WriterPersona): string {
  return `[글쓴이 페르소나 — 이 관점과 버릇으로 씁니다(정확성 규칙이 항상 우선, 경험을 지어내지 않음)]
- 나는: ${w.identity}
- 쓰는 이유: ${w.motive}
- 자료에서 먼저 보는 것: ${w.lens}
- 숫자를 다루는 버릇: ${w.numbers}
- 한계를 적는 버릇: ${w.honesty}
- 독자를 대하는 방식: ${w.reader}
- 하지 않는 것: ${w.avoid}
`;
}

export function renderStyleBlock(style: BlogStyle, frame: Frame): string {
  const emoji = style.emoji === 'none' ? '이모지는 쓰지 않습니다.' : `이모지는 글 전체에서 ${EMOJI_MAX[style.emoji]}개 이하로만 씁니다.`;
  const laughter = style.laughter === 'none' ? 'ㅋㅋ·ㅎㅎ 같은 자모는 쓰지 않습니다.' : `ㅋㅋ·ㅎㅎ는 글 전체에서 ${LAUGHTER_MAX[style.laughter]}번 이하로만 씁니다.`;
  return `${style.writer ? renderWriterBlock(style.writer) : ''}[이 글의 문체 — 당신의 블로그 말투]
- 종결 말투: ${REGISTER_LABEL[style.register]}. 글 전체 모든 문장을 이 한 가지로 일관하세요(섞지 마세요): ${REGISTER_BAN[style.register]}.
- 말버릇(글 안에서 두세 번 자연스럽게): ${style.tics.map((t) => `"${t}"`).join(', ')}
- ${emoji} ${laughter}
- 의견 표지(의견·해석 문장 앞에): ${style.opinionMarkers.map((t) => `"${t}"`).join(', ')}
- 도입: ${INTRO_GUIDE[style.intro]}
- 소제목: ${HEADING_GUIDE[style.headingStyle]}
- 제목: ${TITLE_GUIDE[style.titleStyle]}
- 전개 틀: ${FRAME_GUIDE[frame]}
- 마무리: ${CLOSING_GUIDE[style.closing]}${style.extra ? `\n- 덧붙임: ${style.extra}` : ''}
${FORMAT_PRECEDENCE}
${REGISTER_PRECEDENCE}${style.inlineCode ? '\n- 명령·코드 이름은 문장 속에서 `백틱`으로 감싸도 됩니다(블록·줄 전체 코드는 `$ 명령` 줄 규칙).' : ''}`;
}
