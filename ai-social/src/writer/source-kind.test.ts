import { describe, it, expect } from 'vitest';
import { detectSourceKind, findSourceKindMentions, sourceKindViolations } from './source-kind.js';
import { buildCardRefs } from './write-types.js';
import { makeBundle } from './write-fixtures.js';

describe('detectSourceKind', () => {
  it('URL로 출처 종류를 판별한다', () => {
    expect(detectSourceKind('https://huggingface.co/microsoft/Aion-1.0-Instruct-2.3B')).toBe('model-card');
    expect(detectSourceKind('https://huggingface.co/papers/2501.00001')).toBe('paper');
    expect(detectSourceKind('https://huggingface.co/blog/foo')).toBe('blog');
    expect(detectSourceKind('https://arxiv.org/abs/2501.00001')).toBe('paper');
    expect(detectSourceKind('https://github.com/ollama/ollama')).toBe('readme');
    expect(detectSourceKind('https://github.com/ollama/ollama/releases/tag/v0.1')).toBe('release-notes');
    expect(detectSourceKind('https://github.com/ollama/ollama/issues/1')).toBe('repo');
    expect(detectSourceKind('https://news.ycombinator.com/item?id=1')).toBe('discussion');
    expect(detectSourceKind('https://docs.example.com/guide')).toBe('docs');
    expect(detectSourceKind('https://openai.com/news/x', 'rss:openai')).toBe('blog');
    expect(detectSourceKind('https://a.example/post')).toBe('article');
  });
});

describe('sourceKindViolations (출처 종류 표현 대조)', () => {
  const bundle = makeBundle();
  // 근거 출처를 모델 카드로 바꾼 번들(F1·F2 = 모델 카드, F3 = 논문)
  bundle.facts[0].url = bundle.facts[1].url = bundle.sources[0].url = 'https://huggingface.co/microsoft/Aion-1.0-Instruct-2.3B';
  bundle.facts[2].url = bundle.sources[1].url = 'https://arxiv.org/abs/2501.00001';
  const cards = buildCardRefs(bundle);
  const c = (...ids: string[]) => ids.map((id) => cards.get(id)!);

  it('모델 카드 하나뿐인데 "릴리스 노트"라 쓰면 위반(Aion 사례)', () => {
    const v = sourceKindViolations('전체 데이터 중 약 6%는 다국어라고 릴리스 노트에 명시되어 있다.', c('F1'));
    expect(v).toHaveLength(1);
    expect(v[0]).toContain('릴리스 노트');
    expect(v[0]).toContain('모델 카드');
  });
  it('맞는 표현은 통과: 모델 카드↔모델 카드, 논문↔논문, README↔README', () => {
    expect(sourceKindViolations('모델 카드 상단 설명에 따르면 소형 모델이다.', c('F1'))).toEqual([]);
    expect(sourceKindViolations('논문에서는 12% 향상을 보고한다.', c('F3'))).toEqual([]);
  });
  it('여러 근거 중 하나라도 맞으면 통과, 모두 안 맞으면 위반', () => {
    expect(sourceKindViolations('논문과 모델 카드를 같이 보면', c('F1', 'F3'))).toEqual([]);
    expect(sourceKindViolations('README에 적혀 있다.', c('F1', 'F3')).length).toBe(1);
  });
  it('"문서"는 포괄 표현: 모델 카드·논문 근거에도 허용되지만 토론·뉴스 전용 근거엔 안 맞는다', () => {
    expect(sourceKindViolations('문서를 보면 지원한다고 한다.', c('F1'))).toEqual([]);
    const b2 = makeBundle();
    b2.facts[0].url = 'https://news.ycombinator.com/item?id=1';
    expect(sourceKindViolations('공식 문서에 나온다.', [buildCardRefs(b2).get('F1')!]).length).toBe(1);
  });
  it('종류를 말하지 않는 문장은 검사하지 않고, 근거 카드가 없는데 종류를 말하면 위반', () => {
    expect(sourceKindViolations('설치가 간단해 보인다.', c('F1'))).toEqual([]);
    expect(sourceKindViolations('README를 보면 그렇다.', [])).toHaveLength(1);
  });
  it('findSourceKindMentions: 여러 종류 표현을 찾는다', () => {
    expect(findSourceKindMentions('공식 블로그와 릴리스 노트, 논문을 봤다').map((m) => m.kind).sort()).toEqual(['blog', 'paper', 'release-notes']);
    expect(findSourceKindMentions('기사에서는').map((m) => m.kind)).toEqual(['news']);
  });
});

describe('출처 종류 표현 오탐 가드(QA 낮음 #4)', () => {
  it('초록색·abstract class·엔지니어 "기사"는 출처 종류 지칭이 아니다', () => {
    for (const t of ['배경이 초록색인 화면이 인상적이다.', '초록빛 로고를 쓴다.', 'abstract class를 상속해 구현한다.', 'an abstract method is required', '현업 기사들이 자주 쓰는 방법이다.', '엔지니어 기사님이 설치한다.']) {
      expect(findSourceKindMentions(t), t).toEqual([]);
    }
  });
  it('실제 출처 지칭은 그대로 잡는다(논문 초록, abstract, 뉴스 기사)', () => {
    expect(findSourceKindMentions('논문 초록에 따르면 그렇다.').map((m) => m.kind)).toContain('paper');
    expect(findSourceKindMentions('abstract를 보면 한계가 적혀 있다.').map((m) => m.kind)).toEqual(['paper']);
    expect(findSourceKindMentions('초록에는 방법이 적혀 있다.').map((m) => m.kind)).toEqual(['paper']);
    expect(findSourceKindMentions('뉴스 기사에 따르면 출시됐다.').map((m) => m.kind)).toEqual(['news']);
    expect(findSourceKindMentions('기사에 따르면 그렇다.').map((m) => m.kind)).toEqual(['news']);
    expect(findSourceKindMentions('관련 기사를 읽었다.').map((m) => m.kind)).toEqual(['news']);
  });
  it('오탐 표현이 들어 있어도 출처 종류 불일치 위반이 되지 않는다', () => {
    expect(sourceKindViolations('abstract class와 초록색 UI가 나온다.', [...buildCardRefs(makeBundle()).values()].slice(0, 1))).toEqual([]);
  });
});
