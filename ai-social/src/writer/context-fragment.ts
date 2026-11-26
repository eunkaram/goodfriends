/**
 * ai-social-context-fragment: 본문에 남은 "맥락 조각" 기계 검출(순수 함수, LLM 없음).
 *  (1) 산문 속 명령 조각 — 문장 전체가 셸 명령이고 한국어 서술이 없는 문장(검수 수정이 명령 줄의 `$ `를 떼고 산문으로 되돌린 것 등)
 *  (2) 전제 잃은 대조 문장 — "전용 추론 GPU에서는 <문제>를 피할 수 있습니다"인데 <문제>가 같은 절 앞에 없음
 *  (3) 지시 대상 잃은 문장 — "같은 프롬프트에서"인데 입력 초안에선 앞에 있던 예시 문장이 병합·이동으로 이 절에서 사라짐
 * 적용(삭제·보충·이음)은 verify.ts가 한다.
 */
import type { Draft, DraftSentence } from './write-types.js';

const MARK_RE = /\[(?:F|S)\d+\]/g;
const wsNorm = (s: string): string => s.normalize('NFC').replace(MARK_RE, '').replace(/\s+/g, ' ').trim();

// ── (1) 명령 조각 ───────────────────────────────────────────────────

const CMD_HEAD = /^(?:sudo\s+)?(?:python3?\s+-m\s+pip|pip3?|pipx|uv|npm|npx|pnpm|yarn|docker|git|curl|wget|brew|cargo|conda|ollama|vllm|make)\s+(\S.*)$/;
/** 명령 머리 다음 토큰: 하위 명령이거나 플래그(영어 산문 "docker is great"를 명령으로 오인하지 않게) */
const SUBCMD = /^(?:install|uninstall|add|remove|run|pull|push|build|clone|serve|start|stop|up|down|exec|compose|pip|tool|sync|init|create|update|upgrade|download|login|list|-{1,2}[A-Za-z])/;

const EN_PROSE_WORDS = new Set(['the', 'a', 'an', 'into', 'to', 'of', 'for', 'and', 'or', 'is', 'are', 'was', 'with', 'in', 'on', 'your', 'this', 'that', 'it', 'you', 'then', 'from', 'by', 'will', 'can', 'should']);

/** 문장 전체가 셸 명령(한국어 서술 없음)이면 정규화한 명령 문자열(`$ ` 접두·마침표·백틱·근거 표식 제거), 아니면 null. */
export function commandFragmentOf(text: string): string | null {
  let t = text.replace(MARK_RE, '').replace(/`/g, '').replace(/\s+/g, ' ').trim().replace(/^\$\s+/, '');
  if (/[가-힣]/.test(t)) return null;
  t = t.replace(/(?<=[^\s.])\.$/, '');
  const m = CMD_HEAD.exec(t);
  if (!m) return null;
  const first = m[1].split(' ')[0];
  if (!SUBCMD.test(first)) return null;
  // 영어 산문("git clone the repository into the target directory")은 명령이 아니다: 따옴표 밖에 관사·전치사·접속사·be동사 단어가 섞였으면 제외
  const outside = m[1].replace(/"[^"]*"|'[^']*'/g, ' ');
  if (outside.split(/\s+/).some((w) => EN_PROSE_WORDS.has(w.toLowerCase()))) return null;
  return t;
}

export interface CommandFragmentFix {
  before: string;
  /** code: `$ 명령` 코드 줄로 분리, removed: 삭제 */
  action: 'code' | 'removed';
  after?: string;
  reason: string;
}

/**
 * 산문 속 명령 조각을 찾아 처리한다(draft 제자리 수정).
 *  - 같은 절에 같은 명령(또는 그 명령을 포함하는 더 긴 명령)이 이미 코드 줄이면 삭제
 *  - 아니면 verify(cmd, sentence, sectionIndex)가 true일 때(근거 원문의 명령과 글자 그대로 같을 때) 앞·뒤 산문과 분리한 `$ 명령` 코드 줄로
 *  - 근거 원문에 없는 명령이면 삭제(출처 없는 명령 줄을 새로 만들지 않는다)
 * 절에 문장이 이것뿐이면 건드리지 않는다.
 */
export function splitCommandFragments(draft: Draft, verify: (cmd: string, sentence: DraftSentence, s: number) => boolean): CommandFragmentFix[] {
  const fixes: CommandFragmentFix[] = [];
  draft.sections.forEach((sec, s) => {
    const codeCmds = sec.paragraphs.flat().filter((x) => x.code).map((x) => wsNorm(x.text).replace(/^\$\s+/, ''));
    const out: DraftSentence[][] = [];
    for (const para of sec.paragraphs) {
      let cur: DraftSentence[] = [];
      const flush = () => { if (cur.length) { out.push(cur); cur = []; } };
      for (const x of para) {
        const cmd = x.code ? null : commandFragmentOf(x.text);
        // 절에 산문이 그 조각 하나뿐이어도 처리한다: 코드 줄로 분리되면 코드 줄만 남는 절, 삭제되면 빈 절이 되어 호출부(verify)가 빈 절을 걷고
        // 남은 섹션 수 하한(MIN_SECTIONS_AFTER_REPAIR)을 기존 gated 규칙으로 확인한다
        if (!cmd) { cur.push(x); continue; }
        const n = wsNorm(cmd);
        if (codeCmds.some((c) => c === n || c.includes(n))) {
          fixes.push({ before: x.text, action: 'removed', reason: '같은 명령이 이미 코드 줄로 있음' });
        } else if (verify(cmd, x, s)) {
          flush();
          const code: DraftSentence = { text: `$ ${cmd}`, cardIds: [...x.cardIds], ...(x.srcIds?.length ? { srcIds: [...x.srcIds] } : {}), code: true };
          out.push([code]);
          codeCmds.push(n);
          fixes.push({ before: x.text, action: 'code', after: code.text, reason: '산문 속 명령 조각을 코드 줄로 분리' });
        } else {
          fixes.push({ before: x.text, action: 'removed', reason: '산문 속 명령 조각이 근거 원문의 명령과 글자 그대로 같지 않아 삭제' });
        }
      }
      flush();
    }
    sec.paragraphs = out;
  });
  return fixes;
}

// ── 키워드 대조 ─────────────────────────────────────────────────────

const DEICTIC = new Set(['이러한', '이런', '이', '그', '그러한', '그런', '해당', '같은', '위', '앞']);
const JOSA_RE = /(?:으로|에서|에게|에는|이라|라고|에|을|를|은|는|이|가|의|와|과|도|로|만)$/;

function keyWords(text: string): string[] {
  const out = new Set<string>();
  for (const w of text.replace(MARK_RE, '').match(/[A-Za-z][A-Za-z0-9._-]*|[가-힣]+/g) ?? []) {
    if (/^[A-Za-z]/.test(w)) { if (w.length >= 3) out.add(w.toLowerCase()); continue; }
    const stem = w.replace(JOSA_RE, '');
    if (stem.length >= 2 && !DEICTIC.has(stem)) out.add(stem);
  }
  return [...out];
}

/** 단어가 글에 있나: 4자 이상은 앞 3글자, 그 아래는 전체 일치(조사·어미 차이 허용). */
function wordIn(word: string, hay: string): boolean {
  const h = hay.toLowerCase();
  return h.includes(/^[a-z]/.test(word) || word.length < 4 ? word : word.slice(0, 3));
}

/** 같은 절에서 문장 (p,q) 앞의 글: 소제목 + 앞 문장들(코드 줄 제외). */
export function earlierTextOf(sec: Draft['sections'][number], p: number, q: number): string {
  const parts: string[] = [sec.heading ?? ''];
  sec.paragraphs.forEach((para, pi) => para.forEach((x, qi) => { if ((pi < p || (pi === p && qi < q)) && !x.code) parts.push(x.text.replace(MARK_RE, '')); }));
  return parts.join(' ');
}

// ── (2) 전제 잃은 대조 문장 ─────────────────────────────────────────

const SCOPE_AVOID_RE = /^(?:전용|단독|별도|독립)\s?[^.,]{0,24}?에서는\s+(.+?)\s*(?:을|를)\s*(?:피할\s*수|피하|피해|회피할\s*수|방지할\s*수|겪지\s*않|막을\s*수)/;

/**
 * "전용 X에서는 <대상>을 피할 수 있다" 꼴인데 <대상>의 핵심어가 같은 절 앞 글에 2개 미만으로만 있으면(전제 문장 없음) 그 절 안 위치를 모은다.
 * 정상 문장(앞 문장이 같은 대상을 이미 말함)은 걸리지 않는다.
 */
export function findPremiseLost(draft: Draft): { s: number; p: number; q: number; clause: string }[] {
  const out: { s: number; p: number; q: number; clause: string }[] = [];
  draft.sections.forEach((sec, s) => sec.paragraphs.forEach((para, p) => para.forEach((x, q) => {
    if (x.code) return;
    const m = SCOPE_AVOID_RE.exec(x.text.replace(MARK_RE, '').trim());
    if (!m) return;
    const words = keyWords(m[1]);
    if (words.length === 0) return;
    // 전제가 앞 절(소제목으로 나뉜 앞 절들)에 있어도 전제는 있는 것이다
    const prior = draft.sections.slice(0, s).map((ps) => [ps.heading ?? '', ...ps.paragraphs.flat().filter((y) => !y.code).map((y) => y.text.replace(MARK_RE, ''))].join(' ')).join(' ');
    const earlier = `${prior} ${earlierTextOf(sec, p, q)}`;
    const found = words.filter((w) => wordIn(w, earlier)).length;
    // 정상 전제 문장도 대상 설명어를 다 되풀이하지는 않으므로 2개(대상 구가 짧으면 전부) 이상 앞에 있으면 전제가 있는 것으로 본다
    if (found < Math.min(2, words.length)) out.push({ s, p, q, clause: m[1] });
  })));
  return out;
}

// ── (3) 지시 대상 잃은 문장 ─────────────────────────────────────────

const SAME_REF_RE = /같은\s+((?:시스템\s)?프롬프트|입력|요청|예시|예제|워크로드|질문|접두어)/g;
const REF_EN: Record<string, string> = { 프롬프트: 'prompt', 입력: 'input', 요청: 'request', 예시: 'example', 예제: 'example', 질문: 'question', 접두어: 'prefix' };

function mentions(hay: string, noun: string): boolean {
  const h = hay.toLowerCase();
  const base = noun.replace(/^시스템\s/, '');
  return h.includes(base) || (!!REF_EN[base] && h.includes(REF_EN[base]));
}

/** 문장에 "같은 <명사>"가 있으면 그 명사들(예: 프롬프트). */
export function sameRefNouns(text: string): string[] {
  return [...text.replace(MARK_RE, '').matchAll(SAME_REF_RE)].map((m) => m[1]);
}

export interface LostReferent { s: number; p: number; q: number; noun: string; antecedent: string }

/**
 * 입력 초안(before)에선 같은 절 앞 문장에 있던 명사("40 토큰 시스템 프롬프트")가 최종 초안(after)의 같은 문장 앞에는 없을 때(병합·이동이 옮김)
 * "같은 <명사>"로 그것을 가리키는 문장을 모은다. before에서 같은 문장을 못 찾으면(수정된 문장) 판단하지 않는다.
 */
export function findLostReferents(before: Draft, after: Draft): LostReferent[] {
  const out: LostReferent[] = [];
  const locate = (d: Draft, text: string) => {
    const key = wsNorm(text);
    for (let s = 0; s < d.sections.length; s++) for (let p = 0; p < d.sections[s].paragraphs.length; p++) for (let q = 0; q < d.sections[s].paragraphs[p].length; q++) {
      if (!d.sections[s].paragraphs[p][q].code && wsNorm(d.sections[s].paragraphs[p][q].text) === key) return { s, p, q };
    }
    return null;
  };
  after.sections.forEach((sec, s) => sec.paragraphs.forEach((para, p) => para.forEach((x, q) => {
    if (x.code) return;
    const nouns = sameRefNouns(x.text);
    if (nouns.length === 0) return;
    const at = locate(before, x.text);
    if (!at) return;
    const bsec = before.sections[at.s];
    const earlierBefore = earlierTextOf(bsec, at.p, at.q);
    // 앞 절들까지 확인한다: 예시가 앞 절로 옮겨졌어도 글 앞부분에 있으면 잃은 것이 아니다(바로 앞 절이 아닌 먼 절이면 "같은 X"가 가리키기 어렵지만
    // 이음(LLM 재작성)으로 문장을 바꾸는 것보다 기존 문장을 유지하는 쪽을 기본으로 한다 — 글에서 아예 사라진 경우만 이음 대상)
    const priorAfter = after.sections.slice(0, s).map((ps) => [ps.heading ?? '', ...ps.paragraphs.flat().filter((y) => !y.code).map((y) => y.text.replace(MARK_RE, ''))].join(' ')).join(' ');
    const earlierAfter = `${priorAfter} ${earlierTextOf(sec, p, q)}`;
    for (const noun of nouns) {
      if (mentions(earlierBefore, noun) && !mentions(earlierAfter, noun)) {
        const flat = bsec.paragraphs.flat();
        const upto = flat.indexOf(bsec.paragraphs[at.p][at.q]);
        const ante = flat.slice(0, upto).find((y) => !y.code && mentions(y.text, noun));
        out.push({ s, p, q, noun, antecedent: ante?.text.replace(MARK_RE, '').trim() ?? '' });
        break;
      }
    }
  })));
  return out;
}

/** 이어 쓴 문단 안에서 "같은 <명사>"가 앞(priorText + 같은 문단 앞 문장)에 그 명사 없이 남았나. */
export function referentUnresolved(sentences: string[], priorText: string): boolean {
  let acc = priorText;
  for (const t of sentences) {
    // 같은 문장 안에서 "같은 X"보다 앞에 X를 밝혔으면 해결된 것
    const plain = t.replace(MARK_RE, '');
    for (const m of plain.matchAll(SAME_REF_RE)) {
      if (!mentions(`${acc} ${plain.slice(0, m.index)}`, m[1])) return true;
    }
    acc += ` ${t}`;
  }
  return false;
}
