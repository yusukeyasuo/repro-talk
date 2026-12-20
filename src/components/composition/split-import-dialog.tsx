'use client';

import { ArrowLeft, Scissors, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

import { importCompositions } from '@/app/actions/compositions';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { apiFetch } from '@/lib/api-fetch';
import { MAX_SPLIT_TEXT_LENGTH, type SplitResult } from '@/lib/composition-split';
import { cn } from '@/lib/utils';

type Row = { en: string; ja: string; duplicate: boolean };

/**
 * 英文をまとめて貼ると、AI が1文ずつに区切って問題文の日本語を付ける。
 * 日本語と英語の組を1件ずつ入れる手間を省くための入口。
 *
 * - **英語は貼った英文のまま**（サーバで元の英文と突き合わせ、AI の言い換えは捨てている）。
 *   なので本人の例文として `source='manual'` で入れる（応用練習のネタ元にもなる）。
 * - 日本語は AI が作った問題文なので、登録前に1文ずつ直せるようにする。
 * - 英語が本人のものなので既定は全部選択。ただしコースにすでにある文は外しておく。
 */
export function SplitImportDialog({ courseId }: { courseId: string }) {
  const router = useRouter();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [unmatched, setUnmatched] = useState(0);
  const [missed, setMissed] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  // 生成中に閉じられたら捨てる（戻ってきた結果で閉じた面を書き換えない）
  const abortRef = useRef<AbortController | null>(null);

  const tooLong = text.length > MAX_SPLIT_TEXT_LENGTH;
  const chosen = rows ? rows.filter((row, i) => selected.has(i) && row.ja.trim()) : [];

  function reset() {
    abortRef.current?.abort();
    abortRef.current = null;
    setText('');
    setLoading(false);
    setRows(null);
    setSelected(new Set());
    setUnmatched(0);
    setMissed([]);
  }

  function split() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    void (async () => {
      try {
        const res = await apiFetch('/api/ai/composition-split', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ courseId, text }),
          signal: controller.signal,
        });
        const json = await res.json();
        if (controller.signal.aborted) return;

        if (!res.ok) {
          toast.error(json.error ?? '文を区切れませんでした');
          return;
        }

        const result = json as SplitResult;
        setRows(result.sentences);
        setSelected(
          new Set(result.sentences.flatMap((row, i) => (row.duplicate ? [] : [i]))),
        );
        setUnmatched(result.unmatched);
        setMissed(result.missed);
      } catch {
        // 閉じたときの中断はエラーではない
        if (!controller.signal.aborted) toast.error('通信に失敗しました');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
  }

  function toggle(index: number, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(index);
      else next.delete(index);
      return next;
    });
  }

  function editJa(index: number, ja: string) {
    setRows((prev) => prev && prev.map((row, i) => (i === index ? { ...row, ja } : row)));
  }

  function register() {
    if (chosen.length === 0) return;
    startTransition(async () => {
      const res = await importCompositions({
        courseId,
        rows: chosen.map((row) => ({ ja: row.ja, en: row.en })),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(`${res.data.added} 件を登録しました`);
      setOpen(false);
      reset();
      router.refresh();
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger
        render={
          <Button variant="outline" size="sm">
            <Scissors className="size-4" />
            英文からまとめて登録
          </Button>
        }
      />
      {/* 文が並ぶと縦に伸びるので、本文だけを送って「追加する」を常に画面内に置く */}
      <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>英文からまとめて登録</DialogTitle>
          <DialogDescription>
            英文をまとめて貼ると、AI が1文ずつに区切って問題文の日本語を付けます。
            英語は貼ったものをそのまま使います。日本語は登録前に直せます。
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto">
          {rows === null ? (
            <div className="space-y-2">
              <Label htmlFor={`${uid}-text`}>英文</Label>
              <Textarea
                id={`${uid}-text`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={10}
                disabled={loading}
                placeholder={
                  "I see, that makes sense. Let's go with this for now. Could you send me the file by tomorrow? ..."
                }
                // field-sizing-content で内容ぶん伸びるので、上限を切って内部スクロールにする
                className="max-h-72 resize-none overflow-y-auto font-mono text-xs"
              />
              <div className="flex items-center justify-between gap-3">
                <p className={cn('text-xs text-muted-foreground', tooLong && 'text-destructive')}>
                  <span className="font-mono tabular-nums">{text.length}</span>
                  {' / '}
                  <span className="font-mono tabular-nums">{MAX_SPLIT_TEXT_LENGTH}</span> 文字
                  {tooLong && '（分けて登録してください）'}
                </p>
                <Button onClick={split} disabled={loading || !text.trim() || tooLong}>
                  {loading ? <Spinner /> : <Scissors className="size-4" />}
                  {loading ? '区切っています…' : '区切って日本語を付ける'}
                </Button>
              </div>
              {loading && (
                <p className="text-center text-sm text-muted-foreground">
                  AI が文を区切って日本語を付けています。30秒〜1分ほどかかります。
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  <span className="font-mono tabular-nums">{rows.length}</span> 文中
                  <span className="ms-1 font-mono tabular-nums">{chosen.length}</span> 件を選択中
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setSelected(
                        selected.size === rows.length
                          ? new Set()
                          : new Set(rows.map((_, i) => i)),
                      )
                    }
                  >
                    {selected.size === rows.length ? '全解除' : '全選択'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setRows(null)}>
                    <ArrowLeft className="size-4" />
                    英文を直す
                  </Button>
                </div>
              </div>

              {(unmatched > 0 || missed.length > 0) && (
                <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
                  <p className="flex items-center gap-1.5 font-medium">
                    <TriangleAlert className="size-3.5 text-amber-600" />
                    区切れなかった部分があります
                  </p>
                  <p className="text-muted-foreground">
                    下の部分は一覧に入っていません。必要なら「英文を直す」でやり直すか、上のフォームから手で追加してください。
                  </p>
                  {missed.map((part, i) => (
                    <p key={i} className="font-mono text-muted-foreground">
                      {part}
                    </p>
                  ))}
                </div>
              )}

              <ul className="space-y-2">
                {rows.map((row, index) => {
                  const id = `${uid}-row-${index}`;
                  return (
                    <li key={index} className="flex items-start gap-3 rounded-lg border p-3">
                      <Checkbox
                        id={id}
                        checked={selected.has(index)}
                        onCheckedChange={(checked) => toggle(index, checked === true)}
                        aria-label={`「${row.en}」を登録する`}
                        className="mt-1"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <Label
                          htmlFor={id}
                          className="block cursor-pointer font-mono text-xs leading-normal font-normal text-muted-foreground"
                        >
                          {row.en}
                          {row.duplicate && (
                            <span className="ms-2 inline-block rounded-full bg-muted px-2 py-0.5 font-sans text-xs">
                              登録済み
                            </span>
                          )}
                        </Label>
                        <Textarea
                          value={row.ja}
                          onChange={(e) => editJa(index, e.target.value)}
                          rows={1}
                          aria-label="問題文（日本語）"
                          className={cn(
                            'min-h-0 resize-none text-sm',
                            !row.ja.trim() && 'border-destructive',
                          )}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
            キャンセル
          </Button>
          {rows !== null && (
            <Button onClick={register} disabled={pending || chosen.length === 0}>
              {pending && <Spinner />}
              {pending ? '追加中…' : `コースに追加（${chosen.length}）`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
