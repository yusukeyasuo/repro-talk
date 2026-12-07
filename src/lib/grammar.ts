import * as z from 'zod';

/**
 * 瞬間英作文の文法解説。AI の構造化出力の型であり、`compositions.grammar` に保存する形でもある。
 * 保存済みの値は読み出すたびにこれで検める（形を変えたあとの古い解説は、未生成として作り直す）。
 */
export const GrammarExplanationSchema = z.object({
  headline: z.string().describe('この文を組み立てるときの急所を一言で。25字程度'),
  build: z.string().describe('日本語からこの英語を組み立てる順番。2〜4文'),
  points: z
    .array(
      z.object({
        focus: z.string().describe('対象の箇所。英文から逐語コピーした短いかたまり'),
        label: z.string().describe('文法項目名を数語で（時制・冠詞・前置詞・語順など）'),
        detail: z.string().describe('この文でなぜそうなるか。日本語で1〜3文'),
      }),
    )
    .describe('判断が必要な箇所だけを2〜4個'),
  pitfalls: z
    .array(
      z.object({
        wrong: z.string().describe('日本語から直訳したときにやりがちな誤った英語'),
        why: z.string().describe('なぜ通じない・不自然なのか。日本語で1〜2文'),
      }),
    )
    .describe('明確なものが無ければ空配列にする。多くても2個'),
  variations: z
    .array(z.object({ en: z.string(), ja: z.string() }))
    .describe('同じ型を使った応用例文を2つ'),
});

export type GrammarExplanation = z.infer<typeof GrammarExplanationSchema>;
