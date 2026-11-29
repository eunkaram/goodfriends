/**
 * 글 QA 결정적 보조(ai-social-qa-recall): LLM 없이 글에서 "지시 대상이 앞에 없는 지시어"와 "주어 없이 뜬 변경 문장"을 찾는다.
 * QA 입력에 [기계 점검 힌트]로 넘기고, QA가 그 문장을 지적하지 않았으면 medium 지적으로 추가한다(post-qa.ts).
 *
 * 한계: 같은 설정의 이름 혼용(예: n_parallel ↔ Max Concurrent Predictions)은 결정적으로 확실히 잡을 수 없어 여기서는 다루지 않는다(QA 프롬프트로만).
 */
import type { Draft } from './write-types.js';

export interface QaHint {
  /** 글 전체 문장 번호(QA 입력의 번호와 같다) */
  num: number;
  /** 절 번호(1부터) */
  section: number;
  kind: 'dangling-reference' | 'subjectless-change';
  text: string;
  reason: string;
}

type Noun = '명령' | '옵션' | '기능' | '설정';

const REF_RE = /(?:^|[\s("'“‘])(해당|이|그)\s*(명령어|명령|커맨드|옵션|플래그|기능|설정)/;
const NOUN_OF: Record<string, Noun> = { 명령어: '명령', 명령: '명령', 커맨드: '명령', 옵션: '옵션', 플래그: '옵션', 기능: '기능', 설정: '설정' };

/** 대상이 될 수 있는 앞 표현: 백틱·영문 식별자(--flag, snake_case, 명령어 단어) 또는 그 명사 자체 */
const ASCII_TOKEN = /(?:--?[A-Za-z][\w-]*|[A-Za-z]+_[A-Za-z_]+|\b[a-z]+\s+[a-z]+\b)/;
const NOUN_WORDS: Record<Noun, RegExp> = {
  명령: /명령|커맨드|CLI|`[^`]+`|\$\s*\S+/,
  옵션: /옵션|플래그|(?<![\w-])--?[A-Za-z][\w-]*|[A-Za-z]+_[A-Za-z_]+|`[^`]+`/,
  기능: /.{4,}/,
  설정: /.{4,}/,
};

const QUOTED = /“[^”]*”|"[^"]*"|‘[^’]*’|'[^']*'|「[^」]*」/g;
/** 지시어 뒤 같은 문장 안의 대상: 백틱·--flag·명령 줄 형식("이 명령은 `lms load`입니다.") */
const AFTER_TARGET = /`[^`]+`|(?<![\w-])--?[A-Za-z][\w-]*|\$\s+\S+/;

function hasAntecedent(noun: Noun, before: string): boolean {
  if (NOUN_WORDS[noun].test(before)) return true;
  // 명령·옵션은 영문 식별자 토큰(lms load 등)도 대상으로 본다
  return (noun === '명령' || noun === '옵션') && ASCII_TOKEN.test(before) && /`/.test(before);
}

/** 주어 없이 "…구조로 변경되었습니다"로 뜬 문장: 변경 서술어로 끝나고 문장 안에 주어·주제(은/는/이/가) 표지가 없다 */
const CHANGE_END = /(구조|방식|형태|체계)(으)?로\s*(변경|전환|바뀌|바뀌었|개편|교체)[^.!?]*[.!?]?\s*$/;
/** 관형형 어미로 끝나는 토큰("사용하는")은 주제 표지가 아니다 */
const ADNOMINAL = /(하는|되는|있는|없는|같은|다른|하던|이는|가는)$/;
function hasSubject(text: string): boolean {
  const head = text.replace(CHANGE_END, '');
  return head.split(/\s+/).some((t) => /^.{2,}(은|는|이|가)$/.test(t) && !ADNOMINAL.test(t));
}

export function detectQaHints(draft: Draft): QaHint[] {
  const out: QaHint[] = [];
  let num = 0;
  draft.sections.forEach((sec, s) => {
    // 절 첫머리 지시어는 직전 절의 마지막 문단(명령 줄 포함)도 대상 후보로 본다
    const prevLast = s > 0 ? draft.sections[s - 1].paragraphs[draft.sections[s - 1].paragraphs.length - 1] ?? [] : [];
    const earlier: string[] = prevLast.map((x) => (x.code ? `$ ${x.text}` : x.text));
    for (const para of sec.paragraphs) {
      for (let k = 0; k < para.length; k++) {
        const x = para[k];
        num++;
        if (x.code) { earlier.push(`$ ${x.text}`); continue; }
        // 따옴표 안 텍스트는 지시어 검사에서 제외(길이를 유지해 위치가 어긋나지 않게 공백으로 바꾼다)
        const scan = x.text.replace(QUOTED, (q) => ' '.repeat(q.length));
        const m = REF_RE.exec(scan);
        if (m) {
          const noun = NOUN_OF[m[2]];
          const before = [...earlier, x.text.slice(0, m.index)].join('\n');
          const after = x.text.slice(m.index + m[0].length);
          if (!hasAntecedent(noun, before) && !AFTER_TARGET.test(after)) {
            out.push({ num, section: s + 1, kind: 'dangling-reference', text: x.text, reason: `"${m[1]} ${m[2]}"이 가리키는 대상이 같은 절 앞에 없음(독자가 무엇인지 알 수 없음) — 대상을 직접 쓰거나 지시어를 없앨 것` });
          }
        }
        // 문단 첫 문장(또는 1문장 문단)일 때만: 같은 문단 앞 문장이 있으면 주제를 이어받는 생략으로 본다
        if (k === 0 && CHANGE_END.test(x.text) && !hasSubject(x.text)) {
          out.push({ num, section: s + 1, kind: 'subjectless-change', text: x.text, reason: '무엇이 바뀌었는지 주어·맥락 없이 뜬 변경 문장 — 무엇이 어떻게 바뀌었는지 주어를 밝히거나 원문에 없으면 삭제할 것' });
        }
        earlier.push(x.text);
      }
    }
  });
  return out;
}
