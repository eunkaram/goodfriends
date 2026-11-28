import type { Draft, DraftSentence } from './write-types.js';
import { isBlockSentence, isFragmentSentence, startsAsContinuation, startsDangling, STEP_PREFIX_RE, defaultHeadingFor } from './quality.js';

/**
 * LLM 없이(시간이 모자라 다듬기 LLM 단계를 건너뛰어도) 도는 싼 결정적 정리(ai-social-cheap-polish).
 * 최종 다듬기(gated)에서 polishDraft 뒤에 한 번 부른다. 모든 항목이 "정보 손실 없음"을 mergeLosses·내용어 대조로 확인한 때만 바꾸고, 의심스러우면 그대로 둔다.
 *  (a) 같은 주어·조건("X가 활성화되면")으로 시작하는 인접 두 문장: 한쪽이 다른 쪽에 완전 포함되면 포함된 쪽 삭제, 서로 새 정보가 있으면 한 문장으로 결합(앞 문장 어미를 이음 어미로)
 *  (b) 앞 절에 모든 수치·고유명·내용어가 이미 있는 재언급 문장 삭제(지시 대상 보호·절이 비지 않게)
 *  (c) 영문 복수 약어("MCPs"→"MCP")·같은 글에 "권한 키(permission keys)" 병기가 있을 때 한국어 문장 속 "permission keys"→"권한 키"
 *  (d) 마지막 절이 1문장 문단 둘 이상으로 끝나면 한 문단으로 결합
 *  (f) 문장 경계 보정(ai-social-sentence-boundary): 문장 중간에 합니다체 종결형(…니다) 뒤 공백+다음 낱말이 오면(인용·백틱·괄호 안 제외, 인용 연결 "라고" 등 제외) 마침표를 넣어 두 문장으로 분리
 *  (g) 출처 주어 추측 보정(ai-social-attribution-hedge): 근거 있는 문장이 "자료에서는/문서에서는/블로그에서는 … ~(으)로 보입니다·~것 같습니다"면 "자료에 따르면 … ~입니다"로(출처 주어와 추측 어미의 주술 불일치 제거)
 *  (e) 소제목 정합(ai-social-heading-fit): 소제목의 영문·코드 식별자가 그 절 본문에 전혀 없으면 제거, "N단계:" 접두가 일부 절에만 있거나 1..N 연속·인접이 아니면 제거
 */
export interface CheapPolishDeps {
  mergeLosses(originals: string[], merged: string, opts?: { collapse?: boolean }): string[];
  editorWordsLost(deleted: string, kept: string): string[];
  extractTokens(sentence: string): unknown[];
}

export interface CheapPolishReport {
  /** 인접 같은 내용 문장 정리: merged = 두 문장을 한 문장으로 결합, deleted = 완전 포함된 문장 삭제 */
  adjacent: { kind: 'merged' | 'deleted'; before: string[]; after?: string }[];
  /** 앞 절에서 이미 말한 사실만 다시 말해 삭제한 문장 */
  restated: string[];
  /** 영문 복수 약어·병기된 한국어 표기로 바꾼 문장 */
  english: { before: string; after: string }[];
  /** 마지막 절에서 결합한 1문장 문단 수(줄어든 문단 수) */
  joinedParagraphs: number;
  /** 본문과 맞지 않아 고친 소제목(식별자 제거·단계 접두 제거) */
  headings?: { before: string; after: string; reason: 'identifier' | 'step-prefix' }[];
  /** 마침표 누락으로 붙은 문장을 나눈 기록(before = 붙은 문장, after = 나뉜 문장들) */
  boundaries?: { before: string; after: string[] }[];
  /** 출처 주어("자료에서는")와 추측 어미("~로 보입니다")가 섞인 문장을 "자료에 따르면 … ~입니다"로 고친 기록 */
  attribution?: { before: string; after: string }[];
}

export function emptyCheapReport(): CheapPolishReport {
  return { adjacent: [], restated: [], english: [], joinedParagraphs: 0 };
}

export function cheapReportIsEmpty(r: CheapPolishReport): boolean {
  return r.adjacent.length === 0 && r.restated.length === 0 && r.english.length === 0 && r.joinedParagraphs === 0 && (r.headings?.length ?? 0) === 0 && (r.boundaries?.length ?? 0) === 0 && (r.attribution?.length ?? 0) === 0;
}

export function mergeCheapReports(a: CheapPolishReport | undefined, b: CheapPolishReport): CheapPolishReport {
  if (!a) return b;
  return {
    adjacent: [...a.adjacent, ...b.adjacent],
    restated: [...a.restated, ...b.restated],
    english: [...a.english, ...b.english],
    joinedParagraphs: a.joinedParagraphs + b.joinedParagraphs,
    ...(a.headings || b.headings ? { headings: [...(a.headings ?? []), ...(b.headings ?? [])] } : {}),
    ...(a.boundaries || b.boundaries ? { boundaries: [...(a.boundaries ?? []), ...(b.boundaries ?? [])] } : {}),
    ...(a.attribution || b.attribution ? { attribution: [...(a.attribution ?? []), ...(b.attribution ?? [])] } : {}),
  };
}

const absorb = (keep: DraftSentence, gone: DraftSentence) => {
  for (const id of gone.cardIds) if (!keep.cardIds.includes(id)) keep.cardIds.push(id);
  for (const id of gone.srcIds ?? []) if (!(keep.srcIds ?? []).includes(id)) keep.srcIds = [...(keep.srcIds ?? []), id];
};

const isProse = (x: DraftSentence) => !x.code && !isBlockSentence(x);

// ── (f) 문장 경계 보정 ──────────────────────────────────────────────

const MASK = '\u0000';
/**
 * 인용부호·백틱·괄호(전각 포함) 안을 MASK로 덮는다. 결과 길이는 입력과 같아야 한다(splitRunOnSentence가 masked의 오프셋으로 원문을 자른다 — 테스트로 고정).
 * 닫히지 않으면 끝까지 덮는다. 홑따옴표(')는 아포스트로피로도 쓰이므로 여는 쪽이 낱말 시작(앞이 라틴·숫자 아님, 뒤가 공백 아님)이고
 * 닫는 쪽(뒤가 라틴·숫자 아님)이 뒤에 있을 때만 짝으로 보호한다. 짝이 없으면 보통 글자.
 */
export function maskProtected(text: string): string {
  const pairs: Record<string, string> = { '`': '`', '"': '"', '“': '”', '‘': '’', '「': '」', '『': '』', '(': ')', '（': '）', '[': ']', '〔': '〕' };
  const chars = [...text];
  const apostropheClose = (from: number): number => {
    for (let j = from + 1; j < chars.length; j++) {
      if (chars[j] === "'" && !/[A-Za-z0-9]/.test(chars[j + 1] ?? '')) return j;
    }
    return -1;
  };
  let out = '';
  let close = '';
  let closeAt = -1;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (close) {
      out += MASK.repeat(ch.length); // 서로게이트 쌍(이모지)도 UTF-16 길이를 보존한다
      if ((closeAt >= 0 ? i === closeAt : ch === close)) {
        close = '';
        closeAt = -1;
      }
    } else if (pairs[ch]) {
      out += MASK;
      close = pairs[ch];
    } else if (ch === "'" && !/[A-Za-z0-9]/.test(chars[i - 1] ?? '') && chars[i + 1] !== undefined && !/\s/.test(chars[i + 1])) {
      const j = apostropheClose(i);
      if (j > i) {
        out += MASK;
        close = "'";
        closeAt = j;
      } else out += ch;
    } else out += ch;
  }
  return out;
}

/** 나눠 만든 뒷조각이 조각·소제목형·목록·명령·지시어 시작이면 분리하지 않는다(발행 직전 조각 삭제·폐기 방지). */
function pieceIsSafe(piece: string): boolean {
  const t = piece.trim();
  if (isFragmentSentence(t) || startsDangling(t)) return false;
  if (/^(?:[$>]|[-*•·▪◦‣○●■□▶▷※→]\s|[①-⑳]|\(?\d+[.)]\s)/.test(t)) return false; // 명령·목록 표지
  // 소제목형 라벨(원문 조각 기준): "라벨: 값", 끝이 콜론("설정:"), 콜론 뒤 공백 없는 "라벨:값"(URL "http://"·시각 "10:30" 제외)
  if (/^[^:：.!?]{1,30}[:：](?:\s|$)/.test(t) || /^[A-Za-z가-힣][^\s:：.!?]{0,29}[:：](?![\d/])\S/.test(t)) return false;
  return true;
}

const SENTENCE_END_RE = /[가-힣](?:니다)(?=\s+\S)/g;
/** 다음 낱말이 인용·연결 표현이면 같은 문장이다("합니다 라고 …"). */
const SAME_SENTENCE_NEXT_RE = /^(?:이?라고|이?라는|이?라며|이?라면|이?란|하고|및|또는|혹은|만|뿐)(?![가-힣])/;

/** 문장 중간에 마침표 없이 붙은 합니다체 문장 경계를 찾아 나눈 문장들을 돌려준다(없으면 null). */
export function splitRunOnSentence(text: string): string[] | null {
  const masked = maskProtected(text);
  const parts: string[] = [];
  let from = 0;
  for (const m of masked.matchAll(SENTENCE_END_RE)) {
    const end = m.index! + m[0].length;
    const rest = masked.slice(end).replace(/^\s+/, '');
    const next = rest[0];
    if (!next || next === MASK || /[,.!?;:)\]}…·~、。]/.test(next)) continue;
    if (SAME_SENTENCE_NEXT_RE.test(rest)) continue;
    if (rest.replace(/\s/g, '').length < 2) continue;
    parts.push(text.slice(from, end).trim() + '.');
    from = end;
  }
  if (parts.length === 0) return null;
  const tail = text.slice(from).trim();
  if (!tail) return null;
  parts.push(tail);
  if (!parts.slice(1).every(pieceIsSafe)) return null; // 조각·소제목형·목록·명령 조각이 생기면 원문 유지
  return parts;
}

function fixSentenceBoundaries(draft: Draft, report: CheapPolishReport, swaps: CheapSwap[]): void {
  for (const sec of draft.sections) {
    for (const para of sec.paragraphs) {
      for (let q = 0; q < para.length; q++) {
        const x = para[q];
        if (!isProse(x)) continue;
        const parts = splitRunOnSentence(x.text);
        if (!parts) continue;
        // 근거(cardIds·srcIds)는 두 문장 모두 물려받는다 — 어느 쪽 주장인지 가를 수 없으니 둘 다 같은 근거로 검증(근거 확장 없음, 원래 문장의 근거 그대로)
        const pieces: DraftSentence[] = parts.map((t, i): DraftSentence => ({
          ...(i === 0 ? x : {}), // 내부 표식(splitStart·connective 등)은 첫 조각만
          text: t,
          cardIds: [...x.cardIds],
          ...(x.srcIds ? { srcIds: [...x.srcIds] } : {}),
        }));
        const before = x.text;
        para.splice(q, 1, ...pieces);
        // 본문을 고친 뒤에 기록한다(기록과 본문이 어긋나지 않게)
        report.boundaries = [...(report.boundaries ?? []), { before, after: parts }];
        swaps.push({ before, after: parts[0], extra: parts.slice(1) });
        q += pieces.length - 1;
      }
    }
  }
}

// ── (g) 출처 주어 + 추측 어미 보정 ──────────────────────────────────

const ATTR_SOURCE = '(?:공식\\s?)?(?:자료|문서|블로그(?:\\s?글)?|릴리[스즈]\\s?노트|README|리드미|논문|모델\\s?카드|기사|발표문?|안내문|changelog)';
const ATTR_SUBJECT_RE = new RegExp(`^(${ATTR_SOURCE})에서는\\s+(?=\\S)`, 'i');
/** 끝의 추측 어미: "~(으)로 보입니다", "~것 같습니다". 앞쪽 명사·"것"에 서술격 "입니다"를 붙인다. */
const ATTR_HEDGE_TAIL_RE = /(?:(?:으)?로\s?보입니다|\s?것\s?같습니다)(?=[.!]?$)/;

/** "자료에서는 … 변화로 보입니다."처럼 출처 주어와 추측 어미가 섞인 한 문장을 "자료에 따르면 … 변화입니다."로 바꾼다(해당 없으면 null). */
export function fixAttributionHedge(text: string): string | null {
  const t = text.trim();
  const sm = ATTR_SUBJECT_RE.exec(t);
  if (!sm) return null;
  const hm = ATTR_HEDGE_TAIL_RE.exec(t);
  if (!hm) return null;
  const rest = t.slice(sm[0].length, hm.index);
  if (/[.!?]\s/.test(rest) || rest.trim().length < 6) return null; // 한 문장만. 6자 미만(예: "자료에서는 변화로 보입니다")은 정보 없는 짧은 조각이라 보정 대상이 아니다(의도된 가드, 원문 유지)
  const tail = t.slice(hm.index);
  const body = rest.replace(/\s+$/, '');
  // "…하는 것 같습니다" → "…하는 것입니다", "변화로 보입니다" → "변화입니다", "방식으로 보입니다" → "방식입니다", "것으로 보입니다" → "것입니다"
  const viaGeot = /것\s?같습니다/.test(tail);
  if (!viaGeot) {
    // 관형형으로 끝난 줄기("…늘린 로 보입니다", "…하는/하던")에 "입니다"를 붙이면 비문이라 원문 유지. 명사 + "로"(받침 없음·ㄹ) / "으로"(그 밖의 받침)만 변환
    const last = body.slice(-1);
    const code = last.charCodeAt(0) - 0xac00;
    const jong = code >= 0 && code <= 11171 ? code % 28 : 0;
    if (/\s$/.test(rest) || /[는던]$/.test(body)) return null;
    if (!tail.startsWith('으로') && jong === 4) return null; // ㄴ 받침 + "로"는 명사 조합이 아니다
  }
  const stem = viaGeot ? `${body} 것` : body;
  if (!/[가-힣A-Za-z0-9]$/.test(stem)) return null;
  const end = /[.!]$/.test(t) ? t.slice(-1) : '';
  return `${sm[1]}에 따르면 ${stem}입니다${end}`;
}

function fixAttributionHedges(draft: Draft, report: CheapPolishReport, swaps: CheapSwap[]): void {
  for (const sec of draft.sections) {
    for (const x of sec.paragraphs.flat()) {
      if (!isProse(x) || (x.cardIds.length === 0 && (x.srcIds ?? []).length === 0)) continue; // 근거 확인된 사실 문장만
      const fixed = fixAttributionHedge(x.text);
      if (!fixed || fixed === x.text) continue;
      (report.attribution ??= []).push({ before: x.text, after: fixed });
      pushSwap(swaps, x.text, fixed);
      x.text = fixed;
    }
  }
}

// ── (c) 영문 복수 약어·병기 표기 ────────────────────────────────────

function hasBatchim(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0;
}

function isRieul(ch: string): boolean {
  return (ch.charCodeAt(0) - 0xac00) % 28 === 8;
}

/** 한국어 낱말로 바꾼 뒤 이어지는 조사를 받침에 맞춘다(이/가·은/는·을/를·와/과·으로/로). */
function fixParticle(korean: string, p: string): string {
  const last = korean[korean.length - 1];
  const bat = hasBatchim(last);
  let np = p;
  if (p === '이' || p === '가') np = bat ? '이' : '가';
  else if (p === '은' || p === '는') np = bat ? '은' : '는';
  else if (p === '을' || p === '를') np = bat ? '을' : '를';
  else if (p === '와' || p === '과') np = bat ? '과' : '와';
  else np = bat && !isRieul(last) ? '으로' : '로';
  return korean + np;
}

/** 연결어미·서술 어미·관형형·조사로 끝나면 명사가 아니다("넣고"·"설정한"·"확인하면"·"서버를"). 한 글자 낱말은 그대로 허용("키"). */
const NON_NOUN_END_RE = /(?:고|며|면|서|니다|니|다|요|를|을|이|가|에|의|로|도|와|과|만|께|는|은)$/;
/** 관형형 어미("설정한"·"된"·"할")는 2글자 낱말이면 명사("권한")일 수 있어 3글자 이상일 때만 거른다 */
const ADNOMINAL_END_RE = /(?:한|된|할|될|던)$/;
function isNounWord(w: string): boolean {
  if (w.length === 1) return true;
  if (NON_NOUN_END_RE.test(w)) return false;
  return !(w.length >= 3 && ADNOMINAL_END_RE.test(w));
}

/** 글 전체에서 "한국어 표기(English phrase)" 병기를 모은다(영문 소문자 → 한국어). 영문 낱말 수만큼의 한국어 낱말이 바로 앞에 있을 때만. */
export function glossMap(texts: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of texts) {
    for (const m of t.matchAll(/\(([A-Za-z][A-Za-z]*(?: [A-Za-z][A-Za-z]*)*)\)/g)) {
      const en = m[1];
      if (/[A-Z]{2,}/.test(en)) continue; // 약어(API 등)는 한국어 풀이 구 전체를 알 수 없어 등록하지 않는다
      const n = en.split(' ').length;
      const before = t.slice(0, m.index ?? 0);
      if (!/[가-힣]$/.test(before)) continue;
      const words = before.split(' ');
      const ko = words.slice(-n);
      // 한국어 쪽이 명사 덩어리일 때만: 낱말마다 순수 한글이고 연결어미·관형형·조사로 끝나지 않아야 한다(애매하면 등록 안 함)
      if (ko.length < n || !ko.every((w) => /^[가-힣]{2,}$/.test(w) || /^[가-힣]$/.test(w)) || !ko.every(isNounWord)) continue;
      out.set(en.toLowerCase(), ko.join(' '));
    }
  }
  return out;
}

/** 문장 하나의 영문 복수 약어·병기 용어를 고친다. 백틱 코드·URL·따옴표 인용은 건드리지 않는다. */
export function fixEnglishMix(text: string, gloss: Map<string, string>): string {
  return text
    .split(/(`[^`]*`|https?:\/\/\S+|'[^']*'|"[^"]*"|“[^”]*”|‘[^’]*’)/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      let s = part;
      // 약어 복수형 "MCPs는"·"GPUs를": 대문자 약어(2자 이상) + s + 한국어 조사 → 약어 단수형
      s = s.replace(/(?<![A-Za-z0-9_./@:-])([A-Z]{2,})s(?=[가-힣])/g, '$1');
      for (const [en, ko] of gloss) {
        // 뒤에 한국어 조사가 바로 붙은 경우만(한국어 문장의 주어·목적어). 병기 괄호 안 "(permission keys)"는 뒤가 ")"라 해당 없다
        const re = new RegExp(`(?<![A-Za-z0-9_./@:(-])${en.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(' ')}((?:으로|이|가|은|는|을|를|와|과|로)(?![가-힣]))`, 'gi');
        s = s.replace(re, (_m, particle: string) => fixParticle(ko, particle));
      }
      return s;
    })
    .join('');
}

// ── (a) 인접 같은 내용 문장 ────────────────────────────────────────

const FILLER_TOKENS = new Set(['옵션', '기능', '설정', '모드']);

function stripToken(tok: string): string {
  return tok.length > 1 && /[이가은는도을를]$/.test(tok) ? tok.slice(0, -1) : tok;
}

/** "X가 활성화되면 …" → { cond: 정규화한 조건절, rest: 조건절 뒤 본문 }. 조건절이 없으면 null. */
export function splitCondition(text: string): { cond: string; rest: string } | null {
  const toks = text.trim().split(/\s+/);
  const at = toks.findIndex((t, i) => i < 8 && /[가-힣]면,?$/.test(t));
  if (at < 2 || at >= toks.length - 1) return null;
  const head = toks.slice(0, at + 1).map((t) => t.replace(/,$/, ''));
  const cond = head
    .map((t, i) => (i === head.length - 1 ? t : stripToken(t)))
    .filter((t) => !FILLER_TOKENS.has(t))
    .join(' ')
    .toLowerCase();
  return { cond, rest: toks.slice(at + 1).join(' ') };
}

/** 앞 문장 끝 "~습니다."를 이음 어미("~으며")로 바꾼다. 바꿀 수 없는 어미면 null. */
export function toConnective(text: string): string | null {
  const t = text.trim();
  let m = /^(.*)(있|없)습니다[.!]?$/.exec(t);
  if (m) return `${m[1]}${m[2]}으며`;
  m = /^(.*[가-힣])합니다[.!]?$/.exec(t);
  if (m) return `${m[1]}하며`;
  m = /^(.*[가-힣])됩니다[.!]?$/.exec(t);
  if (m) return `${m[1]}되며`;
  m = /^(.*[가-힣])입니다[.!]?$/.exec(t);
  if (m) return `${m[1]}이며`;
  return null;
}

const MAX_MERGED_CHARS = 300;

function adjacentRestatements(draft: Draft, deps: CheapPolishDeps, report: CheapPolishReport, swaps: CheapSwap[]): void {
  for (const sec of draft.sections) {
    for (const para of sec.paragraphs) {
      let i = 0;
      while (i + 1 < para.length) {
        const a = para[i];
        const b = para[i + 1];
        if (!isProse(a) || !isProse(b)) { i++; continue; }
        const ca = splitCondition(a.text);
        const cb = splitCondition(b.text);
        if (!ca || !cb || ca.cond !== cb.cond) { i++; continue; }
        // 완전 포함: 뒤 문장이 앞 문장에 다 있으면 뒤 삭제, 앞 문장이 뒤 문장에 다 있으면 앞 삭제
        const lost = (x: string, y: string) => deps.editorWordsLost(x, y).filter((w) => !FILLER_TOKENS.has(w) && !/^않/.test(w)); // 부정 서술("않습니다")은 mergeLosses가 따로 대조한다
        if (lost(b.text, a.text).length === 0 && deps.mergeLosses([b.text], a.text, { collapse: false }).length === 0) {
          absorb(a, b);
          report.adjacent.push({ kind: 'deleted', before: [a.text, b.text] });
          para.splice(i + 1, 1);
          continue;
        }
        if (lost(a.text, b.text).length === 0 && deps.mergeLosses([a.text], b.text, { collapse: false }).length === 0) {
          absorb(b, a);
          report.adjacent.push({ kind: 'deleted', before: [a.text, b.text] });
          para.splice(i, 1);
          continue;
        }
        // 서로 새 정보가 있으면 한 문장으로 결합(원 문장 단어를 그대로 쓰고 어미만 잇는다)
        const conn = toConnective(a.text);
        if (!conn || startsDangling(cb.rest)) { i++; continue; }
        const merged = `${conn}, ${cb.rest}`;
        // 뒤 문장의 조건절은 앞 문장과 같다고 확인했으므로(cond 동일) 결합문에서 한 번만 쓴다 — 손실 대조는 조건절을 뗀 뒤 문장으로
        if (merged.length > MAX_MERGED_CHARS || deps.mergeLosses([a.text, cb.rest], merged, { collapse: false }).length > 0) { i++; continue; }
        report.adjacent.push({ kind: 'merged', before: [a.text, b.text], after: merged });
        pushSwap(swaps, a.text, merged);
        absorb(a, b);
        a.text = merged;
        para.splice(i + 1, 1);
      }
    }
  }
}

// ── (b) 앞 절 사실 재언급 문장 삭제 ─────────────────────────────────

/** 재언급 문장에서 "자료가 그렇게 말한다"는 틀·접속 표현은 새 정보가 아니다 */
const FRAME_WORDS = new Set(['자료', '언급', '안내', '설명', '소개', '밝히', '말하', '따르면', '블로그', '문서', '공식', '함께', '라고', '관련', '대한', '대해', '기준', '확인']);
const MIN_FACT_TOKENS = 2;
const MAX_RESTATED_DELETES = 2;

/** 문장의 2부분 버전("0.4")이 앞 글에 3부분 버전("0.4.0")으로만 있으면 그쪽으로 맞춘다(손실 판정용 사본). */
export function alignVersions(text: string, prior: string): string {
  return text.replace(/(?<![\d.])(\d+\.\d+)(?![\d.])/g, (m) => {
    const esc = m.replace('.', '\\.');
    if (new RegExp(`(?<![\\d.])${esc}(?![\\d.]|\\.\\d)`).test(prior)) return m; // 그대로 있으면 정렬 불필요
    // 앞 글에 m.N 꼴이 정확히 하나(유일)일 때만 그 버전으로 맞춘다. 0.4.0·0.4.2처럼 둘 이상이면 어느 릴리스인지 모르므로 맞추지 않는다(손실로 남아 삭제 안 함)
    const found = new Set([...prior.matchAll(new RegExp(`(?<![\\d.])${esc}\\.\\d+(?![\\d.])`, 'g'))].map((x) => x[0]));
    return found.size === 1 ? [...found][0] : m;
  });
}

/** 문장 x의 내용 낱말(틀 낱말 제외)을 y가 하나라도 공유하나(한글은 앞 2글자 줄기, 영문은 소문자 단어). */
function sharesContent(x: string, y: string): boolean {
  const yl = y.toLowerCase();
  for (const w of x.match(/[A-Za-z][A-Za-z0-9._-]{2,}|[가-힣]{3,}/g) ?? []) {
    if (/^[A-Za-z]/.test(w)) {
      if (yl.includes(w.toLowerCase())) return true;
      continue;
    }
    const stem = w.slice(0, 2);
    if ([...FRAME_WORDS].some((f) => f.startsWith(stem))) continue;
    if (yl.includes(stem)) return true;
  }
  return false;
}

function restatedSentences(draft: Draft, deps: CheapPolishDeps, report: CheapPolishReport): void {
  let deleted = 0;
  for (let s = 1; s < draft.sections.length && deleted < MAX_RESTATED_DELETES; s++) {
    const sec = draft.sections[s];
    const prior = draft.sections
      .slice(0, s)
      .flatMap((x) => x.paragraphs.flat())
      .filter((x) => !x.code)
      .map((x) => x.text)
      .join(' ');
    if (!prior) continue;
    let justDeleted = false; // 바로 앞 문장을 지웠으면 이 문장은 건너뛴다(연속 삭제 금지)
    for (let p = 0; p < sec.paragraphs.length && deleted < MAX_RESTATED_DELETES; p++) {
      const para = sec.paragraphs[p];
      for (let q = 0; q < para.length && deleted < MAX_RESTATED_DELETES; q++) {
        const x = para[q];
        if (justDeleted) { justDeleted = false; continue; }
        if (!isProse(x)) continue;
        if (deps.extractTokens(x.text).length < MIN_FACT_TOKENS) continue;
        const flat = sec.paragraphs.flat();
        const at = flat.indexOf(x);
        if (flat.filter((y) => !y.code).length < 2) continue; // 절이 비지 않게
        // 지시 대상 보호: 이 문장 뒤 같은 절에서 지시어·이어짐으로 시작하는 첫 문장이 바로 다음 prose이거나 이 문장과 내용어를 공유하면 유지
        const later = flat.slice(at + 1).filter(isProse);
        const pointer = later.find((y) => startsDangling(y.text) || startsAsContinuation(y.text));
        if (pointer && (pointer === later[0] || sharesContent(x.text, pointer.text))) continue;
        const aligned = alignVersions(x.text, prior);
        if (deps.mergeLosses([aligned], prior, { collapse: false }).length > 0) continue;
        if (deps.editorWordsLost(aligned, prior).filter((w) => !FRAME_WORDS.has(w)).length > 0) continue;
        // 수치(버전·숫자)는 mergeLosses와 별개로 한 번 더 대조: 값이 앞 글에 그대로 있거나(정렬 대상이면 유일한 정렬 값이) 있어야 한다
        const priorNorm = prior.normalize('NFKC');
        const numInPrior = (v: string) => new RegExp(`(?<![\\d.])${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d]|\\.\\d)`).test(priorNorm);
        if ((deps.extractTokens(x.text) as { kind: string; value: string }[]).some((t) => (t.kind === 'version' || t.kind === 'number') && !numInPrior(t.value) && !numInPrior(alignVersions(t.value, prior)))) continue;
        // 근거 표식은 앞 문장(없으면 뒤 문장, 없으면 절 첫 문장)이 이어받는다. 문장(prose)만, 코드 줄은 제외
        // 삭제 문장의 바로 다음 prose가 내용어·수치를 공유하면 그 문장이 이 문장을 받아 이어 가는 것이므로 유지
        if (later[0] && sharesContent(x.text, later[0].text)) continue;
        const proses = flat.filter((y) => y !== x && isProse(y));
        const before = flat.slice(0, at).filter((y) => isProse(y));
        // 근거 승계: 삭제 문장과 내용어를 공유하는 이웃 prose 우선(앞, 뒤, 그 밖). 없으면 조건절·질문이 아닌 앞/뒤 이웃. 마땅한 대상이 없으면 삭제하지 않는다
        const okHeir = (y: DraftSentence) => !/[?？]\s*$/.test(y.text.trim()) && !/면[,，]?\s*[.!]?\s*$/.test(y.text.trim());
        const heir =
          [before.at(-1), later[0], ...proses].find((y): y is DraftSentence => !!y && sharesContent(x.text, y.text)) ??
          [before.at(-1), later[0]].find((y): y is DraftSentence => !!y && okHeir(y));
        if (!heir) continue;
        absorb(heir, x);
        report.restated.push(x.text);
        para.splice(q, 1);
        q--;
        deleted++;
        justDeleted = true;
        if (para.length === 0) {
          sec.paragraphs.splice(p, 1);
          p--;
          break;
        }
      }
    }
  }
}

// ── (d) 마지막 절의 1문장 문단 연속 ────────────────────────────────

const MAX_JOINED_SENTENCES = 4;

function joinTrailingSingles(draft: Draft, report: CheapPolishReport): void {
  const sec = draft.sections.at(-1);
  if (!sec) return;
  const ps = sec.paragraphs;
  let start = ps.length;
  while (start > 0 && ps[start - 1].length === 1 && isProse(ps[start - 1][0])) start--;
  const run = ps.length - start;
  if (run < 2) return;
  const take = Math.min(run, MAX_JOINED_SENTENCES);
  const from = ps.length - take;
  const joined = ps.slice(from).flat();
  sec.paragraphs = [...ps.slice(0, from), joined];
  report.joinedParagraphs += take - 1;
}

// ── (e) 소제목 정합 ────────────────────────────────────────────────

const normId = (t: string) => t.toLowerCase().replace(/[\s_\-./`]/g, '');
/** 영문·코드 낱말 묶음(공백 하나로 이어진 라틴 낱말·`백틱`). 숫자만인 묶음은 식별자가 아니다. */
const LATIN_PHRASE_RE = /`[^`]+`|\/?[A-Za-z0-9][A-Za-z0-9_.\-/]*(?: \/?[A-Za-z0-9][A-Za-z0-9_.\-/]*)*/g;
const PARTICLE_RE = /^(?:과|와|을|를|은|는|이|가|의|로|으로|에서|에|도|만|및)(?=\s|$|[,)/:])/;

/** 소제목에서 본문에 없는 영문·코드 식별자를 뗀다(본문 낱말이 하나라도 겹치면 유지). 바뀌지 않으면 null, 한국어가 2자도 안 남으면 빈 문자열. */
export function headingWithoutMissingIdentifiers(heading: string, bodyText: string): string | null {
  const body = normId(bodyText);
  let out = '';
  let last = 0;
  let removed = false;
  for (const m of heading.matchAll(LATIN_PHRASE_RE)) {
    const phrase = m[0];
    if (!/[A-Za-z]/.test(phrase)) continue;
    const words = phrase.replace(/`/g, '').split(' ').map(normId).filter((w) => w.length > 0);
    if (words.length === 0) continue;
    const present = body.includes(normId(phrase)) || words.some((w) => body.includes(w));
    if (present) continue;
    removed = true;
    const start = m.index ?? 0;
    let end = start + phrase.length;
    const particle = heading.slice(end).match(PARTICLE_RE);
    if (particle) end += particle[0].length;
    out += heading.slice(last, start);
    last = end;
  }
  if (!removed) return null;
  const tailRemoved = /^[\s,/:：)\]]*$/.test(heading.slice(last));
  out += heading.slice(last);
  // 식별자를 떼어 고립된 접속어·조사("및"·"과"·"와"·"의")만 지운다: 앞이 시작·공백·구분자이고 뒤가 끝·공백·구분자일 때만(한국어 낱말 끝 음절은 건드리지 않는다)
  const CONJ = '(?:및|그리고|과|와|의)';
  out = out.replace(/\(\s*\)|\[\s*\]/g, '');
  for (let prev = ''; prev !== out; ) {
    prev = out;
    out = out
      .replace(/\s*[,/]\s*(?=[,/]|$)/g, '')
      .replace(new RegExp(`^[\\s,/:：]*${CONJ}(?=[\\s,/:：]|$)[\\s,/:：]*`), '')
      .replace(new RegExp(`(?:^|[\\s,/:：])${CONJ}[\\s,/:：]*$`), '')
      .replace(/^[\s,/:：]+/, '')
      .replace(/[\s,/:：]+$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  // 제거 구간이 소제목 끝이었고 그 앞 낱말 끝에 붙은 과·와가 꼬리가 됐으면 그 조사만 뗀다("캐시 동작과 n_parallel"→"캐시 동작").
  // 낱말 끝 음절과 구분하려면 어간이 2자 이상이고 받침 규칙(과=받침 뒤, 와=받침 없음 뒤)에 맞으며 조사 포함 낱말이 본문에 없어야 한다("연구결과"·"결과"는 유지).
  // 라틴 낱말 뒤 과·와는 항상 조사라 뗀다("llmster와 n_parallel"→"llmster"). 한국어 어간은 2자 이상·받침 규칙 일치·조사 포함 낱말이 본문에 없을 때만 뗀다(연구결과 같은 낱말 보호).
  if (tailRemoved) {
    const lat = out.match(/^(.*[A-Za-z0-9])(과|와)$/);
    if (lat) out = lat[1].trim();
    else {
      const m = out.match(/^(.*?)([가-힣]{2,})(과|와)$/);
      if (m) {
        const stem = m[2];
        const batchim = hasBatchim(stem[stem.length - 1]);
        if ((m[3] === '과') === batchim && !body.includes(normId(stem + m[3]))) out = (m[1] + stem).trim();
      }
    }
  }
  const hangul = out.match(/[가-힣]/g)?.length ?? 0;
  const latin = out.match(/[A-Za-z0-9]/g)?.length ?? 0;
  return hangul >= 2 || latin >= 2 ? out : '';
}

const JUDGEMENT_ROLES = ['tradeoff', 'opinion', 'intro'];

function fitHeadings(draft: Draft, report: CheapPolishReport): void {
  const rec = (before: string, after: string, reason: 'identifier' | 'step-prefix') => {
    (report.headings ??= []).push({ before, after, reason });
  };
  const taken = () => draft.sections.map((sec) => sec.heading ?? '');
  const bodyOf = (sec: Draft['sections'][number]) => sec.paragraphs.flat().map((x) => x.text).join(' ').replace(/\[(?:F|S)\d+\]/gi, ' ');
  const fallback = (sec: Draft['sections'][number]) => defaultHeadingFor(sec.role, taken(), sec.paragraphs.flat().find((x) => !x.code)?.text);
  // (2) 단계 접두: 번호 매긴 절이 1..K 연속·인접이고 앞뒤 절이 도입·판단 절뿐인 진짜 절차 글만 유지
  const headed = draft.sections.map((sec, i) => ({ sec, i })).filter(({ sec }) => !!sec.heading);
  const numbered = headed.filter(({ sec }) => STEP_PREFIX_RE.test(sec.heading!));
  if (numbered.length > 0) {
    const nums = numbered.map(({ sec }) => Number(sec.heading!.match(STEP_PREFIX_RE)![0].match(/\d+/)![0]));
    const consecutive = numbered.length >= 2 && nums.every((n, k) => n === k + 1);
    const first = numbered[0].i;
    const lastIdx = numbered[numbered.length - 1].i;
    const others = headed.filter(({ sec }) => !STEP_PREFIX_RE.test(sec.heading!));
    const othersOk = others.every(({ sec, i }) => {
      if (i > first && i < lastIdx) return false; // 단계 사이에 끼어든 비단계 절
      if (sec.role) return JUDGEMENT_ROLES.includes(sec.role);
      return i > lastIdx; // 역할이 없으면 단계 뒤 마무리 절은 종류를 묻지 않는다(앞쪽 본론 비단계 절은 접두 제거)
    });
    if (!(consecutive && othersOk)) {
      for (const { sec } of numbered) {
        const before = sec.heading!;
        const rest = before.replace(STEP_PREFIX_RE, '').trim();
        sec.heading = rest || fallback(sec);
        rec(before, sec.heading, 'step-prefix');
      }
    }
  }
  // (1) 영문·코드 식별자: 그 절 본문에 하나도 없으면 제거
  for (const sec of draft.sections) {
    if (!sec.heading) continue;
    const fixed = headingWithoutMissingIdentifiers(sec.heading, bodyOf(sec));
    if (fixed === null) continue;
    const before = sec.heading;
    sec.heading = fixed || fallback(sec);
    rec(before, sec.heading, 'identifier');
  }
}

/** 바뀐 문장 한 건(원문 → 새 문장). 같은 문장이 여러 곳에 있어도 문장마다 한 건씩 쌓인다. */
export interface CheapSwap { before: string; after: string; /** 문장 경계 보정으로 뒤에 새로 생긴 문장들(같은 판정 이관) */ extra?: string[] }

/** 교정 한 건을 기록한다. 같은 문장이 이미 한 번 고쳐진 결과(after)를 다시 고치는 연쇄면 새 건을 만들지 않고 그 건의 최종 문장만 바꿔(원문→최종 한 건) 사본마다 한 건씩 유지한다. */
export function pushSwap(swaps: CheapSwap[], before: string, after: string): void {
  const prev = swaps.find((s) => s.after === before);
  if (prev) {
    prev.after = after;
    return;
  }
  // 문장 경계 보정으로 새로 생긴 문장(extra)을 다시 고치는 연쇄면 그 자리의 문장만 바꾼다(삽입 문장이 별도 swap에 먹히지 않게)
  for (const s of swaps) {
    const k = s.extra?.indexOf(before) ?? -1;
    if (s.extra && k >= 0) {
      s.extra[k] = after;
      return;
    }
  }
  swaps.push({ before, after });
}

/** swaps를 순서대로 review.sentences에 적용한다(건마다 아직 안 바뀐 첫 일치 항목 하나만 바꿔, 같은 문장이 반복돼도 건수만큼 이관된다). */
export function applySwaps<T extends { sentence: string }>(reviewed: T[], swaps: CheapSwap[]): T[] {
  const out = reviewed.slice();
  // 이미 바뀐 항목·삽입된 항목은 뒤 swap의 일치 대상에서 뺀다(같은 문장이 반복돼도 순서대로 다음 일치, 삽입 문장이 뒤 swap에 먹히지 않음)
  const locked = new Set<T>();
  for (const sw of swaps) {
    const i = out.findIndex((r) => !locked.has(r) && r.sentence === sw.before);
    if (i < 0) continue;
    const orig = out[i];
    const changed = { ...orig, sentence: sw.after };
    locked.add(changed);
    out[i] = changed;
    if (sw.extra?.length) {
      const added = sw.extra.map((t) => ({ ...orig, sentence: t }));
      for (const a of added) locked.add(a);
      out.splice(i + 1, 0, ...added);
    }
  }
  return out;
}

/** 싼 결정적 정리를 적용한다(제자리 수정). 바뀐 문장은 swaps로 돌려준다(review.sentences 판정 이관용, 적용은 applySwaps). */
export function cheapPolish(draft: Draft, deps: CheapPolishDeps): { report: CheapPolishReport; swaps: CheapSwap[] } {
  const report = emptyCheapReport();
  const swaps: CheapSwap[] = [];
  // (f) 마침표 누락으로 붙은 문장 분리(다른 정리가 두 문장으로 보도록 가장 먼저)
  fixSentenceBoundaries(draft, report, swaps);
  // (g) 출처 주어 + 추측 어미("자료에서는 … 변화로 보입니다") 보정
  fixAttributionHedges(draft, report, swaps);
  // (c) 영문 복수 약어·병기 용어
  const gloss = glossMap(draft.sections.flatMap((sec) => sec.paragraphs.flat()).filter((x) => !x.code).map((x) => x.text));
  for (const sec of draft.sections) {
    for (const x of sec.paragraphs.flat()) {
      if (!isProse(x)) continue;
      const fixed = fixEnglishMix(x.text, gloss);
      if (fixed !== x.text) {
        report.english.push({ before: x.text, after: fixed });
        pushSwap(swaps, x.text, fixed);
        x.text = fixed;
      }
    }
  }
  adjacentRestatements(draft, deps, report, swaps);
  restatedSentences(draft, deps, report);
  joinTrailingSingles(draft, report);
  fitHeadings(draft, report);
  draft.sections = draft.sections.map((sec) => ({ ...sec, paragraphs: sec.paragraphs.filter((p) => p.length > 0) })).filter((sec) => sec.paragraphs.length > 0);
  return { report, swaps };
}
