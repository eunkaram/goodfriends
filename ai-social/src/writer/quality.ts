/**
 * 글 마무리 품질 유틸(순수 함수): 제목 형식 검사, 마커 제거 뒤 공백·구두점 정리, 문장 끝 마침표 보정,
 * 근접 중복 문장 제거, 출처 도메인 수 계산. 새 사실을 만들지 않고 "없애거나 다듬기만" 한다.
 */
import type { Draft, DraftSentence } from './write-types.js';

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
  return out;
}

/** 소제목 위반 사유: 머리표·마크다운·번호 매김·너무 긴 줄(문서식 소제목 방지). */
export function headingViolations(heading: string): string[] {
  const t = heading.trim();
  const out: string[] = [];
  if (/^[\[【]/.test(t)) out.push('소제목 머리표 금지');
  if (/^\d+[.)]\s|^제?\s?\d+\s?[장절부]/.test(t)) out.push('소제목 번호 매김 금지');
  if (/[.。]$/.test(t)) out.push('소제목 끝 마침표 금지');
  if (t.length > 50) out.push('소제목이 너무 길다(50자 이하)');
  return out;
}

// ── 문장 정리 ───────────────────────────────────────────────────────

/** 마커 제거로 생긴 구두점 앞 공백·중복 공백 정리. */
export function tidyText(s: string): string {
  return s
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([.,;:!?。，！？])/g, '$1')
    .replace(/([.!?])\1{1,}(?=\s|$)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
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
  if (sentenceSimilarity(a, b) >= threshold) return true;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  return short.length >= 20 && long.includes(short);
}

export interface PolishReport {
  /** 근접 중복으로 제거된 문장 */
  removedDuplicates: { removed: string; keptSimilarTo: string }[];
  /** 공백·구두점·마침표가 보정된 문장 수 */
  tidied: number;
}

/**
 * 최종 다듬기(원본 불변): 문장 텍스트 공백·구두점 정리 + 종결 부호 보정 → 근접 중복 문장 제거(앞선 것을 남기고
 * 제거된 문장의 근거 카드는 남긴 문장에 합친다) → 빈 문단·섹션 정리.
 */
export function polishDraft(input: Draft): { draft: Draft; report: PolishReport } {
  const draft: Draft = JSON.parse(JSON.stringify(input));
  const report: PolishReport = { removedDuplicates: [], tidied: 0 };
  const kept: DraftSentence[] = [];

  for (const sec of draft.sections) {
    if (sec.heading) sec.heading = tidyText(sec.heading);
    for (const para of sec.paragraphs) {
      for (let i = 0; i < para.length; i++) {
        const s = para[i];
        const t = polishSentenceText(s.text);
        if (t !== s.text) report.tidied++;
        s.text = t;
      }
      for (let i = para.length - 1; i >= 0; i--) {
        if (!para[i].text) para.splice(i, 1);
      }
    }
    sec.paragraphs = sec.paragraphs.map((para) => {
      const out: DraftSentence[] = [];
      for (const s of para) {
        const dup = kept.find((k) => isNearDuplicate(k.text, s.text));
        if (dup) {
          for (const id of s.cardIds) if (!dup.cardIds.includes(id)) dup.cardIds.push(id);
          report.removedDuplicates.push({ removed: s.text, keptSimilarTo: dup.text });
          continue;
        }
        kept.push(s);
        out.push(s);
      }
      return out;
    });
  }
  draft.sections = draft.sections
    .map((sec) => ({ ...sec, paragraphs: sec.paragraphs.filter((p) => p.length > 0) }))
    .filter((sec) => sec.paragraphs.length > 0);
  return { draft, report };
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
