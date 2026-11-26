import { describe, expect, it } from 'vitest';
import { findDefaultConflicts, findDefaultConflictsDetailed, isTenseNote, tenseDistortReason, versionQualifier } from './tense.js';
import type { Draft } from './write-types.js';

const REAL = '이 과정에서 gpu_memory_utilization 기본값 0.92로 설정해 추정 오차를 흡수할 8%의 여유 공간을 남겼습니다.';
const NOTE = 'S3 원문이 이전 기본값 0.92와 8% 여유 공간을 직접 서술';

const draftOf = (...sents: string[]): Draft => ({
  title: 't',
  sections: [{ factIds: [], paragraphs: sents.map((text) => [{ text, cardIds: [] }]) }],
});

describe('tenseDistortReason', () => {
  it('실측: note가 이전 기본값을 말하는데 과거 표지 없는 문장은 시점 왜곡', () => {
    expect(tenseDistortReason(REAL, NOTE)).toMatch(/distorted\(시점 왜곡\)/);
  });
  it('원문 quote가 이전 상태 구문 + 같은 설정의 새 값을 함께 말하면 잡는다', () => {
    expect(tenseDistortReason(REAL, '원문과 일치', 'Previously the default was 0.92, leaving 8% headroom; now the default is 1.0')).toMatch(/시점 왜곡/);
    expect(tenseDistortReason(REAL, '원문과 일치', 'Previously gpu_memory_utilization defaulted to 0.92 but it now defaults to 1.0.')).toMatch(/시점 왜곡/);
  });
  it('quote에 이전 구문만 있고 새 값이 없으면 통과', () => {
    expect(tenseDistortReason(REAL, '원문과 일치', 'Previously gpu_memory_utilization defaulted to 0.92, leaving 8% headroom')).toBeNull();
  });
  it('회차 2 QA #1: 첫 수치만 이전 값 — 옛값·새값 함께 note의 새값 문장, 다른 값을 가리키는 기존 표현은 통과', () => {
    expect(tenseDistortReason('gpu_memory_utilization 0.92를 명시하면 8% 여유가 남습니다.', '기존 기본값 1.0과 달리 0.92로 설정하면 8% 여유가 남는다')).toBeNull();
    expect(tenseDistortReason('현재 gpu_memory_utilization 기본값은 1.0입니다.', '기존 기본값 0.92에서 1.0으로 변경')).toBeNull();
    expect(tenseDistortReason('gpu_memory_utilization 기본값이 1.0입니다.', 'S3: 이전 기본값 0.92였고 새 기본값 1.0')).toBeNull();
    expect(tenseDistortReason(REAL, NOTE)).toMatch(/리뷰어 메모는/);
  });
  it('회차 2 QA #5: quote 유래 사유는 원문 구절로 표기', () => {
    expect(tenseDistortReason(REAL, 'n', 'Previously the default was 0.92; now the default is 1.0')).toMatch(/원문 구절은/);
  });
  it('회차 3 QA #1: 수치가 기본값으로 쓰인 문장만 — 명시 설정·다른 역할은 통과, 실측은 검출', () => {
    const explicit = 'vLLM에서 --gpu-memory-utilization 0.92를 명시적으로 설정하면 예산이 92%로 제한된 상태에서 측정된 그래프 메모리를 차감합니다.';
    expect(tenseDistortReason(explicit, 'S3 원문은 이전 기본값 0.92였고 새 기본값 1.0을 서술')).toBeNull();
    expect(tenseDistortReason('16 토큰 블록 크기에서는 같은 프롬프트에서 32 토큰을 재사용할 수 있습니다.', '이전 기본값은 16이었습니다')).toBeNull();
    expect(tenseDistortReason('gpu_memory_utilization 기본값 0.92로 설정해 8%의 여유 공간을 남겼습니다.', NOTE)).toMatch(/시점 왜곡/);
    expect(tenseDistortReason('기본값 0.92로 8% 여유를 남깁니다.', 'n', 'Previously the default was 0.92; now the default is 1.0')).toMatch(/시점 왜곡/);
    expect(tenseDistortReason(explicit, 'n', 'Previously the default was 0.92; now the default is 1.0')).toBeNull();
  });
  it('회차 3 QA #3: 단위가 다르면 다른 값("0.92초" ≠ "0.92")', () => {
    expect(tenseDistortReason('워밍업 단계에서 기본값 0.92초가 걸립니다.', '이전 기본값 0.92를 서술')).toBeNull();
    expect(tenseDistortReason('워밍업 단계에서 0.92초가 걸립니다.', '이전 기본값 0.92초를 서술')).toBeNull(); // 기본값 문맥 아님
    expect(tenseDistortReason('기본값 0.92초로 대기합니다.', '이전 기본값 0.92초였다')).toMatch(/시점 왜곡/);
    expect(findDefaultConflictsDetailed(draftOf('timeout_x 기본값은 0.92초입니다.', 'timeout_x 기본값은 0.92입니다.')).unresolved).toHaveLength(1);
  });
  it('isTenseNote:시점 또는 이전/기존 (기본)값 뒤 수치일 때만', () => {
    expect(isTenseNote('S3 원문이 이전 기본값 0.92를 서술')).toBe(true);
    expect(isTenseNote('이전 값을 현재 시점으로 씀')).toBe(true);
    expect(isTenseNote('기존 값과 비교해 조건이 원문에 없음')).toBe(false);
    expect(isTenseNote('두 별개 사실을 조건문으로 엮음')).toBe(false);
  });
  it('오탐 방지(QA 재현 1~3): 과거형 조건문·과거형 관용·"기존 문서" 담화 지시', () => {
    expect(
      tenseDistortReason('vLLM에서 --gpu-memory-utilization 0.92를 명시적으로 설정하면 예산이 92%로 제한됩니다.', 'S3 원문이 0.92 설정 시 92% 예산 제한을 서술', 'If gpu_memory_utilization was set to 0.92, the budget is capped at 92%.')
    ).toBeNull();
    expect(
      tenseDistortReason('주요 Docker 이미지는 CUDA 13.0을 사용하며, 별도로 ROCm 10.0, CPU, XPU 변형 이미지도 제공됩니다.', 'S2가 CUDA 13.0과 ROCm 10.0 이미지를 서술', 'ROCm 7.2 images were removed, so use the ROCm 10.0 image; CUDA 13.0 images remain.')
    ).toBeNull();
    expect(tenseDistortReason('gpu_memory_utilization 기본값은 1.0이고 8% 여유를 남깁니다.', '기존 문서가 기본값 1.0과 8% 여유 공간을 서술')).toBeNull();
  });
  it('과거 표지가 있는 문장은 통과', () => {
    expect(tenseDistortReason('이전 기본값은 0.92였습니다.', NOTE)).toBeNull();
    expect(tenseDistortReason('이전에는 gpu_memory_utilization 기본값 0.92로 8%의 여유 공간을 남겼습니다.', NOTE)).toBeNull();
  });
  it('변화 서술(에서 → 로)은 통과', () => {
    expect(tenseDistortReason('gpu_memory_utilization 기본값이 0.92에서 1.0으로 변경되었습니다.', NOTE)).toBeNull();
  });
  it('note의 이전 표현이 문장 수치와 무관하면 통과(오탐 방지)', () => {
    expect(tenseDistortReason('v0.34.0에서는 워밍업이 끝난 뒤 실제 남은 메모리를 측정합니다.', 'S3가 이전 추정 방식, 새로운 측정 방식을 직접 서술')).toBeNull();
    expect(tenseDistortReason('캐시 크기를 워밍업 후 결정합니다.', NOTE)).toBeNull();
  });
  it('신호어 없는 note는 통과', () => {
    expect(tenseDistortReason(REAL, 'S3 원문과 직접 일치')).toBeNull();
  });
});

describe('findDefaultConflicts', () => {
  it('실측: 같은 설정의 서로 다른 현재형 기본값 쌍은 뒤 문장에 사유', () => {
    const d = draftOf('gpu_memory_utilization 기본값이 1.0으로 변경되어 기존 설정과 충돌할 수 있습니다.', REAL);
    const m = findDefaultConflicts(d, ['Previously gpu_memory_utilization defaulted to 0.92; now gpu_memory_utilization defaults to 1.0']);
    expect([...m.keys()]).toEqual(['0:1:0']);
    expect(m.get('0:1:0')![0]).toMatch(/시점 왜곡.*1 \/ 0\.92|0\.92 \/ 1|근거 원문은 1을/);
  });
  it('시점 표지가 있으면 통과', () => {
    const d = draftOf('gpu_memory_utilization 기본값이 1.0으로 변경되었습니다.', '이전 gpu_memory_utilization 기본값은 0.92였습니다.');
    expect(findDefaultConflicts(d).size).toBe(0);
  });
  it('QA 재현 4: 근거 원문이 새 값을 말하면 정답 문장이 아니라 틀린 문장(앞이든 뒤든)에만 사유', () => {
    const hints = ['Previously gpu_memory_utilization defaulted to 0.92; now gpu_memory_utilization defaults to 1.0 in v0.34.0'];
    const wrongFirst = findDefaultConflicts(draftOf(REAL, 'gpu_memory_utilization 기본값이 1.0으로 변경되었습니다.'), hints);
    expect([...wrongFirst.keys()]).toEqual(['0:0:0']);
    const three = findDefaultConflicts(draftOf('gpu_memory_utilization 기본값이 1.0으로 변경되었습니다.', REAL, REAL), hints);
    expect([...three.keys()]).toEqual(['0:1:0', '0:2:0']);
    expect(three.get('0:1:0')).toHaveLength(1);
  });
  it('회차 3 QA #2: vLLM x.y.z 표기·"x.y.z에서는" 버전 한정 쌍은 충돌 아님', () => {
    const d = draftOf('vLLM 0.34.0에서 --block-size 기본값은 64입니다.', 'vLLM 0.33.0에서 --block-size 기본값은 16입니다.');
    expect([...findDefaultConflicts(d, ['In v0.34.0 the --block-size default is 64 tokens.']).keys()]).toEqual([]);
    expect(findDefaultConflictsDetailed(draftOf('0.34.0에서는 --block-size 기본값이 64입니다.', '0.33.0에서는 --block-size 기본값이 16입니다.')).unresolved).toHaveLength(0);
    expect(versionQualifier('v0.34와 vLLM 0.34.0')).toBe(versionQualifier('0.34.0에서는'));
    expect(versionQualifier('기본값 0.92로 설정')).toBe('');
  });
  it('근거 절 매칭은 부분 문자열이 아니다("1"이 "16"에 걸리지 않음)', () => {
    const d = draftOf('--block-size 기본값은 1입니다.', '--block-size 기본값은 64입니다.');
    expect(findDefaultConflicts(d, ['--block-size default is 16']).size).toBe(0);
  });
  it('근거로 못 가리면 사유를 달지 않고 기록만(unresolved)', () => {
    const r = findDefaultConflictsDetailed(draftOf('gpu_memory_utilization 기본값이 1.0으로 변경되었습니다.', REAL, REAL));
    expect(r.flagged.size).toBe(0);
    expect(r.unresolved).toHaveLength(1);
    expect(r.unresolved[0]).toMatchObject({ name: 'gpu_memory_utilization' });
    expect(r.unresolved[0].values.sort()).toEqual(['0.92', '1']);
  });
  it('QA 재현 4(회차 2): 근거에 옛값만 있으면 맞는 새 값 문장이 아니라 옛값 문장을 지목', () => {
    const d = draftOf('gpu_memory_utilization 기본값은 0.92입니다.', '현재 gpu_memory_utilization 기본값은 1.0입니다.');
    expect([...findDefaultConflicts(d, ['Previously the default for gpu_memory_utilization was 0.92.']).keys()]).toEqual(['0:0:0']);
    expect(findDefaultConflicts(d, ['Previously the default was 0.92.']).size).toBe(0);
  });
  it('버전 한정이 서로 다르면 충돌이 아니다(한쪽만 한정이면 비교)', () => {
    expect(findDefaultConflicts(draftOf('v0.33의 --block-size 기본값은 16입니다.', 'v0.34의 --block-size 기본값은 64입니다.')).size).toBe(0);
    expect(findDefaultConflictsDetailed(draftOf('0.33 버전의 --block-size 기본값은 16입니다.', '새 버전의 --block-size 기본값은 64입니다.')).unresolved).toHaveLength(0);
    expect(findDefaultConflictsDetailed(draftOf('v0.34에서 --block-size 기본값은 64입니다.', '--block-size 기본값은 16입니다.')).unresolved).toHaveLength(1);
  });
  it('QA 재현 5: 문자열·true/false 기본값도 비교', () => {
    expect(findDefaultConflictsDetailed(draftOf('enable_prefix_caching 기본값은 true입니다.', 'enable_prefix_caching 기본값 false로 둡니다.')).unresolved).toHaveLength(1);
    expect(findDefaultConflictsDetailed(draftOf('attention_backend 기본값은 auto입니다.', 'attention_backend 기본값 FlashInfer로 설정됩니다.')).unresolved).toHaveLength(1);
    // 근거가 true를 현재 값으로 말하면 false 문장만 위반
    expect([...findDefaultConflicts(draftOf('enable_prefix_caching 기본값은 true입니다.', 'enable_prefix_caching 기본값 false로 둡니다.'), ['enable_prefix_caching is true by default']).keys()]).toEqual(['0:1:0']);
    expect(findDefaultConflicts(draftOf('enable_prefix_caching 기본값은 true입니다.', 'enable_prefix_caching 기본값 true로 둡니다.')).size).toBe(0);
  });
  it('같은 값이거나 다른 설정이면 통과', () => {
    expect(findDefaultConflicts(draftOf('max_num_seqs 기본값은 256입니다.', 'max_num_seqs 기본값 256으로 둡니다.')).size).toBe(0);
    expect(findDefaultConflicts(draftOf('--block-size 기본값이 64로 설정됩니다.', 'max_num_seqs 기본값은 256입니다.')).size).toBe(0);
  });
  it('플래그·밑줄 이름은 정규화해 같은 설정으로 본다', () => {
    const d = draftOf('--block-size 기본값은 64입니다.', 'block_size 기본값은 16입니다.');
    expect(findDefaultConflictsDetailed(d).unresolved).toHaveLength(1);
  });
});
