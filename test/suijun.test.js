const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../suijun/logic.js');

const P = (t, o) => L.parseUtterance(t, o);

test('種類と読みを聞き取る', () => {
  assert.deepEqual(P('後視 1.234'), { kind: 'obs', type: 'BS', point: '', r: 1234 });
  assert.deepEqual(P('前視1.5'), { kind: 'obs', type: 'FS', point: '', r: 1500 });
  assert.deepEqual(P('中間 0.987'), { kind: 'obs', type: 'IS', point: '', r: 987 });
  assert.deepEqual(P('バック 1.234'), { kind: 'obs', type: 'BS', point: '', r: 1234 });
  assert.deepEqual(P('bs 1.234'), { kind: 'obs', type: 'BS', point: '', r: 1234 });
});

test('同じ読みの別の語で返ってきても拾う', () => {
  assert.equal(P('講師 1.234').type, 'BS');
  assert.equal(P('全市 1.234').type, 'FS');
  assert.equal(P('ぜんし 1.234').type, 'FS');
});

test('数字の言い方のゆれ', () => {
  assert.equal(P('後視 1点234').r, 1234);
  assert.equal(P('後視 一点二三四').r, 1234);
  assert.equal(P('後視 １．２３４').r, 1234);
  assert.equal(P('後視 1.2 3 4').r, 1234);
  assert.equal(P('後視 1 2 3 4').r, 1234);
  assert.equal(P('後視 1234').r, 1234); // 小数点なしは mm
  assert.equal(P('後視 987').r, 987);
  assert.equal(P('後視 1234ミリ').r, 1234);
  assert.equal(P('後視 2メートル').r, 2000);
  assert.equal(P('後視 2', { mmDefault: false }).r, 2000);
});

test('点名つき', () => {
  assert.deepEqual(P('中間 No.3 1.234'), { kind: 'obs', type: 'IS', point: 'No.3', r: 1234 });
  assert.deepEqual(P('中間 No.12 0.5'), { kind: 'obs', type: 'IS', point: 'No.12', r: 500 });
  assert.deepEqual(P('前視 TP2 の 1.100'), { kind: 'obs', type: 'FS', point: 'TP2', r: 1100 });
  assert.deepEqual(P('点名 三郎橋'), { kind: 'name', point: '三郎橋' });
});

test('数字だけ・取り消し・読めないもの', () => {
  assert.deepEqual(P('1.234'), { kind: 'obs', type: null, point: '', r: 1234 });
  assert.deepEqual(P('取り消し'), { kind: 'undo' });
  assert.equal(P('こんにちは').kind, 'unknown');
  assert.equal(P('後視').kind, 'unknown');
  assert.equal(P('後視 9.999').kind, 'unknown'); // 標尺より長い
  assert.equal(P('').kind, 'unknown');
});

test('メートル入力の変換', () => {
  assert.equal(L.parseMeters('12.345'), 12345);
  assert.equal(L.parseMeters('-0.5'), -500);
  assert.equal(L.parseMeters('１２．３'), 12300);
  assert.equal(L.parseMeters(''), null);
  assert.equal(L.parseMeters('abc'), null);
});

const job = (obs, extra) => Object.assign(L.newJob('j', 'テスト'), { startGH: 10000, obs }, extra);
const o = (type, r, point) => ({ id: type + r, type, r, point: point || '' });

test('器高式の計算：もりかえ点は 1 行にまとまる', () => {
  const c = L.compute(job([o('BS', 1234), o('IS', 1500, '1'), o('FS', 1000, 'TP1'), o('BS', 2000), o('FS', 500, 'BM2')]));
  assert.equal(c.rows.length, 4);
  assert.deepEqual([c.rows[0].point, c.rows[0].bs, c.rows[0].ih, c.rows[0].gh], ['BM', 1234, 11234, 10000]);
  assert.deepEqual([c.rows[1].is, c.rows[1].gh], [1500, 9734]);
  assert.deepEqual([c.rows[2].fs, c.rows[2].gh, c.rows[2].bs, c.rows[2].ih], [1000, 10234, 2000, 12234]);
  assert.deepEqual([c.rows[3].fs, c.rows[3].gh], [500, 11734]);
  assert.equal(c.sumBS - c.sumFS, c.lastGH - c.startGH); // 検算
  assert.equal(c.closed, true);
  assert.equal(c.hasError, false);
});

test('閉合差と許容範囲', () => {
  const obs = [o('BS', 1234), o('FS', 1000, 'BM2')];
  const c = L.compute(job(obs, { endGH: 10230, distKm: 0.25, tolK: 20 }));
  assert.equal(c.misclosure, 4);
  assert.equal(c.tol, 10);
  assert.equal(c.ok, true);
  assert.equal(L.compute(job(obs, { endGH: 10200, distKm: 0.25, tolK: 20 })).ok, false);
  assert.equal(L.compute(job([o('BS', 1234)], { endGH: 10230 })).misclosure, null); // 前視で終わっていない
});

test('順番のチェック', () => {
  assert.equal(L.canAdd([], 'FS'), '先に後視を入れてください');
  assert.equal(L.canAdd([], 'BS'), '');
  assert.equal(L.canAdd([o('BS', 1)], 'BS'), '先に前視を入れてください');
  assert.equal(L.canAdd([o('BS', 1), o('IS', 1)], 'FS'), '');
  assert.equal(L.canAdd([o('BS', 1), o('FS', 1)], 'IS'), '先に後視を入れてください');
  assert.equal(L.nextType([]), 'BS');
  assert.equal(L.nextType([o('BS', 1)]), 'FS');
  assert.equal(L.nextType([o('BS', 1), o('FS', 1)]), 'BS');
  assert.equal(L.autoName([o('BS', 1), o('FS', 1)], 'FS'), 'TP2');
});

test('途中を消して順番が崩れたら行に印が付く', () => {
  const c = L.compute(job([o('FS', 1000, 'TP1')]));
  assert.equal(c.rows[0].error, '後視がありません');
  assert.equal(c.rows[0].gh, null);
  assert.equal(c.hasError, true);
});

test('CSV', () => {
  const csv = L.toCSV(job([o('BS', 1234), o('FS', 1000, 'No.1,右')]));
  const lines = csv.split('\r\n');
  assert.equal(lines[0], '測点,後視,器械高,前視,中間点,地盤高,備考');
  assert.equal(lines[1], 'BM,1.234,11.234,,,10.000,');
  assert.equal(lines[2], '"No.1,右",,,1.000,,10.234,');
});
