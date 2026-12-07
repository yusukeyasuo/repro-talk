-- 瞬間英作文の文法解説を保存する。
--
-- これまで解説はタブ内のメモリにだけ持っていたので、リロードや翌日のドリルでは毎回
-- 20〜30秒待って取り直していた。ドリルは同じ文を何周も回すので、1回目に AI が書いた
-- 解説を例文の行に持たせ、2回目からはそれを返す。
--
-- 新テーブルにせず compositions の列にする。解説は例文1件に1つで、例文を消せば一緒に
-- 消えてよい（RLS も compositions_all_own がそのまま効く）。
--   NULL … 未生成（ドリル中に本人が解説を開いたときに /api/ai/grammar が作って入れる）
--
-- 一覧やプレイヤーの読み込みには載せない（1件 1〜2KB あり、開かない文のほうが多い）。
-- 読み書きは /api/ai/grammar だけが行う。

alter table public.compositions
  add column grammar jsonb;

-- 例文（日本語・英語）を直したら、古い文への解説は捨てる。
-- 編集の経路（一覧の編集・今後増える導線）ごとに消し忘れないよう、DB 側で担保する。
create or replace function public.compositions_clear_grammar()
returns trigger
language plpgsql
as $$
begin
  if new.ja is distinct from old.ja or new.en is distinct from old.en then
    new.grammar = null;
  end if;
  return new;
end;
$$;

create trigger compositions_clear_grammar
  before update on public.compositions
  for each row execute function public.compositions_clear_grammar();
