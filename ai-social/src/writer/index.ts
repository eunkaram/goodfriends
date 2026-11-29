/**
 * 글 작성 파이프라인 단일 진입점: ResearchBundle → 개요 → 본문 → 검증 → 결과.
 * 엔진 연결은 하지 않는다(호출부에서 LLM·페르소나를 주입해 쓴다).
 */
import { getBlogStyle, loadBlogStyles, pickFrame, type BlogStyle } from '../personas/blog-styles.js';
import type { AgentPersona } from '../types.js';
import { composeDraft, ComposeError } from './compose.js';
import { generateOutline, OutlineError, type Outline } from './outline.js';
import type { ResearchBundle } from './types.js';
import { OptionalSkipped } from './budget.js';
import { noteQaTimeSkip, runPostQa, type PostQaResult } from './post-qa.js';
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

  // 글 QA(ai-social-post-qa-loop): 검증을 통과한 완성 글을 게시 전에 통째로 검수 → 지적된 절만 고쳐 쓰고 재검수(최대 3회차).
  // 3회차 뒤 high가 남으면 게시 보류(discarded, 'qa-held: …', 초안은 그대로 담긴다). QA를 못 돌리면(호출·파싱 실패, 시간·예산 부족) 지금 글 그대로 통과.
  let result = verified;
  if (verified.status === 'passed') {
    const review = { ...verified.review };
    const qaStyle = verifyStyle;
    let qa: PostQaResult | null = null;
    const run = () => runPostQa(bundle, verified.draft, persona, deps, qaStyle, review);
    try {
      qa = deps.stage
        ? await deps.stage('글 QA', run, { optional: true, onSkip: (r) => noteQaTimeSkip(review, r) })
        : await run();
    } catch (err) {
      if (!(err instanceof OptionalSkipped)) throw err;
      noteQaTimeSkip(review, err.reason);
    }
    if (qa) {
      review.postQa = qa.record;
      result = qa.held
        ? { ...verified, status: 'discarded', draft: qa.draft, reasons: qa.held, review }
        : { ...verified, draft: qa.draft, review };
    } else {
      review.postQa = { ran: false, rounds: [], calls: 0, outcome: 'skipped', note: '시간 부족으로 글 QA 건너뜀' };
      result = { ...verified, review };
    }
  }

  const { body, usedUrls } = renderBody(result.draft, cards, undefined, bundle.sources);
  const titleOf = new Map([...bundle.sources.map((x) => [x.url, x.title] as const), ...bundle.facts.map((f) => [f.url, f.sourceTitle] as const)]);
  return {
    status: result.status,
    title: result.draft.title,
    body,
    usedSources: usedUrls.map((url) => ({ url, title: titleOf.get(url) ?? '' })),
    review: result.review,
    reasons: result.reasons,
    outline,
    draft: result.draft,
  };
}
