import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { resolveSplitSentences } from '../src/lib/composition-split.ts';

describe('composition-split: AI の区切りを元の英文へ貼り直す', () => {
  it('元の文章の文字列をそのまま採る（改行・連続空白は1つに畳む）', () => {
    const source = 'I see,  that makes\nsense. Let\'s go with this for now!';
    const result = resolveSplitSentences(source, [
      { en: 'I see, that makes sense.', ja: 'なるほど、理解しました。' },
      { en: "Let's go with this for now!", ja: '一旦これで進めましょう。' },
    ]);
    assert.deepEqual(
      result.sentences.map((s) => s.en),
      ['I see, that makes sense.', "Let's go with this for now!"],
    );
    assert.equal(result.unmatched, 0);
    assert.deepEqual(result.missed, []);
  });

  it('AI が語を書き換えた文は捨てる（答えの英語に AI の言い換えを混ぜない）', () => {
    const source = 'I gonna go home. See you tomorrow.';
    const result = resolveSplitSentences(source, [
      { en: "I'm going to go home.", ja: '家に帰ります。' },
      { en: 'See you tomorrow.', ja: 'また明日。' },
    ]);
    assert.deepEqual(result.sentences.map((s) => s.en), ['See you tomorrow.']);
    assert.equal(result.unmatched, 1);
    assert.deepEqual(result.missed, ['I gonna go home.']);
  });

  it('AI が足した文末のピリオドは答えに入れない（句読点の無い字幕）', () => {
    const source = 'so what do you think\nI think it works';
    const result = resolveSplitSentences(source, [
      { en: 'So what do you think?', ja: 'で、どう思う？' },
      { en: 'I think it works.', ja: 'うまくいくと思う。' },
    ]);
    assert.deepEqual(
      result.sentences.map((s) => s.en),
      ['so what do you think', 'I think it works'],
    );
  });

  it('元の文章にある文末記号・閉じ引用符は文に含める', () => {
    const source = 'He said "no way!" Then he left.';
    const result = resolveSplitSentences(source, [
      { en: 'He said "no way', ja: '彼は「まさか」と言った' },
      { en: 'Then he left', ja: 'それから彼は去った' },
    ]);
    assert.deepEqual(
      result.sentences.map((s) => s.en),
      ['He said "no way!"', 'Then he left.'],
    );
  });

  it('引用符・アポストロフィの種類のゆれは同じとみなし、元の文字を残す', () => {
    const source = 'I don’t know.';
    const result = resolveSplitSentences(source, [{ en: "I don't know.", ja: 'わからない。' }]);
    assert.deepEqual(result.sentences.map((s) => s.en), ['I don’t know.']);
  });

  it('同じ文が2回あっても前から順に拾い、2つ目は重複の印を付ける', () => {
    const source = 'Thank you. Okay. Thank you.';
    const result = resolveSplitSentences(source, [
      { en: 'Thank you.', ja: 'ありがとう。' },
      { en: 'Okay.', ja: 'わかった。' },
      { en: 'Thank you.', ja: 'ありがとう。' },
    ]);
    assert.deepEqual(
      result.sentences.map((s) => [s.en, s.duplicate]),
      [
        ['Thank you.', false],
        ['Okay.', false],
        ['Thank you.', true],
      ],
    );
    assert.deepEqual(result.missed, []);
  });

  it('順番が入れ替わった文は前に戻って探さない', () => {
    const source = 'First one. Second one.';
    const result = resolveSplitSentences(source, [
      { en: 'Second one.', ja: '2つ目。' },
      { en: 'First one.', ja: '1つ目。' },
    ]);
    assert.deepEqual(result.sentences.map((s) => s.en), ['Second one.']);
    assert.equal(result.unmatched, 1);
    assert.deepEqual(result.missed, ['First one.']);
  });

  it('コースにすでにある英文は重複の印を付ける（大文字小文字・記号の違いは無視）', () => {
    const source = 'See you later. Have a nice day.';
    const result = resolveSplitSentences(
      source,
      [
        { en: 'See you later.', ja: 'またね。' },
        { en: 'Have a nice day.', ja: '良い一日を。' },
      ],
      ['see you later'],
    );
    assert.deepEqual(result.sentences.map((s) => s.duplicate), [true, false]);
  });

  it('日本語が空の文・英文が空の文は捨てる', () => {
    const source = 'Hello there.';
    const result = resolveSplitSentences(source, [
      { en: 'Hello there.', ja: '  ' },
      { en: '   ', ja: 'なにか' },
    ]);
    assert.equal(result.sentences.length, 0);
    assert.equal(result.unmatched, 2);
    assert.deepEqual(result.missed, ['Hello there.']);
  });

  it('記号や空白だけの切れ端は拾い漏れに数えない', () => {
    const source = '- Hello. --- Bye.';
    const result = resolveSplitSentences(source, [
      { en: 'Hello.', ja: 'こんにちは。' },
      { en: 'Bye.', ja: 'さようなら。' },
    ]);
    assert.deepEqual(result.missed, []);
  });
});
