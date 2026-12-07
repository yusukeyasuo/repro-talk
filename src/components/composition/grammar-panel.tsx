'use client';

import { RefreshCw, RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import { apiFetch } from '@/lib/api-fetch';
import type { GrammarExplanation } from '@/lib/grammar';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';

/**
 * 解説の本体は DB（`compositions.grammar`）に保存してあり、1回目に AI が書いたものを
 * 2回目からはサーバが返す。ここではさらにタブ内でも使い回して、同じ文を開き直すたびの
 * 往復も省く。キーに日本語＋英語を含めるのは、例文を直したら取り直しにするため
 * （DB 側も ja/en が変わると解説を消す）。
 */
const cache = new Map<string, GrammarExplanation>();
const cacheKey = (id: string, ja: string, en: string) => `${id}\n${ja}\n---\n${en}`;

type Props = {
  compositionId: string;
  ja: string;
  en: string;
  onClose: () => void;
};

/**
 * 瞬間英作文のドリル中に「なぜこの英語になるのか」を止まって確かめるための面。
 * プレイヤー全体に被せるので、開いているあいだは読み上げもタイマーも止まっている。
 */
export function GrammarPanel({ compositionId, ja, en, onClose }: Props) {
  const key = cacheKey(compositionId, ja, en);
  const [result, setResult] = useState<GrammarExplanation | null>(() => cache.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  // 取り直しの世代と、保存済みを捨てて作り直すか。「もう一度」「作り直す」で effect を回し直す。
  // 作り直しに失敗したあとの「もう一度」も作り直しのまま（保存済みに戻らない）。
  const [request, setRequest] = useState({ attempt: 0, regenerate: false });

  // 状態のリセットはここでやる（effect の中で同期的に setState しない）。
  function retry(regenerate: boolean) {
    cache.delete(key);
    setResult(null);
    setError(null);
    setRequest((r) => ({ attempt: r.attempt + 1, regenerate }));
  }

  useEffect(() => {
    // 取得済みのものは useState の初期値で入っている。取り直しでは retry が消してある。
    if (cache.has(key)) return;

    const controller = new AbortController();

    void (async () => {
      try {
        const res = await apiFetch('/api/ai/grammar', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ compositionId, regenerate: request.regenerate }),
          signal: controller.signal,
        });
        const json = await res.json();
        if (controller.signal.aborted) return;
        if (!res.ok) {
          setError(json.error ?? '解説を取得できませんでした');
          return;
        }
        cache.set(key, json as GrammarExplanation);
        setResult(json as GrammarExplanation);
      } catch {
        // 閉じたときの中断はエラーではない。サーバは書き終えたぶんを保存するので、次に開けば出る
        if (!controller.signal.aborted) setError('通信に失敗しました');
      }
    })();

    return () => controller.abort();
  }, [key, compositionId, request]);

  return (
    <div className="absolute inset-0 z-10 flex flex-col bg-background">
      {/* ヘッダー：何の文の解説かを常に見えるところに置く */}
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">文法解説</p>
          <p className="mt-1 truncate text-sm">{ja}</p>
          <p className="truncate font-mono text-sm text-muted-foreground">{en}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="解説を閉じる"
          className="shrink-0"
        >
          <X className="size-5" />
        </Button>
      </div>

      {/* 本文 */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {!result && !error && (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <Spinner className="size-6" />
            {/* 保存済みかどうかは返ってくるまで分からないので、両方に当てはまる言い方にする */}
            <p className="text-sm text-muted-foreground">
              解説を読み込んでいます。
              <br />
              初めて開く文は AI が書くので、10〜30秒ほどかかります。
            </p>
          </div>
        )}

        {error && (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" onClick={() => retry(request.regenerate)}>
              <RotateCcw className="size-4" />
              もう一度
            </Button>
          </div>
        )}

        {result && (
          <div className="mx-auto max-w-2xl space-y-6 text-sm">
            <section className="space-y-2">
              <p className="text-base font-medium">{result.headline}</p>
              <p className="whitespace-pre-wrap leading-relaxed text-muted-foreground">
                {result.build}
              </p>
            </section>

            {result.points.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-medium text-muted-foreground">迷いどころ</h2>
                <ul className="space-y-2">
                  {result.points.map((p, i) => (
                    <li key={`${p.focus}-${i}`} className="rounded-lg border p-3">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className="font-mono text-sm">{p.focus}</span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                          {p.label}
                        </span>
                      </div>
                      <p className="mt-1.5 leading-relaxed text-muted-foreground">{p.detail}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {result.pitfalls.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-medium text-muted-foreground">やりがちな誤り</h2>
                <ul className="space-y-2">
                  {result.pitfalls.map((p, i) => (
                    <li key={`${p.wrong}-${i}`} className="rounded-lg bg-muted/50 p-3">
                      <p className="font-mono text-sm line-through decoration-muted-foreground/60">
                        {p.wrong}
                      </p>
                      <p className="mt-1.5 leading-relaxed text-muted-foreground">{p.why}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {result.variations.length > 0 && (
              <section className="space-y-2">
                <h2 className="text-xs font-medium text-muted-foreground">同じ型で言ってみる</h2>
                <ul className="space-y-2">
                  {result.variations.map((v, i) => (
                    <li key={`${v.en}-${i}`} className="rounded-lg border p-3">
                      <p className="font-mono text-sm">{v.en}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{v.ja}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* 解説は保存されて次からもこれが出るので、腑に落ちないものを書き直させる逃げ道を置く。
                押し間違えで20〜30秒待たされないよう、目立たせずに末尾へ置く。 */}
            <div className="flex justify-center pt-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => retry(true)}
                className="text-muted-foreground"
              >
                <RefreshCw className="size-4" />
                解説を作り直す
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* フッター：閉じてもドリルは止まったまま。再開は本人のタップに任せる */}
      <div className="border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button
          size="lg"
          variant="outline"
          onClick={onClose}
          className="h-14 w-full rounded-full text-base sm:h-10 sm:rounded-lg sm:text-sm"
        >
          閉じてドリルに戻る
        </Button>
      </div>
    </div>
  );
}
