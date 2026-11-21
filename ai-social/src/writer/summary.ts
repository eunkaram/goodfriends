/** 세션·실행 요약용: discarded 사유(기계 코드 포함)를 짧은 한국어 한 줄로 만든다. */

const PREFIX_LABEL: [RegExp, string][] = [
  [/^no-topic$/, '고를 주제가 없음'],
  [/^deadline$/, '제한 시간 초과'],
  [/^llm-limit$/, 'LLM 호출 상한 초과'],
  [/^research-failed:\s*(.*)$/, '자료 수집 실패: $1'],
  [/^outline-failed:\s*(.*)$/, '개요 생성 실패: $1'],
  [/^compose-failed:\s*(.*)$/, '본문 작성 실패: $1'],
  [/^review-parse-failed:\s*(.*)$/, '검수 응답 오류: $1'],
  [/^review-failed$/, '검수 통과 실패'],
  [/^repeated-title:\s*(.*)$/, '최근 글과 제목 중복: $1'],
  [/^final-gate:\s*(.*)$/, '최종 검사 탈락: $1'],
  [/^pipeline-error:\s*(.*)$/, '파이프라인 오류: $1'],
];

export function describeDiscardReason(reason: string, maxLen = 70): string {
  let out = reason.trim();
  for (const [re, label] of PREFIX_LABEL) {
    if (re.test(out)) {
      out = out.replace(re, label);
      break;
    }
  }
  return out.length > maxLen ? `${out.slice(0, maxLen - 1)}…` : out;
}

/** 사유 목록 → "사유1; 사유2 외 3건". 비면 '사유 없음'. */
export function summarizeDiscardReasons(reasons: string[], maxShown = 2): string {
  if (reasons.length === 0) return '사유 없음';
  const shown = reasons.slice(0, maxShown).map((r) => describeDiscardReason(r));
  return shown.join('; ') + (reasons.length > maxShown ? ` 외 ${reasons.length - maxShown}건` : '');
}
