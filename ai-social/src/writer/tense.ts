import type { Draft } from './write-types.js';

/**
 * 시점 왜곡 검출: 원문은 "이전(예전) 값"을 말하는데 문장은 과거 표지 없이 현재·새 동작처럼 쓴 경우.
 * (예: 원문 "이전 기본값 0.92" → "기본값 0.92로 설정해 … 여유 공간을 남겼습니다")
 */

/** 문장 쪽 과거·변화 표지: 있으면 시점이 구분된 문장으로 본다. */
const SENTENCE_TIME_MARK_RE =
  /(?:이전|기존|예전|종전|원래|과거|예전에는|처음에는|그동안|이었|였던|였습니다|했었|었던|던\s|변경|바뀌|바뀐|바꿔|바꿨|대신|달라|늘어|늘었|줄어|줄었|증가|감소|올라|올렸|내려|내렸|상향|하향|제거|교체|전환|→|\d\S*에서\s*\S*\d)/;

const UNIT_RE = '%|초|ms|s|분|토큰|tokens?|GB|MB|KB|TB|GiB|MiB|배|개|바이트|bytes?';
const NUM_UNIT_RE = new RegExp(`\\d+(?:\\.\\d+)*(?:\\s?(?:${UNIT_RE})(?![A-Za-z]))?`, 'gi');

/** 수치 토큰을 숫자+단위(공백 제거·소문자)로 정규화한다. 단위 없음도 하나의 단위("")로 취급해 "0.92초"와 "0.92"는 다른 값이다. */
function normNumUnit(raw: string): string {
  const m = /^(\d+(?:\.\d+)*)\s*(.*)$/.exec(raw.trim());
  return m ? `${m[1]}${m[2].toLowerCase()}` : raw;
}

/** 텍스트 속 모든 수치 토큰(단위 포함 정규화) — 한 자리 정수는 잡음이 많아 단위 없으면 제외. */
function numsWithUnit(text: string, keepSmall = false): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NUM_UNIT_RE)) {
    const n = normNumUnit(m[0]);
    if (!keepSmall && /^\d$/.test(n)) continue;
    out.push(n);
  }
  return [...new Set(out)];
}

/** 문장 속 수치 토큰(소수·퍼센트·단위 포함). 한 자리 정수는 잡음이 많아 제외. */
function numberTokens(text: string): string[] {
  return numsWithUnit(text);
}

const DEFAULT_CTX_RE = /기본값|기본으로|기본\s*설정|디폴트|default/i;
/** 사용자가 직접 지정하는 문맥(기본값 역할이 아님) */
const USER_SET_CTX_RE = /명시|직접|지정하면|지정한|설정하면|설정할\s*경우|설정한\s*경우|override|explicit/i;

/** 문장에서 그 수치가 "기본값"으로 쓰였나: 수치 앞뒤 25자 안에 기본값 표지가 있고 사용자 지정 문맥이 없을 때만. */
function usedAsDefault(sentence: string, token: string): boolean {
  for (const m of sentence.matchAll(NUM_UNIT_RE)) {
    if (normNumUnit(m[0]) !== token) continue;
    const i = m.index ?? 0;
    const win = sentence.slice(Math.max(0, i - 25), i + m[0].length + 25);
    if (DEFAULT_CTX_RE.test(win) && !USER_SET_CTX_RE.test(win)) return true;
  }
  return false;
}

/** note가 "이전/기존/예전/원래 + (기본)값·설정·수치" 구조로 값 하나를 가리키면 그 값 뒤 구간. "기존 문서가 …"류 담화 지시는 매치되지 않는다. */
const NOTE_PAST_VALUE_RE = /(?:이전|기존|예전|원래|종전)\s*(?:의\s*)?(?:기본\s*값|설정\s*값|설정|값|수치|한도|크기)\s*(?:은|는|이|가|을|를|:)?\s*([^;\n]{0,24})/g;

/** 원문 quote에서 이전 상태를 나타내는 구문. 단순 과거형 조건문("If … was set to …")은 포함하지 않는다. */
const QUOTE_PAST_RE = /previously|formerly|used to|old default|(?:the )?previous default|before (?:this release|v?\d[\d.]*)|had been|\bwas\b[^;\n]{0,40}\bby default|\bwere\b[^;\n]{0,40}\bby default/i;

/**
 * note의 "이전 값" 구조에서 신호어 바로 뒤 **첫 수치**가 문장 수치와 같으면 신호 문자열.
 * 그 수치가 "→ X"·"X으로 변경"처럼 새 값 표지에 걸리면 이전 값이 아니다("기존 기본값 1.0과 달리 0.92로 설정"은 1.0이 이전 값).
 */
function notePastValue(note: string, nums: string[]): string | null {
  for (const m of note.matchAll(NOTE_PAST_VALUE_RE)) {
    const tail = m[1] ?? '';
    const fm = new RegExp(NUM_UNIT_RE.source, 'i').exec(tail);
    if (!fm) continue;
    const after = tail.slice(fm.index + fm[0].length, fm.index + fm[0].length + 14);
    const before = tail.slice(Math.max(0, fm.index - 3), fm.index);
    if (/^\s*(?:으로|로)\s*(?:변경|바뀌|바뀐|교체|상향|하향)/.test(after) || /→\s*$/.test(before)) continue;
    if (nums.includes(normNumUnit(fm[0]))) return m[0].trim().slice(0, 30);
  }
  return null;
}

/** quote에서 이전 상태 구문이 문장 수치와 같은 절에 있고, 그 설정의 다른 새 값이 (다른 절·"now" 뒤·추가 근거)에 있으면 신호. */
function quotePastValue(quote: string, nums: string[], extra: string[]): string | null {
  const clauses = quote.split(/\.(?:\s|$)|[;\n]/).map((c) => c.trim()).filter(Boolean);
  for (let i = 0; i < clauses.length; i++) {
    const c = clauses[i];
    const pm = QUOTE_PAST_RE.exec(c);
    if (!pm || !numsWithUnit(c).some((n) => nums.includes(n))) continue;
    // 같은 절에서 이전 구문 뒤 "now/→/instead/changed to/but" 이후의 새 값
    const afterNew = /(?:\bnow\b|→|\binstead\b|changed to|\bbut\b)(.*)$/i.exec(c.slice(pm.index + pm[0].length));
    const others = [...(afterNew ? [afterNew[0]] : []), ...clauses.filter((_, j) => j !== i), ...extra];
    const hasNew = others.some((t) => /default|기본|\bnow\b|→|instead|changed|\bto\b/i.test(t) && numsWithUnit(t, true).some((x) => !nums.includes(x)));
    if (hasNew) return pm[0];
  }
  return null;
}

/**
 * 리뷰어 note·quote가 "그 수치는 이전 값"이라는 구조로 말하는데 문장은 과거·변화 표지 없이 서술하면 사유를 돌려준다. 아니면 null.
 * extraEvidence: 같은 문장 근거 카드의 다른 원문(새 값 확인용, 선택).
 */
export function tenseDistortReason(sentence: string, note?: string, quote?: string, extraEvidence: string[] = []): string | null {
  if (SENTENCE_TIME_MARK_RE.test(sentence)) return null;
  // 문장에서 기본값으로 쓰인 수치만 대상(명시 설정값·시간·크기 등은 제외)
  const nums = numberTokens(sentence).filter((n) => usedAsDefault(sentence, n));
  if (nums.length === 0) return null;
  const noteHit = notePastValue(note ?? '', nums);
  const hit = noteHit ?? quotePastValue(quote ?? '', nums, extraEvidence);
  if (!hit) return null;
  // 출처 구분: note 유래는 리뷰어 메모, quote 유래는 원문 구절
  const from = noteHit ? `리뷰어 메모는 "${hit}"처럼` : `원문 구절은 "${hit}"처럼`;
  return `${TENSE_REASON_PREFIX} — ${from} 그 값이 이전 값이라고 말하는데 문장은 과거 표지 없이 현재·새 동작처럼 썼다. "이전에는 ~였습니다"처럼 시점을 밝히거나, 근거 없으면 삭제`;
}

/** 시점 왜곡 사유 접두(고쳐 쓰기 프롬프트의 "시점 왜곡"과 맞춘다). */
export const TENSE_REASON_PREFIX = '리뷰어: distorted(시점 왜곡)';

/** 리뷰어가 distorted로 판정한 note가 시점(이전 값을 현재로 씀)을 가리키면 true: '시점' 또는 '이전/기존 (기본)값' 뒤에 수치가 이어질 때만. */
export function isTenseNote(note?: string): boolean {
  if (!note) return false;
  if (/시점/.test(note)) return true;
  return /(?:이전|기존|예전|원래|종전)\s*(?:의\s*)?(?:기본\s*값|설정\s*값|값|수치)\s*(?:은|는|이|가|을|를|:)?\s*[^;\n\d]{0,4}\d/.test(note);
}

// ── 같은 설정 이름의 서로 다른 현재형 기본값 ────────────────

const SETTING_NAME_RE = /(--[a-z][\w-]*|\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b)/g;
const DEFAULT_VALUE_RE = new RegExp(
  `기본값(?:이|은|는|을|를)?\\s*(?:\\S+에서\\s*)?(-?\\d+(?:\\.\\d+)?(?:\\s?(?:${UNIT_RE})(?![A-Za-z]))?|[A-Za-z_][\\w.-]+)\\s*(?:으로|로|입니다|이다|이며|이고|$|[\\s.,])`,
  'i'
);

const normName = (n: string) => n.replace(/^-+/, '').replace(/-/g, '_').toLowerCase();
/** 숫자는 단위까지 붙여 정규화("0.92초"≠"0.92"), 그 밖은 소문자. */
const normValue = (v: string) => {
  const m = /^(-?\d+(?:\.\d+)?)\s*(.*)$/.exec(v);
  return m ? `${Number(m[1])}${m[2].toLowerCase()}` : v.toLowerCase();
};
/** 근거 절에 (설정) 값이 그 단위까지 같게 나오나. 숫자는 이웃 숫자에 붙은 부분 문자열("1"∈"16")과 단위 다른 값을 걸러낸다. */
function clauseHasValue(clause: string, value: string): boolean {
  const m = /^(-?\d+(?:\.\d+)?)(.*)$/.exec(value);
  if (!m) return clause.toLowerCase().includes(value);
  const unit = m[2];
  const found = [...clause.matchAll(new RegExp(`(?<![\\d.])${m[1].replace('.', '\\.')}(?!\\d)(?:\\s?(${UNIT_RE})(?![A-Za-z]))?`, 'gi'))];
  return found.some((f) => (f[1] ?? '').toLowerCase() === unit);
}

interface DefaultClaim {
  name: string;
  value: string;
}

/**
 * 문장에서 "<설정이름> 기본값 X" 현재형 주장을 뽑는다(X는 숫자·true/false·이름 토큰). 변경 서술("X에서 Y로 변경")은 현재 값 Y의 주장이므로 포함하고,
 * 이전·기존·원래·~였 같은 과거 표지가 주장 구간에 있으면 제외한다.
 */
export function currentClaims(text: string): DefaultClaim[] {
  const out: DefaultClaim[] = [];
  for (const nm of text.matchAll(SETTING_NAME_RE)) {
    const start = nm.index ?? 0;
    const after = start + nm[0].length;
    const rest = text.slice(after, after + 40);
    const vm = DEFAULT_VALUE_RE.exec(rest);
    if (!vm) continue;
    // 과거 표지는 주장 구간(이름 앞 15자 ~ 값 뒤 6자)에서만 본다("기존 설정과 충돌" 같은 다른 절의 표현은 무관)
    const span = text.slice(Math.max(0, start - 15), after + vm.index + vm[0].length + 6);
    if (/(?:이전|기존|예전|종전|원래|과거|였|했었|었던)/.test(span)) continue;
    out.push({ name: normName(nm[1]), value: normValue(vm[1]) });
  }
  return out;
}

const normText = (t: string) => t.replace(/-/g, '_').toLowerCase();
const OLD_CLAUSE_RE = /previously|formerly|used to|old default|previous default|before (?:this release|v?\d)|had been|이전|기존|예전|원래|종전/i;

/**
 * 근거 원문(hints)에서 (설정, 값)이 현재 기본값으로 뒷받침되나: 'new'(현재형·변경 후 값으로 말함) / 'old'(이전 값으로 말함) / null(근거 없음).
 */
function valueStatus(name: string, value: string, hints: string[]): 'new' | 'old' | null {
  let sawNew = false;
  let sawOld = false;
  for (const h of hints) {
    for (const clause of h.split(/\.(?:\s|$)|[;\n]/)) {
      const c = normText(clause);
      if (!c.includes(name) || !clauseHasValue(c, value)) continue;
      if (OLD_CLAUSE_RE.test(clause)) sawOld = true;
      else sawNew = true;
    }
  }
  if (sawNew) return 'new';
  if (sawOld) return 'old';
  return null;
}

/**
 * 글 안에서 같은 설정 이름의 기본값을 서로 다른 값으로 현재형으로 말하는 문장들을 찾는다.
 * hints(근거 원문)가 있으면 현재 기본값으로 뒷받침되는 값을 정답으로 보고 다른 값의 문장에만 사유를 단다.
 * 정답을 못 가리면 사유를 달지 않는다(상세판의 unresolved에 기록). 한 문장에 사유는 한 번만. 과거 표지가 있는 문장은 비교에서 제외.
 */
export function findDefaultConflicts(draft: Draft, hints: string[] = []): Map<string, string[]> {
  return findDefaultConflictsDetailed(draft, hints).flagged;
}

/**
 * 버전 한정 표지(v0.34·vLLM 0.34.0·0.34.0에서는·0.33 버전·이전/새 버전). 문장 하나의 첫 표지를 정규화해 돌려준다.
 * 숫자 버전은 앞 v·뒤 ".0"을 떼어 "v0.34"와 "0.34.0"을 같게 본다. 세 자리 이상 점 숫자(0.34.0)는 이름 없이도 버전으로 본다(두 자리 소수 0.92는 아님).
 */
export function versionQualifier(text: string): string {
  const m = /\bv(\d+(?:\.\d+)*)|(\d+\.\d+(?:\.\d+)+)|(\d+(?:\.\d+)+)\s*버전|(이전|구|새|신규|최신)\s*버전/i.exec(text);
  if (!m) return '';
  const num = m[1] ?? m[2] ?? m[3];
  if (num) return num.replace(/(?:\.0)+$/, '');
  return `${m[4]}버전`;
}

export interface DefaultConflictResult {
  /** 위치 키 → 위반 사유(정답을 근거로 가린 경우만) */
  flagged: Map<string, string[]>;
  /** 근거로 정답을 못 가려 사유를 달지 않고 기록만 남긴 충돌 */
  unresolved: { name: string; values: string[]; sentences: string[] }[];
}

/**
 * findDefaultConflicts의 상세판. 규칙:
 * - 서로 다른 버전 한정(v0.33 ↔ v0.34)이 붙은 문장끼리는 충돌로 보지 않는다(한쪽만 한정이면 비교).
 * - 근거 원문에서 현재 값으로 뒷받침되는 값이 하나면 그 값이 아닌 문장, 옛값으로만 말해진 값이 하나뿐이면 그 문장에 사유.
 * - 그 밖에 정답을 못 가리면 사유를 달지 않고 unresolved에 기록만 한다(오탐 방지).
 */
export function findDefaultConflictsDetailed(draft: Draft, hints: string[] = []): DefaultConflictResult {
  const out = new Map<string, string[]>();
  const unresolved: DefaultConflictResult['unresolved'] = [];
  const claims = new Map<string, { value: string; key: string; ver: string; text: string }[]>();
  draft.sections.forEach((sec, s) => {
    sec.paragraphs.forEach((para, p) => {
      para.forEach((sent, q) => {
        if (sent.code) return;
        for (const c of currentClaims(sent.text)) {
          const list = claims.get(c.name) ?? [];
          list.push({ value: c.value, key: `${s}:${p}:${q}`, ver: versionQualifier(sent.text), text: sent.text });
          claims.set(c.name, list);
        }
      });
    });
  });
  const flag = (key: string, name: string, values: string[], note: string) => {
    if (out.has(key)) return;
    out.set(key, [
      `${TENSE_REASON_PREFIX} — 같은 설정 "${name}"의 기본값을 글에서 ${values.join(' / ')}로 모두 현재형으로 말한다(${note}). 이전 값이면 "이전에는 ~였습니다"로 시점을 밝히고, 아니면 삭제`,
    ]);
  };
  for (const [name, all] of claims) {
    // 충돌 상대가 있는 주장만(상대가 다른 값이면서 서로 다른 버전 한정이 아닌 것)
    const list = all.filter((c) => all.some((o) => o.value !== c.value && !(o.ver && c.ver && o.ver !== c.ver)));
    const values = [...new Set(list.map((c) => c.value))];
    if (values.length < 2) continue;
    const status = new Map(values.map((v) => [v, valueStatus(name, v, hints)] as const));
    const good = values.filter((v) => status.get(v) === 'new' && values.every((o) => o === v || status.get(o) !== 'new'));
    const olds = values.filter((v) => status.get(v) === 'old' && values.every((o) => o === v || status.get(o) !== 'old'));
    if (good.length === 1) {
      for (const c of list) if (c.value !== good[0]) flag(c.key, name, values, `근거 원문은 ${good[0]}을 현재 기본값으로 말함`);
    } else if (olds.length === 1 && good.length === 0) {
      for (const c of list) if (c.value === olds[0]) flag(c.key, name, values, `근거 원문은 ${olds[0]}을 이전 값으로 말함`);
    } else {
      unresolved.push({ name, values, sentences: list.map((c) => c.text.slice(0, 80)) });
    }
  }
  return { flagged: out, unresolved };
}
