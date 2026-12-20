import { NextResponse } from 'next/server';
import * as z from 'zod';

import { COMPOSITION_SPLIT_SYSTEM_PROMPT } from '@/lib/ai/prompts';
import { runStructured } from '@/lib/ai/run';
import { aiErrorResponse, badRequest } from '@/lib/api';
import { MAX_SPLIT_TEXT_LENGTH, resolveSplitSentences } from '@/lib/composition-split';
import { getApiAuth } from '@/lib/supabase/api';

// 文の数だけ日本語を書かせるので、長めの英文だと他の AI 導線（120秒）に収まらないことがある
export const maxDuration = 300;

const CompositionSplit = z.object({
  sentences: z.array(
    z.object({
      en: z.string().describe('<text> から1文字も変えずに逐語コピーした英語1文'),
      ja: z.string().describe('その英文を言いたいときに思い浮かべる自然な日本語（問題文）'),
    }),
  ),
});

/**
 * 英文をまとめて受け取り、1文ずつに区切って問題文の日本語を付ける。**登録はしない**
 * （確認面で本人が選んで `importCompositions` で入れる）。
 *
 * AI の英文は信用せず、`resolveSplitSentences` で元の英文と突き合わせて元の文字列を採る。
 * 答えの英語はドリル中に「正解」として読み上げられるので、AI の言い換えを混ぜない。
 */
export async function POST(request: Request) {
  const auth = await getApiAuth();
  if (!auth.ok) return auth.response;
  const { supabase } = auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest('リクエストの形式が不正です');
  }

  const { courseId, text } = (body ?? {}) as { courseId?: unknown; text?: unknown };
  if (typeof courseId !== 'string' || !courseId) return badRequest('コースが指定されていません');
  if (typeof text !== 'string' || !text.trim()) return badRequest('英文を貼り付けてください');
  if (text.length > MAX_SPLIT_TEXT_LENGTH) {
    return badRequest(`英文は ${MAX_SPLIT_TEXT_LENGTH} 文字までにしてください。分けて登録できます`);
  }
  // 日本語だけの文章を渡されても、区切る英文がない
  if (!/[A-Za-z]/.test(text)) return badRequest('英文が見つかりませんでした');

  // コースはサーバで引く（RLS 越しに読めなければ他人のコース）。既存の英文は重複の印に使う
  const [{ data: course }, { data: rows }] = await Promise.all([
    supabase.from('composition_courses').select('id, title').eq('id', courseId).maybeSingle(),
    supabase.from('compositions').select('en').eq('course_id', courseId),
  ]);
  if (!course) return badRequest('コースが見つかりません');

  try {
    const result = await runStructured({
      system: COMPOSITION_SPLIT_SYSTEM_PROMPT,
      schema: CompositionSplit,
      // 区切りは抽出、日本語は問題文（答えではない）なので medium で足りる
      effort: 'medium',
      maxTokens: 16000,
      user: [
        `<course_title>${course.title}</course_title>`,
        `<text>\n${text}\n</text>`,
      ].join('\n\n'),
    });

    const resolved = resolveSplitSentences(
      text,
      result.sentences,
      (rows ?? []).map((row) => row.en),
    );
    if (resolved.sentences.length === 0) {
      return NextResponse.json(
        { error: '文を区切れませんでした。もう一度試してください' },
        { status: 502 },
      );
    }

    return NextResponse.json(resolved);
  } catch (error) {
    return aiErrorResponse(error);
  }
}
