/**
 * 말투(종결 어미) 일관성 고쳐 쓰기. 페르소나 register(합니다체 등; 음슴체는 페르소나 말투로 허용하지 않음)와 다른 체로 끝난 본문 문장을 "끝맺음만" 바꾼다.
 * 1) 합니다체 대상은 음슴체·해라체 끝맺음을 기계 변환(명시 허용 목록, 확실한 형태만) → 2) 못 바꾼 문장은 LLM 1회(배치) → 둘 다 `endingOnlyChange` 검사를 통과해야 적용.
 * 검사 실패·호출 예산 부족·응답 오류면 원문 유지(글 폐기 아님). 표식(cardIds·srcIds)은 건드리지 않는다.
 * 제외: 명령 줄(code), 질문, 인용·백틱으로 끝나는 문장.
 */
import { isRunControl } from './budget.js';
import { classifyEnding, numberTokens, type EndingClass } from './quality.js';
import { parseJsonLoose, type Draft, type WriterDeps } from './write-types.js';
import type { Register } from '../personas/blog-styles.js';

const BASE = 0xac00;
const isSyl = (c: string | undefined): c is string => !!c && c >= '가' && c <= '힣';
const jong = (c: string): number => (c.charCodeAt(0) - BASE) % 28;
const J = { m: 16 } as const;

/** 끝의 구두점·따옴표를 뺀 몸통과 꼬리. */
function splitTail(text: string): { body: string; tail: string } {
  const m = text.match(/^(.*?)([\s.!?…~)"'”’」』\]]*)$/s);
  return { body: m?.[1] ?? text, tail: m?.[2] ?? '' };
}

/**
 * 마지막 어절 전체가 일치할 때만 바꾸는 낱말 표(활용 규칙 추론 없음).
 * 어간 판별이 필요한 형태는 전부 여기 없고 LLM 경로로 간다.
 */
const WORD_TABLE: Record<string, string> = {
  이렇습니다: '이러함', 이렇다: '이러함', 그렇습니다: '그러함', 그렇다: '그러함',
  아쉽습니다: '아쉬움', 아쉽다: '아쉬움', 같습니다: '같음', 같다: '같음',
};
/** 어미 허용 목록(길이 긴 것부터): 마지막 어절이 이 어미로 끝나면 대응 어미로 바꾼다. 앞 어간은 그대로 둔다. */
const ENDING_TABLE: [string, string][] = [
  ['겠습니다', '겠음'],
  ['했습니다', '했음'], ['했다', '했음'],
  ['됐습니다', '됐음'], ['됐다', '됐음'],
  ['있습니다', '있음'], ['있다', '있음'],
  ['없습니다', '없음'], ['없다', '없음'],
  ['됩니다', '됨'], ['된다', '됨'],
  ['합니다', '함'], ['한다', '함'],
  ['입니다', '임'], ['이다', '임'],
];

/**
 * 합니다체·해라체 문장의 끝맺음을 음슴체로 바꾼다. 위 명시 허용 목록(낱말 표·어미 목록)에 있는 것만 바꾸고 나머지는 null(→ LLM 경로).
 * 예: "이렇습니다"→"이러함", "아쉽다"→"아쉬움", "기반입니다"→"기반임", "했습니다"→"했음", "있다"→"있음", "한다"→"함".
 */
export function toEumseum(text: string): string | null {
  const { body, tail } = splitTail(text);
  if (!body) return null;
  const sp = Math.max(body.lastIndexOf(' '), body.lastIndexOf('\n'));
  const last = body.slice(sp + 1);
  const front = body.slice(0, sp + 1);
  if (WORD_TABLE[last]) return front + WORD_TABLE[last] + tail;
  for (const [from, to] of ENDING_TABLE) {
    if (last.endsWith(from)) {
      const stem = last.slice(0, -from.length);
      if (from.startsWith('이') || from === '입니다') {
        // 명사 + 이다: 앞 글자가 한글·영문·숫자여야 한다
        if (!/[가-힣A-Za-z0-9)]$/.test(stem)) return null;
      }
      return front + stem + to + tail;
    }
  }
  return null;
}

/** 합니다체로 바꿀 때 낱말 전체가 일치할 때만 쓰는 표(어간 불규칙 형태). */
const HAPSYO_WORD_TABLE: Record<string, string> = {
  이러함: '이렇습니다', 그러함: '그렇습니다', 같음: '같습니다', 아쉬움: '아쉽습니다', 이렇다: '이렇습니다', 그렇다: '그렇습니다', 같다: '같습니다', 아쉽다: '아쉽습니다',
};
/** 음슴체·해라체 → 합니다체 어미 허용 목록(길이 긴 것부터). 확실한 것만 둔다. 앞 어간은 그대로 둔다. */
const HAPSYO_ENDING_TABLE: [string, string][] = [
  ['하였음', '하였습니다'], ['했음', '했습니다'], ['했다', '했습니다'],
  ['됐음', '됐습니다'], ['됐다', '됐습니다'],
  ['겠음', '겠습니다'],
  ['있음', '있습니다'], ['있다', '있습니다'],
  ['없음', '없습니다'], ['없다', '없습니다'],
  ['됨', '됩니다'], ['된다', '됩니다'],
  ['않았음', '않았습니다'], ['않았다', '않았습니다'], ['않는다', '않습니다'],
  ['않음', '않습니다'],
  ['함', '합니다'], ['한다', '합니다'],
  ['임', '입니다'], ['이다', '입니다'],
];
/** 마지막 어절이 "임/됨"으로 끝나지만 서술어가 아닌 명사(변환하면 비문)인 낱말. */
const HAPSYO_NOUN_BLOCK = /(?:(?:프레임|게임|타임|라임|에임|마임)$|^(?:수임|위임|책임|담임|임임)$)/;
/**
 * "~함"은 명사(받은편지함·메일함·서랍함)와 구분이 안 되므로 허용 방식으로만 바꾼다: 앞이 명시 허용 동작·상태 명사(지원·제공·필요 …)이거나 "해야 함"·"해야함" 꼴일 때만.
 * 그 밖(`저장함`처럼 명사일 수 있는 것 포함)은 null → LLM 경로.
 */
const HAPSYO_HAM_ALLOWED_STEM = /(?:지원|제공|필요|가능|불가능|추가|사용|포함|요구|설명|의미|확인|제거|변경|권장|주의|유용|중요|필수|동작|실행|설정|적용|발생|존재|증가|감소|향상|개선|호환|지정|허용|금지|반환|유지|생성|삭제|구현|활용|대응|연결|처리|전송|도입|듯|해야)$/;

/**
 * 음슴체·해라체 문장의 끝맺음을 합니다체로 바꾼다(허용 목록: ~함→~합니다, ~임→~입니다, ~있음→~있습니다, ~없음→~없습니다, ~됨→~됩니다, ~했음→~했습니다, ~한다→~합니다 등).
 * 목록에 없는 형태(~듯, ~봄, ~움 등 어간 판별이 필요한 것)는 null(→ LLM 경로).
 * 예: "필요함."→"필요합니다.", "기반임."→"기반입니다.", "제공하고 있음."→"제공하고 있습니다."
 */
export function toHapsyo(text: string): string | null {
  const { body, tail } = splitTail(text);
  if (!body) return null;
  const sp = Math.max(body.lastIndexOf(' '), body.lastIndexOf('\n'));
  const last = body.slice(sp + 1);
  const front = body.slice(0, sp + 1);
  if (HAPSYO_WORD_TABLE[last]) return front + HAPSYO_WORD_TABLE[last] + tail;
  for (const [from, to] of HAPSYO_ENDING_TABLE) {
    if (!last.endsWith(from)) continue;
    const stem = last.slice(0, -from.length);
    if (from === '임' || from === '이다') {
      if (!/[가-힣A-Za-z0-9)]$/.test(stem)) return null; // 명사 + 이다(앞 글자가 있어야 함)
    }
    if (from === '함') {
      const prev = body.slice(0, sp + 1).trim().split(/\s+/).pop() ?? '';
      const ok = stem ? HAPSYO_HAM_ALLOWED_STEM.test(stem) : /해야$/.test(prev); // "해야 함"
      if (!ok) return null;
    }
    if (from === '임' || from === '됨') {
      if (HAPSYO_NOUN_BLOCK.test(last)) return null; // 명사로 끝난 문장
      if (!stem) return null;
    }
    if (from === '이다' && stem.length < 1) return null;
    // "해야함"(띄어쓰기 없음)은 "해야 합니다"로 띄운다
    if (from === '함' && /해야$/.test(stem)) return front + stem + ' ' + to + tail;
    return front + stem + to + tail;
  }
  return null;
}

/** classifyEnding에 "…움/…듦/…큼"처럼 ㅁ받침으로 끝나는 음슴체를 더한 분류(이 파일의 변환 검사 전용 — 전역 분류는 건드리지 않는다). */
function endingClassOf(text: string): EndingClass | null {
  const c = classifyEnding(text);
  if (c) return c;
  const t = splitTail(stripMarks(text)).body.replace(/[ㅋㅎㅠㅜ]+$/g, '');
  const last = t.slice(-1);
  return isSyl(last) && (jong(last) === J.m || jong(last) === 10) ? 'eumseum' : null; // ㅁ, ㄻ(듦)
}

// ── 끝맺음만 바뀌었는지 검사 ────────────────────────────────────────

const MARK_RE = /\[(?:F|S)\d+\]/g;
const LATIN_RE = /[A-Za-z0-9][A-Za-z0-9_.\-:/@]*/g;

function stripMarks(t: string): string {
  return t.replace(MARK_RE, '').replace(/\s+/g, ' ').trim();
}

/** 끝 구두점·공백을 뺀 몸통. */
function bodyOf(t: string): string {
  return splitTail(stripMarks(t)).body;
}

/**
 * before→after가 "끝맺음(말투)만" 바뀐 것인지 검사한다. 위반 사유(비면 통과).
 * 공통 접두를 뺀 앞 문장의 꼬리가 짧아야 하고(≤12자), 숫자·영문 토큰·백틱·표식이 그대로이며, after의 종결 말투가 register여야 한다.
 */
export function endingOnlyChange(before: string, after: string, register: Register): string[] {
  const out: string[] = [];
  const a = bodyOf(before).replace(/해야함$/, '해야 함'); // 띄어쓰기 없는 "해야함"은 "해야 합니다"로 띄우는 교정을 끝맺음 변경으로 본다
  const b = bodyOf(after);
  if (!b) return ['빈 문장'];
  if (a === b) return ['변화 없음'];
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  const ta = a.length - p;
  const tb = b.length - p;
  // 바뀐 부분은 마지막 어절 안에만 있어야 한다("이렇습니다"→"이러함"). 앞 어절이 바뀌면 끝맺음 밖 변경
  if (ta > 10 || tb > 12 || /\s/.test(a.slice(p)) || /\s/.test(b.slice(p))) out.push(`끝맺음 밖이 바뀜(바뀐 꼬리 "${a.slice(p)}"→"${b.slice(p)}")`);
  const sa = [...(before.match(MARK_RE) ?? [])].join(',');
  const sb = [...(after.match(MARK_RE) ?? [])].join(',');
  if (sa !== sb) out.push('근거 표식 변경');
  const na = numberTokens(before).join(',');
  const nb = numberTokens(after).join(',');
  if (na !== nb) out.push('숫자 변경');
  const la = (before.match(LATIN_RE) ?? []).join(' ');
  const lb = (after.match(LATIN_RE) ?? []).join(' ');
  if (la !== lb) out.push('영문·버전·명령 토큰 변경');
  if ((before.match(/`/g) ?? []).length !== (after.match(/`/g) ?? []).length) out.push('백틱 변경');
  if (/\n/.test(after)) out.push('줄바꿈');
  if (endingClassOf(after) !== register) out.push(`종결 말투가 ${register}가 아님`);
  return out;
}

// ── 대상 문장 수집 ──────────────────────────────────────────────────

export interface RegisterTarget { s: number; p: number; q: number; text: string; cls: EndingClass }

/** 합니다체 글에서 자연스러운 구어(~데요/~네요/~죠/질문)는 불일치로 보지 않는다(quality.acceptableMix와 같은 기준). */
function acceptable(register: Register, cls: EndingClass, text: string): boolean {
  const t = text.trim();
  if (/[?？]\s*$/.test(t)) return true; // 질문은 어느 체로든 쓴다
  if (register === 'hapsyo' && cls === 'haeyo') return /(?:데요|네요|죠|지요|까요|군요)[.!?…\s]*$/.test(t);
  return false;
}

/**
 * LLM이 새로 쓴 문장(편집자 replace·리뷰 수정)의 끝맺음을 코드 register에 맞춘다.
 * 이미 맞거나 판별 불가(질문·인용·백틱 끝)면 그대로, 합니다체 대상의 음슴체·평서체는 기계 변환(끝맺음만 바뀌었는지 검사 통과 시),
 * 못 바꾸면 null(호출부가 거절한다).
 */
export function conformRegister(text: string, register: Register): string | null {
  const t = text.trim();
  if (/^\s*[$>]/.test(t)) return text;
  if (/[`"“”'‘’「」『』]\s*[.!?…]*\s*$/.test(t)) return text;
  const cls = classifyEnding(t);
  if (!cls || cls === register || acceptable(register, cls, t)) return text;
  if (register === 'hapsyo' && (cls === 'eumseum' || cls === 'da')) {
    const conv = toHapsyo(text);
    if (conv && endingOnlyChange(text, conv, register).length === 0) return conv;
  }
  return null;
}

/** 페르소나 말투와 다른 체로 끝난 본문 문장(명령 줄·인용·백틱 끝 제외). 문장 수 제한 없이 모두 모은다. */
export function findRegisterMismatches(draft: Draft, register: Register): RegisterTarget[] {
  const out: RegisterTarget[] = [];
  draft.sections.forEach((sec, s) =>
    sec.paragraphs.forEach((para, p) =>
      para.forEach((sent, q) => {
        if (sent.code) return;
        const text = sent.text;
        if (/^\s*[$>]/.test(text)) return;
        if (/[`"“”'‘’「」『』]\s*[.!?…]*\s*$/.test(text.trim())) return; // 인용·백틱으로 끝남
        const cls = classifyEnding(text);
        if (!cls || cls === register || acceptable(register, cls, text)) return;
        out.push({ s, p, q, text, cls });
      })
    )
  );
  return out;
}

export interface RegisterFixRecord {
  before: string;
  after: string;
  how: 'machine' | 'llm';
}
export interface RegisterFixReport {
  fixed: RegisterFixRecord[];
  /** 못 고쳐 원문 유지한 문장과 사유 */
  kept: { text: string; reason: string }[];
  /** 쓴 LLM 호출 수 */
  calls: number;
}

export const REGISTER_FIX_CALL_RESERVE = 10;
const LLM_BATCH = 20;
const MAX_LLM_CALLS = 2;

const TARGET_NOTE: Record<Register, string> = {
  hapsyo: '합니다체(~합니다, ~입니다, ~습니다)',
  haeyo: '해요체(~해요, ~이에요, ~거든요)',
  da: '평서체(~다, ~이다, ~한다)',
  eumseum: '음슴체(~함, ~임, ~됨, ~있음)',
};

/** 문장 끝맺음만 목표 말투로 바꾼다. 새 문장 배열이 아니라 draft를 제자리에서 고친다. */
export async function fixRegister(draft: Draft, register: Register, deps: WriterDeps): Promise<RegisterFixReport> {
  const report: RegisterFixReport = { fixed: [], kept: [], calls: 0 };
  const targets = findRegisterMismatches(draft, register);
  if (targets.length === 0) return report;
  const apply = (t: RegisterTarget, after: string, how: 'machine' | 'llm') => {
    const sent = draft.sections[t.s].paragraphs[t.p][t.q];
    sent.text = after;
    report.fixed.push({ before: t.text, after, how });
  };
  const rest: RegisterTarget[] = [];
  for (const t of targets) {
    if (register === 'hapsyo' && (t.cls === 'eumseum' || t.cls === 'da')) {
      const conv = toHapsyo(t.text);
      if (conv) {
        const bad = endingOnlyChange(t.text, conv, register);
        if (bad.length === 0) { apply(t, conv, 'machine'); continue; }
        report.kept.push({ text: t.text, reason: `기계 변환 검사 실패: ${bad.join(', ')}` });
        continue;
      }
    }
    if (register === 'eumseum' && (t.cls === 'hapsyo' || t.cls === 'da')) {
      const conv = toEumseum(t.text);
      if (conv) {
        const bad = endingOnlyChange(t.text, conv, register);
        if (bad.length === 0) { apply(t, conv, 'machine'); continue; }
        report.kept.push({ text: t.text, reason: `기계 변환 검사 실패: ${bad.join(', ')}` });
        continue;
      }
    }
    rest.push(t);
  }
  // LLM 경로: 한 번에 최대 LLM_BATCH문장, 최대 MAX_LLM_CALLS회
  for (let i = 0; i < rest.length && report.calls < MAX_LLM_CALLS; i += LLM_BATCH) {
    if (deps.callsLeft && deps.callsLeft() < REGISTER_FIX_CALL_RESERVE) {
      for (const t of rest.slice(i)) report.kept.push({ text: t.text, reason: 'LLM 호출 예산 부족' });
      return report;
    }
    const batch = rest.slice(i, i + LLM_BATCH);
    report.calls++;
    let data: any = null;
    try {
      const raw = await deps.llm.chat(
        [
          {
            role: 'system',
            content: `한국어 글의 문장 끝맺음(종결 어미)만 ${TARGET_NOTE[register]}로 바꾸는 교정기입니다. 문장 앞부분의 낱말·숫자·영문·버전·백틱 코드·[F1] 같은 표식은 한 글자도 바꾸지 말고 마지막 서술어의 어미만 고치세요. 문장을 더하거나 빼거나 다시 쓰지 마세요. 마침표는 그대로 두세요. JSON으로만 출력: {"fixes":[{"n":1,"text":"고친 문장"}]}`,
          },
          { role: 'user', content: batch.map((t, k) => `${k + 1}. ${t.text}`).join('\n') },
        ],
        true,
        { timeoutMs: deps.timeoutMs, maxTokens: 2048 }
      );
      data = parseJsonLoose(raw);
    } catch (err: any) {
      if (isRunControl(err)) throw err;
      for (const t of batch) report.kept.push({ text: t.text, reason: `LLM 호출 실패: ${String(err?.message ?? err).slice(0, 60)}` });
      continue;
    }
    const fixes = new Map<number, string>();
    for (const f of Array.isArray(data?.fixes) ? data.fixes : []) {
      if (f && Number.isInteger(f.n) && typeof f.text === 'string') fixes.set(f.n, f.text.trim());
    }
    batch.forEach((t, k) => {
      const after = fixes.get(k + 1);
      if (!after) { report.kept.push({ text: t.text, reason: 'LLM 응답에 없음' }); return; }
      const bad = endingOnlyChange(t.text, after, register);
      if (bad.length > 0) { report.kept.push({ text: t.text, reason: `LLM 변환 검사 실패: ${bad.join(', ')}` }); return; }
      apply(t, after, 'llm');
    });
  }
  for (const t of rest.slice(MAX_LLM_CALLS * LLM_BATCH)) report.kept.push({ text: t.text, reason: 'LLM 호출 한도' });
  return report;
}
