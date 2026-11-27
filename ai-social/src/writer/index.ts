/**
 * 글 작성 파이프라인 단일 진입점: ResearchBundle → 개요 → 본문 → 검증 → 결과.
 * 엔진 연결은 하지 않는다(호출부에서 LLM·페르소나를 주입해 쓴다).
 */
import { getBlogStyle, loadBlogStyles, pickFrame, type BlogStyle } from '../personas/blog-styles.js';
import type { AgentPersona } from '../types.js';
import { composeDraft, ComposeError } from './compose.js';
import { generateOutline, OutlineError, type Outline } from './outline.js';
import type { ResearchBundle } from './types.js';
import { verifyDraft, type ReviewReport } from './verify.js';
import { buildCardRefs, renderBody, type Draft, type WriterDeps } from './write-types.js';

export interface WriteResult {
  status: 'passed' | 'discarded';
  title: string;
  /** 플레인 텍스트 본문(끝에 "참고" + 출처 URL 줄). 내부 마커 없음. discarded여도 마지막 초안을 담는다(게시 금지). */
  body: string;
  usedSources: { url: string; title: string }[];
  review: ReviewReport;
  /** discarded 사유 */
  reasons: string[];
  outline: Outline | null;
  /** 검증을 거친 최종 초안(이미지 배치용). 개요·작성 실패 시 null. */
  draft: Draft | null;
}

const EMPTY_REVIEW: ReviewReport = { invalidCards: [], sentences: [], fixes: [], rounds: 0 };

export async function writePost(
  bundle: ResearchBundle,
  persona: AgentPersona,
  deps: WriterDeps & { now?: Date; /** 문체 프로필 덮어쓰기(테스트·프로브용) */ style?: BlogStyle }
): Promise<WriteResult> {
  // 문체 프로필: 페르소나 id로 content/blog-styles.json에서 읽는다(없으면 기본 문체로 쓰되 문체 기계 검사는 건너뛴다).
  const style = deps.style ?? getBlogStyle(persona.id);
  const verifyStyle = deps.style ?? loadBlogStyles()[persona.id] ?? null;
  const frame = pickFrame(style, bundle.topic.url);
  const fail = (reason: string, outline: Outline | null): WriteResult => ({
    status: 'discarded', title: outline?.title ?? '', body: '', usedSources: [], review: EMPTY_REVIEW, reasons: [reason], outline, draft: null,
  });

  const stage = <T>(name: string, fn: () => Promise<T>): Promise<T> => (deps.stage ? deps.stage(name, fn) : fn());
  let outline: Outline;
  try {
    outline = await stage('개요', () => generateOutline(bundle, persona, { ...deps, style, frame }));
  } catch (err) {
    if (err instanceof OutlineError) return fail(`outline-failed: ${err.message}`, null);
    throw err;
  }
  let draft;
  try {
    draft = await stage('본문 작성', () => composeDraft(bundle, outline, persona, { ...deps, style }));
  } catch (err) {
    if (err instanceof ComposeError) return fail(`compose-failed: ${err.message}`, outline);
    throw err;
  }

  const verified = await stage('검증', () => verifyDraft(bundle, draft, persona, { ...deps, style: verifyStyle }));
  const cards = buildCardRefs(bundle);
  const { body, usedUrls } = renderBody(verified.draft, cards, undefined, bundle.sources);
  const titleOf = new Map([...bundle.sources.map((x) => [x.url, x.title] as const), ...bundle.facts.map((f) => [f.url, f.sourceTitle] as const)]);
  return {
    status: verified.status,
    title: verified.draft.title,
    body,
    usedSources: usedUrls.map((url) => ({ url, title: titleOf.get(url) ?? '' })),
    review: verified.review,
    reasons: verified.reasons,
    outline,
    draft: verified.draft,
  };
}
