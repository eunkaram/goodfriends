/**
 * ai-social-command-token: 실측(pfDlGcIHonQ, ollama.com/blog/mlx-performance)의 코드 줄 `<엔진> run gemma4:12b-mlx`가
 * 원문에 글자 그대로 있는데 이름 토큰 'b-mlx'(태그 오분리)로 거절→산문→삭제되고 예고 문장만 남은 문제의 회귀 테스트 (LLM·네트워크 모킹)
 */
import { describe, it, expect } from 'vitest';
import { commandSupport, commandViolations, extractTokens, machineCheck, verifyDraft } from './verify.js';
import { splitCommandFragments } from './context-fragment.js';
import { buildCardRefs } from './write-types.js';
import { extractArticle, isSingleWordCommand } from './fetch-article.js';
import { isCommandAnnouncement, removeDanglingAnnouncements } from './quality.js';
import { makeBundle, mockLlm, persona, sys, usr } from './write-fixtures.js';
import type { Draft, DraftSentence } from './write-types.js';

const S = (text: string, cardIds: string[] = [], extra: Partial<DraftSentence> = {}): DraftSentence => ({ text, cardIds, ...extra });
const flat = (d: Draft) => d.sections.flatMap((sec) => sec.paragraphs.flat()).map((s) => s.text);

const CMD = 'ollama run gemma4:12b-mlx';
const CMD2 = 'ollama launch pi --model gemma4:12b-mlx';
const QUOTE = `To run models with Ollama’s MLX engine, download the latest version of Ollama, then run a model: ${CMD}`;
const ANNOUNCE = 'MLX 엔진으로 모델을 실행하려면 최신 버전의 Ollama를 다운로드한 후 특정 명령어를 사용합니다.';

// 원문 HTML 조각(perf.html의 "Get started" 절 구조 그대로 + Readability가 본문으로 보도록 문단 보강)
const FILLER = '<p>Ollama saves state at the points where a conversation is likely to branch, so a follow-up or a regenerated response only needs to process the new direction instead of the whole conversation again.</p>';
const HTML = `<!doctype html><html><head><title>Ollama's highest performance on Apple Silicon yet with MLX</title></head><body><article>
<h1>Ollama's highest performance on Apple Silicon yet with MLX</h1>
${FILLER}${FILLER}${FILLER}
<h2 id="get-started">Get started</h2>
<p>To run models with Ollama&rsquo;s MLX engine, <a href="https://ollama.com/download">download</a> the latest version of Ollama, then run a model:</p>

<pre><code>${CMD}
</code></pre>

<p>For use in a coding agent, use <code>ollama launch</code>:</p>

<pre><code>${CMD2}
</code></pre>
${FILLER}
</article></body></html>`;

describe('모델 태그 토큰 추출', () => {
  it("'gemma4:12b-mlx'는 한 이름으로 뽑히고 'b-mlx'·'12'로 갈라지지 않는다", () => {
    const toks = extractTokens(CMD);
    expect(toks.map((t) => t.value)).toContain('gemma4:12b-mlx');
    expect(toks.map((t) => t.value)).not.toContain('b-mlx');
    expect(toks.filter((t) => t.kind === 'number')).toEqual([]);
    const toks2 = extractTokens('gemma4:12b-mlx 태그를 쓴다');
    expect(toks2.map((t) => t.value)).not.toContain('b-mlx');
  });
  it('수치로 시작하는 태그 조각(12b-mlx)·긴 양자화 태그도 통째로 센다', () => {
    expect(extractTokens('12b-mlx 태그').map((t) => t.value)).toEqual(['12b-mlx']);
    expect(extractTokens('llama3:8b-instruct-q4_K_M 모델').map((t) => t.value)).toEqual(['llama3:8b-instruct-q4_K_M']);
  });
  it('일반 콜론 표기·시각·URL은 건드리지 않는다', () => {
    expect(extractTokens('note:foo 라고 적는다').map((t) => t.value)).toEqual([]);
    expect(extractTokens('https://example.com/a-b 에서').map((t) => t.value)).not.toContain('b-mlx');
  });
  it('원문에 태그가 있으면 통과, 없는 태그(다른 수치)는 여전히 걸린다', () => {
    expect(machineCheck(CMD, [QUOTE])).toEqual([]);
    expect(machineCheck('ollama run gemma4:99b-mlx', [QUOTE])).toEqual(['이름 "gemma4:99b-mlx"']);
  });
});

describe('원문 HTML 코드 블록 추출·코드 줄 대조', () => {
  const art = extractArticle(HTML, 'https://ollama.com/blog/mlx-performance')!;
  it('코드 블록 줄이 원문 텍스트의 독립된 줄이고 commands에도 보존된다', () => {
    expect(art).not.toBeNull();
    expect(art.text.split('\n')).toContain(CMD);
    expect(art.commands).toEqual(expect.arrayContaining([CMD, CMD2, 'ollama launch']) as string[]);
    // 공백 있는 인라인 코드(ollama launch)는 후보. 한 단어 인라인 코드는 명령 꼴(알려진 CLI·경로·소문자 하이픈 식별자)일 때만 후보(회차 2·3)
  });
  it('commandViolations: 원문 줄·프롬프트 기호·공백 차이는 통과, 원문에 없는 명령은 거절', () => {
    expect(commandViolations(`$ ${CMD}`, [art.text])).toEqual([]);
    expect(commandViolations(`$   ${CMD.replace(' run ', '  run  ')}`, [art.text])).toEqual([]);
    expect(commandViolations(`$ ${CMD}`, ['flattened text only'], art.commands)).toEqual([]);
    expect(commandViolations('$ ollama run gemma4:99b-mlx', [art.text], art.commands)).not.toEqual([]);
    expect(commandViolations('$ ollama run gemma4', [art.text], art.commands)).not.toEqual([]);
  });
});

describe('verifyDraft: 원문에 있는 코드 줄 유지 / 없는 명령 거절 / 예고 문장 정리', () => {
  const art = extractArticle(HTML, 'https://ollama.com/blog/mlx-performance')!;
  function bundle(sourceText: string, commands?: string[]) {
    const b = makeBundle();
    b.sources[0].text = sourceText;
    if (commands) b.sources[0].commands = commands;
    b.facts[0] = { ...b.facts[0], claim: 'MLX 엔진으로 모델을 실행하려면 최신 Ollama를 받고 모델을 실행한다', quote: QUOTE };
    return b;
  }
  const llm = () =>
    mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\](.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[3].trim(), cardIds: [], factual: true, noNewClaim: true, verdict: 'supported', note: 'n' })) });
      }
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      return undefined;
    });
  const draftOf = (code: string, cards = ['F1']): Draft => ({
    title: 'Ollama MLX 실행 확인',
    sections: [{ factIds: ['F1', 'F2', 'F3'], paragraphs: [[S(ANNOUNCE, ['F1'])], [S(`$ ${code}`, cards, { code: true })]] }],
  });

  it('원문에 글자 그대로 있는 코드 줄은 태그 때문에 거절되지 않고 예고 문장과 함께 남는다(실측)', async () => {
    const r = await verifyDraft(bundle(art.text), draftOf(CMD), persona, { llm: llm(), style: null });
    expect(flat(r.draft)).toEqual(expect.arrayContaining([`$ ${CMD}`, ANNOUNCE]));
    expect(r.review.fixes.filter((f) => f.before === `$ ${CMD}`)).toEqual([]);
  });
  it('출처 텍스트가 한 줄로 접혀도 소스 commands에 있으면 유지된다', async () => {
    const r = await verifyDraft(bundle(art.text.replace(/\n/g, ' '), art.commands), draftOf(CMD), persona, { llm: llm(), style: null });
    expect(flat(r.draft)).toContain(`$ ${CMD}`);
  });
  it('인용 카드가 다른 출처를 가리켜도 다른 출처 원문에 있는 명령 줄은 유지된다', async () => {
    const b = bundle(art.text);
    // F3은 makeBundle의 다른 출처 카드
    const r = await verifyDraft(b, draftOf(CMD, ['F3']), persona, { llm: llm(), style: null });
    expect(flat(r.draft)).toContain(`$ ${CMD}`);
  });
  it('원문에 없는 명령은 기존대로 거절되고(삭제) 코드 줄이 사라진 예고 문장도 함께 정리된다', async () => {
    const r = await verifyDraft(bundle(art.text), draftOf('ollama run gemma4:99b-mlx'), persona, { llm: llm(), style: null });
    expect(flat(r.draft).join('\n')).not.toContain('99b-mlx');
    expect(flat(r.draft)).not.toContain(ANNOUNCE);
  });
});

describe('명령 예고 문장 판별(실측 문장)', () => {
  it("'특정 명령어를 사용합니다' 예고는 다음에 명령 줄이 없으면 삭제, 있으면 유지", () => {
    expect(isCommandAnnouncement(ANNOUNCE)).toBe(true);
    expect(isCommandAnnouncement('Ollama 서버는 재시작하기 전까지 이전 바이너리를 유지합니다.')).toBe(false);
    const drop: Draft = { title: 'T', sections: [{ factIds: ['F1'], paragraphs: [[S(ANNOUNCE, ['F1'])], [S('업데이트 뒤에는 서버를 다시 시작해야 합니다.', ['F1'])]] }] };
    expect(removeDanglingAnnouncements(drop)).toEqual([ANNOUNCE]);
    const keep: Draft = { title: 'T', sections: [{ factIds: ['F1'], paragraphs: [[S(ANNOUNCE, ['F1'])], [S(`$ ${CMD}`, ['F1'], { code: true })]] }] };
    expect(removeDanglingAnnouncements(keep)).toEqual([]);
  });
});

describe('회차 2: 좁힌 규칙·출처 보강·한 단어 인라인 코드', () => {
  it('#1 예고 정규식은 문장 끝이 순수 예고일 때만: 조건·결과 문장은 예고가 아니다', () => {
    for (const t of ['해당 명령을 입력하면 설치됩니다.', '특정 명령을 실행하면 문제가 됩니다.', '해당 명령을 실행하면 값이 바뀝니다.', '해당 명령을 실행하면 캐시가 초기화됩니다.']) expect(isCommandAnnouncement(t), t).toBe(false);
    for (const t of [ANNOUNCE, '특정 명령어를 사용하면 됩니다.', '필요한 명령을 입력하세요.']) expect(isCommandAnnouncement(t), t).toBe(true);
  });
  it("#2 콜론 태그 묶기는 오른쪽이 모델 태그 꼴·왼쪽이 소문자 식별자일 때만: 'Ollama:0.40.0'·'note:foo'·'localhost:8080'은 기존대로", () => {
    expect(extractTokens('Ollama:0.40.0에서').map((t) => [t.kind, t.value])).toEqual([['version', '0.40.0'], ['name', 'Ollama']]);
    expect(machineCheck('Ollama:0.40.0에서 기본값입니다', ['Ollama v0.40.0 changes the default'])).toEqual([]);
    expect(extractTokens('note:foo').map((t) => t.value)).toEqual([]);
    expect(extractTokens('localhost:8080').map((t) => t.value)).not.toContain('localhost:8080');
    for (const tag of ['gemma4:12b-mlx', 'llama3:latest', 'llama3:8b-instruct-q4_K_M', 'qwen3:fp16']) expect(extractTokens(`ollama run ${tag}`).map((t) => t.value), tag).toContain(tag);
  });

  const art = extractArticle(HTML, 'https://ollama.com/blog/mlx-performance')!;
  function bundle2() {
    const b = makeBundle();
    b.sources[0].text = art.text;
    b.facts[0] = { ...b.facts[0], claim: 'MLX 엔진으로 모델을 실행하려면 최신 Ollama를 받고 모델을 실행한다', quote: QUOTE };
    return b;
  }
  const llm2 = () =>
    mockLlm((m) => {
      if (sys(m).includes('사실 확인 검수자')) return JSON.stringify({ results: [1, 2, 3].map((n) => ({ id: `F${n}`, supported: true })) });
      if (sys(m).includes('팩트체크 리뷰어')) {
        const lines = [...usr(m).matchAll(/^(\d+)\. \(([^)]*)\) \[근거: [^\]]*\](.*)$/gm)];
        return JSON.stringify({ reviews: lines.map((l) => ({ i: Number(l[1]), sentence: l[3].trim(), cardIds: [], factual: true, noNewClaim: true, verdict: 'supported', note: 'n' })) });
      }
      if (sys(m).includes('고치는 중')) return JSON.stringify({ action: 'delete' });
      return undefined;
    });
  it('#3 인용 카드 출처에 없고 다른 출처에만 있는 명령 줄은 그 출처가 srcIds에 보강된다(출처 표기 일치)', async () => {
    const d: Draft = { title: 'Ollama MLX 실행 확인', sections: [{ factIds: ['F1', 'F2', 'F3'], paragraphs: [[S(ANNOUNCE, ['F1'])], [S(`$ ${CMD}`, ['F3'], { code: true })]] }] };
    const r = await verifyDraft(bundle2(), d, persona, { llm: llm2(), style: null });
    const code = r.draft.sections.flatMap((sec) => sec.paragraphs.flat()).find((x) => x.code)!;
    expect(code.text).toBe(`$ ${CMD}`);
    expect(code.srcIds).toContain('S1');
  });
  it('#3 산문 조각 승격(commandSupport 경로)도 같은 규칙: 다른 출처에서 찾으면 코드 줄로 승격하고 그 출처를 기록, 어디에도 없으면 삭제', async () => {
    // 코드 줄 경로(verifyDraft)와 산문 조각 경로(splitCommandFragments → commandSupport)가 같은 규칙을 쓴다
    const b = bundle2();
    const cards = buildCardRefs(b);
    expect(commandSupport(CMD, ['F1'], [], cards, b.sources, 'T')).toBe(''); // 인용 카드 출처에 있음 → 보강 불필요
    expect(commandSupport(CMD, ['F3'], [], cards, b.sources, 'T')).toBe('S1'); // 다른 출처에서만 → 그 출처 기록
    expect(commandSupport(CMD, ['F3'], ['S1'], cards, b.sources, 'T')).toBe(''); // 이미 [S1] 근거
    expect(commandSupport('ollama run gemma4:99b-mlx', ['F3'], [], cards, b.sources, 'T')).toBeNull();
    const d: Draft = { title: 'T', sections: [{ factIds: ['F3'], paragraphs: [[S('논문은 새 방법이 MMLU에서 개선됐다고 보고한다.', ['F3'])], [S(CMD, ['F3'])]] }] };
    const fixes = splitCommandFragments(d, (cmd, x, s) => {
      const sup = commandSupport(cmd, x.cardIds.length > 0 ? x.cardIds : d.sections[s].factIds, x.srcIds ?? [], cards, b.sources, d.title);
      if (sup === null) return false;
      if (sup) x.srcIds = [...(x.srcIds ?? []), sup];
      return true;
    });
    expect(fixes.map((f) => f.action)).toEqual(['code']);
    const code = d.sections[0].paragraphs.flat().find((x) => x.code)!;
    expect(code.srcIds).toContain('S1');
  });
  it('#4 한 단어 인라인 code도 명령 형태(하이픈·슬래시·점 또는 알려진 CLI)면 commands에 보존, 버전·일반 낱말은 아니다', () => {
    const html = `<!doctype html><html><head><title>GPU tips</title></head><body><article><h1>GPU tips</h1>${FILLER}${FILLER}${FILLER}
<p>Check the GPU with <code>nvidia-smi</code>, the <code>docker</code> CLI, the <code>./run.sh</code> script, version <code>0.40.0</code> and the word <code>latency</code>.</p>${FILLER}</article></body></html>`;
    const a = extractArticle(html, 'https://example.com/gpu')!;
    expect(a.commands).toEqual(expect.arrayContaining(['nvidia-smi', 'docker', './run.sh']) as string[]);
    expect(a.commands).not.toContain('0.40.0');
    expect(a.commands).not.toContain('latency');
  });
  it('회차 3 #2: 버전·약어·대문자 제품명·일반 하이픈 낱말은 한 단어 명령이 아니다', () => {
    for (const t of ['v1.2.3', 'e.g.', 'Node.js', 'open-source', '0.40.0', 'latency', 'Docker']) expect(isSingleWordCommand(t), t).toBe(false);
    for (const t of ['nvidia-smi', 'docker', './run.sh', '/usr/bin/env', 'gpt-4o']) expect(isSingleWordCommand(t), t).toBe(true);
  });
  it('회차 3 #3: 예고는 주어 없는 문장만. 명령 앞에 주어가 있으면 사실 서술, "사용하는 것이 좋습니다/사용할 수 있습니다"는 예고', () => {
    for (const t of ['서버는 해당 명령을 실행합니다.', '이 도구가 특정 명령을 사용합니다.']) expect(isCommandAnnouncement(t), t).toBe(false);
    for (const t of ['해당 명령을 사용하는 것이 좋습니다.', '특정 명령을 사용할 수 있습니다.', ANNOUNCE]) expect(isCommandAnnouncement(t), t).toBe(true);
    const drop: Draft = { title: 'T', sections: [{ factIds: ['F1'], paragraphs: [[S('해당 명령을 사용하는 것이 좋습니다.', ['F1'])], [S('재시작은 별도 절차입니다.', ['F1'])]] }] };
    expect(removeDanglingAnnouncements(drop)).toEqual(['해당 명령을 사용하는 것이 좋습니다.']);
  });
});
