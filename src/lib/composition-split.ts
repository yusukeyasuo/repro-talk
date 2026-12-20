/**
 * 瞬間英作文の「英文からまとめて登録」。貼り付けた英文を AI に1文ずつ区切らせ、
 * 問題文になる日本語を付けさせる。ここはその返答を検めるロジック。
 *
 * **答えの英語は貼った本人の英文のまま**にする。英語はドリル中に「正解」として
 * 読み上げられるので、AI が言い換えた英語を混ぜない。AI には区切った英文を
 * 逐語で返させ、ここで元の文章と前から突き合わせて**元の文字列のほうを採る**
 * （annotate の quote 照合と同じ考え方。AI の出力は位置合わせの手がかりとしてだけ使う）。
 * 元の文章に見つからない文は捨て、拾われなかった部分は本人に見せる。
 */

// tests/ は node で直接実行するので、ここも拡張子付きで参照する（tsconfig の allowImportingTsExtensions）
import { normalizeCompositionKey } from './composition-ideas.ts';

/** 貼り付けの上限。10文前後を想定し、記事1本ぶんくらいまでは1回で受ける（画面と API で共有）。 */
export const MAX_SPLIT_TEXT_LENGTH = 4000;

export type AiSplitSentence = { en: string; ja: string };

export type SplitSentence = {
  /** 元の文章から切り出した英文（空白・改行だけ1つの空白に畳む） */
  en: string;
  ja: string;
  /** コースに同じ英文がすでにある（既定では選ばない） */
  duplicate: boolean;
};

export type SplitResult = {
  sentences: SplitSentence[];
  /** 元の文章に見つからず捨てた AI の文の数 */
  unmatched: number;
  /** どの文にも入らなかった元の文章の切れ端（文字を含むものだけ） */
  missed: string[];
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 引用符・アポストロフィのゆれ（' ’ “ ” など）を1つに寄せる */
const QUOTE_CLASSES: Record<string, string> = {
  "'": "['‘’ʼ`]",
  '‘': "['‘’ʼ`]",
  '’': "['‘’ʼ`]",
  'ʼ': "['‘’ʼ`]",
  '`': "['‘’ʼ`]",
  '"': '["“”]',
  '“': '["“”]',
  '”': '["“”]',
};

/**
 * AI が返した英文を、元の文章の中で探す正規表現にする。
 * 空白（改行を含む）の違いと引用符の種類の違いだけを許す。語そのものは変えさせない。
 */
function sentencePattern(en: string): RegExp | null {
  // 文末の記号は無くてもよい（句読点の無い字幕に AI がピリオドを足しても拾えるように）。
  // 元の文章側にあれば、見つけたあとで extendSentenceEnd が含める
  const tokens = en
    .trim()
    .replace(TRAILING_MARKS, '')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const body = tokens
    .map((token) =>
      [...token].map((ch) => QUOTE_CLASSES[ch] ?? escapeRegExp(ch)).join(''),
    )
    .join('\\s+');
  return new RegExp(body, 'iu');
}

const TRAILING_MARKS = /[.!?…,;:"“”'‘’)\]\s]+$/u;
const SENTENCE_END_CHARS = /[.!?…"”'’)\]]/u;

/** 見つけた文の直後にある文末の記号（. ! ? や閉じ引用符）を文に含める */
function extendSentenceEnd(source: string, end: number): number {
  let next = end;
  while (next < source.length && SENTENCE_END_CHARS.test(source[next])) next += 1;
  return next;
}

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** 文字（英字・数字・かな漢字）を含むか。記号や空白だけの切れ端は「拾い漏れ」に数えない */
function hasLetters(value: string): boolean {
  return /[\p{L}\p{N}]/u.test(value);
}

/**
 * AI の区切りを元の文章へ貼り直す。
 *
 * - 前から順に探す（同じ文が2度出ても、2つ目は1つ目の後ろから探す）。
 *   前に戻って探すと順番が入れ替わるので、見つからなければ捨てる。
 * - 採るのは元の文章の文字列。AI が句読点や語を足していても答えには入らない。
 * - 日本語が空の文は登録できないので捨てる（unmatched に数える）。
 * - コースにすでにある英文、この中で2度目の英文は duplicate にする。
 */
export function resolveSplitSentences(
  source: string,
  aiSentences: AiSplitSentence[],
  existingEn: string[] = [],
): SplitResult {
  const existing = new Set(existingEn.map(normalizeCompositionKey).filter(Boolean));
  const seen = new Set<string>();
  const sentences: SplitSentence[] = [];
  const covered: [number, number][] = [];
  let cursor = 0;
  let unmatched = 0;

  for (const item of aiSentences) {
    const ja = item.ja.trim();
    const pattern = sentencePattern(item.en);
    if (!pattern || !ja) {
      unmatched += 1;
      continue;
    }

    const rest = source.slice(cursor);
    const match = pattern.exec(rest);
    if (!match) {
      unmatched += 1;
      continue;
    }

    const start = cursor + match.index;
    const end = extendSentenceEnd(source, start + match[0].length);
    cursor = end;
    covered.push([start, end]);

    const en = collapse(source.slice(start, end));
    const key = normalizeCompositionKey(en);
    const duplicate = existing.has(key) || seen.has(key);
    seen.add(key);
    sentences.push({ en, ja, duplicate });
  }

  const missed: string[] = [];
  let last = 0;
  for (const [start, end] of [...covered, [source.length, source.length] as [number, number]]) {
    const gap = collapse(source.slice(last, start));
    if (gap && hasLetters(gap)) missed.push(gap);
    last = end;
  }

  return { sentences, unmatched, missed };
}
