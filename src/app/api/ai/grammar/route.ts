import { NextResponse } from 'next/server';

import { GRAMMAR_SYSTEM_PROMPT } from '@/lib/ai/prompts';
import { runStructured } from '@/lib/ai/run';
import { aiErrorResponse, badRequest } from '@/lib/api';
import { GrammarExplanationSchema } from '@/lib/grammar';
import { getApiAuth } from '@/lib/supabase/api';

export const maxDuration = 120;

/**
 * 例文1件の文法解説。1回目は AI に書かせて `compositions.grammar` に保存し、
 * 2回目からは保存したものを返す（ドリルは同じ文を何周も回すので、毎回20〜30秒待たせない）。
 *
 * 例文はクライアントに言われるまま使わずサーバで引く（RLS 越しに読めなければ他人の例文）。
 * `regenerate: true` のときだけ、保存済みがあっても作り直して上書きする。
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

  const { compositionId, regenerate } = (body ?? {}) as {
    compositionId?: unknown;
    regenerate?: unknown;
  };
  if (typeof compositionId !== 'string' || !compositionId) {
    return badRequest('例文が指定されていません');
  }

  const { data: row, error: readError } = await supabase
    .from('compositions')
    .select('ja, en, grammar')
    .eq('id', compositionId)
    .maybeSingle();
  if (readError) {
    return NextResponse.json({ error: '例文を読み込めませんでした' }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: '例文が見つかりません' }, { status: 404 });
  }

  if (regenerate !== true && row.grammar != null) {
    // 解説の形を変えたあとの古い保存は、未生成として作り直す
    const stored = GrammarExplanationSchema.safeParse(row.grammar);
    if (stored.success) return NextResponse.json(stored.data);
  }

  const { ja, en } = row;
  if (ja.length > 1000 || en.length > 1000) {
    return badRequest('例文が長すぎます');
  }

  try {
    const result = await runStructured({
      system: GRAMMAR_SYSTEM_PROMPT,
      schema: GrammarExplanationSchema,
      // 「なぜこの形になるか」の説明なので explain と同じ深さで回す。
      effort: 'high',
      user: [`<japanese>\n${ja.trim()}\n</japanese>`, `<english>\n${en.trim()}\n</english>`].join(
        '\n\n',
      ),
    });

    // 書いているあいだに例文が直されていたら、古い文への解説で上書きしない（ja/en の一致を条件にする）。
    // 保存に失敗しても解説そのものは返す（次に開いたときに作り直すだけ）。
    const { error: saveError } = await supabase
      .from('compositions')
      .update({ grammar: result })
      .eq('id', compositionId)
      .eq('ja', ja)
      .eq('en', en);
    if (saveError) console.error('[grammar] save failed', saveError);

    return NextResponse.json(result);
  } catch (error) {
    return aiErrorResponse(error);
  }
}
