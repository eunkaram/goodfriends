import { describe, it, expect } from 'vitest';
import { describeDiscardReason, summarizeDiscardReasons } from './summary.js';

describe('폐기 사유 요약', () => {
  it('기계 코드를 한국어로, 길면 자르고, 여러 건은 "외 N건"', () => {
    expect(describeDiscardReason('no-topic')).toBe('고를 주제가 없음');
    expect(describeDiscardReason('deadline')).toBe('제한 시간 초과');
    expect(describeDiscardReason('research-failed: 사용 가능한 원문 1건 < 3건')).toBe('자료 수집 실패: 사용 가능한 원문 1건 < 3건');
    expect(describeDiscardReason('x'.repeat(200)).length).toBe(70);
    expect(summarizeDiscardReasons(['no-topic'])).toBe('고를 주제가 없음');
    expect(summarizeDiscardReasons(['a', 'b', 'c', 'd'])).toBe('a; b 외 2건');
    expect(summarizeDiscardReasons([])).toBe('사유 없음');
  });
  it('단일 출처 폐기 사유가 요약에 그대로 보인다', () => {
    expect(summarizeDiscardReasons(['인용된 서로 다른 출처(도메인)가 1곳 < 2곳 (단일 출처 글은 폐기: huggingface.co)'])).toContain('1곳 < 2곳');
  });
});
