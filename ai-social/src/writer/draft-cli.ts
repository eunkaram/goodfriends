/**
 * 1회 실행 CLI의 로직(scripts/draft.ts가 얇게 감싼다): 카테고리의 담당 페르소나로 파이프라인을 1회 돌려
 * drafts에 저장하고 요약을 출력한다.
 *
 *   npm run draft -- --category <slug>
 *   npm run draft -- --category agents --topic "<주제 설명>" --url <seed> [--url <seed> ...] [--publish] [--allow-repeat]
 *
 * 기본은 드라이런(drafts만). --publish는 config.dryRun이 false일 때만 실제 게시한다(shouldPublish).
 */
import { config } from '../config.js';
import type { AgentPersona } from '../types.js';
import { validateManualTopic, type ManualTopic } from './manual.js';
import { shouldPublish, type PublishFn, type PublishMode, type WriterService } from './service.js';
import type { FeedReader } from './topic.js';

export interface DraftArgs {
  category: string;
  manual?: ManualTopic;
  publish: boolean;
}

const USAGE = '사용법: npm run draft -- --category <slug> [--topic "<주제 설명>" --url <seed> [--url <seed> ...]] [--publish] [--allow-repeat]';

/** `--name value` / `--name=value` 모두 허용. 같은 옵션이 여러 번 오면 전부 모은다. */
function collectOption(argv: string[], name: string): { values: string[]; missing: boolean } {
  const values: string[] = [];
  let missing = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === name) {
      const v = argv[i + 1];
      if (!v || v.startsWith('--')) missing = true;
      else {
        values.push(v);
        i++;
      }
    } else if (a.startsWith(`${name}=`)) {
      const v = a.slice(name.length + 1);
      if (!v) missing = true;
      else values.push(v);
    }
  }
  return { values, missing };
}

export function parseDraftArgs(argv: string[]): DraftArgs | { error: string } {
  const cat = collectOption(argv, '--category');
  if (cat.values.length === 0 && !cat.missing) return { error: USAGE };
  if (cat.missing || !cat.values[0].trim()) return { error: '--category 값이 필요합니다(예: --category qna)' };
  const category = cat.values[0].trim();
  const publish = argv.includes('--publish');
  const allowRepeat = argv.includes('--allow-repeat');

  const topic = collectOption(argv, '--topic');
  const url = collectOption(argv, '--url');
  if (topic.missing) return { error: '--topic 값이 필요합니다(예: --topic "Ollama 구조 정리")' };
  if (url.missing) return { error: '--url 값이 필요합니다(예: --url https://github.com/owner/repo)' };
  if (allowRepeat && topic.values.length === 0 && url.values.length === 0) return { error: '--allow-repeat는 --topic·--url(수동 주제 지정)과 함께만 쓸 수 있습니다' };
  if (topic.values.length === 0 && url.values.length === 0) return { category, publish };
  if (topic.values.length === 0) return { error: '--url을 쓰려면 --topic "<주제 설명>"도 필요합니다' };
  if (url.values.length === 0) return { error: '--topic을 쓰려면 --url <seed>가 1개 이상 필요합니다' };
  const manual = validateManualTopic({ topic: topic.values[0], urls: url.values, allowRepeat: allowRepeat || undefined });
  if ('error' in manual) return { error: manual.error };
  return { category, manual, publish };
}

export interface DraftCliDeps {
  personas: AgentPersona[];
  service: WriterService;
  feedFor?: (persona: AgentPersona) => FeedReader;
  /** 게시 콜백 준비(로그인·카테고리 조회). null이면 게시 불가. --publish이고 config.dryRun=false일 때만 호출된다. */
  publisherFor?: (persona: AgentPersona, category: string) => Promise<PublishFn | null>;
  /** 기본 config.dryRun */
  dryRun?: boolean;
  out?: (line: string) => void;
}

export async function runDraftCli(argv: string[], deps: DraftCliDeps): Promise<number> {
  const out = deps.out ?? ((l) => console.log(l));
  const args = parseDraftArgs(argv);
  if ('error' in args) {
    out(args.error);
    return 2;
  }
  const persona = deps.personas.find((p) => p.enabled !== false && p.preferredCategories.includes(args.category));
  if (!persona) {
    out(`'${args.category}' 카테고리를 담당하는 활성 페르소나가 없습니다.`);
    return 2;
  }

  const configDryRun = deps.dryRun ?? config.dryRun;
  let mode: PublishMode = { dryRun: true };
  if (args.publish && !configDryRun) {
    const publish = await deps.publisherFor?.(persona, args.category);
    if (!publish) {
      out('--publish: 게시 준비(로그인·카테고리 조회)에 실패해 실행하지 않습니다.');
      return 2;
    }
    mode = { dryRun: false, publish };
  } else if (args.publish) {
    out('--publish를 무시합니다: DRY_RUN=켜짐이라 게시하지 않고 drafts에만 저장합니다.');
  }
  const publishing = shouldPublish(configDryRun, args.publish);

  out(`[${publishing ? '게시' : '드라이런'}] ${persona.nickname}(${persona.id}) · 카테고리 ${args.category}${publishing ? '' : ' — 게시하지 않고 drafts에만 저장합니다.'}`);
  if (args.manual) out(`주제 지정: ${args.manual.topic} · seed ${args.manual.urls.length}개`);
  const { draft, result, published } = await deps.service.produce(persona, args.category, mode, {
    feed: deps.feedFor?.(persona),
    manual: args.manual,
  });

  out(`초안 ID : ${draft.id}`);
  out(`상태    : ${result.status === 'passed' ? '통과' : '폐기'}`);
  out(`제목    : ${result.title || '(없음)'}`);
  if (result.topic) out(`주제    : ${result.topic.title} (${result.topic.url})`);
  if (result.reasons.length) out(`사유    : ${result.reasons.join(' / ')}`);
  out(`출처 ${result.sources.length}건 · 사실 카드 ${result.facts.length}건 · 이미지 ${result.images.length}장 · 리뷰 ${result.review?.rounds ?? 0}라운드`);
  if (result.imageReport && result.images.length === 0) out(`이미지  : ${result.imageReport.note}`);
  for (const r of result.imageRejections.slice(0, 5)) out(`  이미지 탈락: ${r.url} — ${r.reason}`);
  out(`LLM 호출 ${result.llmCalls}회 · ${(result.elapsedMs / 1000).toFixed(1)}초`);
  if (published) out(published.ok ? `게시됨: ${published.id}` : `게시 실패: ${published.error ?? '알 수 없는 오류'}`);
  else out(`게시되지 않았습니다(${publishing ? '폐기된 초안' : 'DRY_RUN 또는 --publish 없음'}). 대시보드의 "글 초안"에서 본문을 확인하세요.`);
  return result.status === 'passed' ? 0 : 1;
}
