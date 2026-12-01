// 水準測量の計算と、音声の聞き取り結果の読み解き（ブラウザと Node の両方で読み込める）
// 長さはすべて mm の整数で持つ（小数の誤差を出さないため）。
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SuijunLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const TYPE_LABEL = { BS: '後視', FS: '前視', IS: '中間' };
  const MAX_READING = 5000; // 標尺の長さ（mm）。これを超える読みは聞き間違いとして扱う

  // 音声認識は同じ読みの別の語を返すことが多いので、よくある聞き違いも合わせて拾う
  const KEYWORDS = [
    { kind: 'undo', words: ['取り消し', '取消', 'とりけし', '取り消す', 'やり直し', 'やりなおし', '間違い', 'まちがい'] },
    { kind: 'name', words: ['点名', '測点', 'てんめい', '店名', '天命'] },
    { kind: 'BS', words: ['後視', 'こうし', 'バック', 'BS', '講師', '公私', '子牛', '格子', '行使', '高視', '皇嗣', '公使', '孔子', '厚志'] },
    { kind: 'FS', words: ['前視', 'ぜんし', 'フォア', 'フォワ', 'FS', '全市', '前肢', '全紙', '禅師', '全史', '前史', '全誌', '全氏'] },
    { kind: 'IS', words: ['中間', 'ちゅうかん', '中巻', '中館', 'IP', 'IS'] },
  ];

  const KANJI_DIGITS = '〇一二三四五六七八九';

  const fmt = (mm) => (mm == null || !isFinite(mm) ? '' : (mm / 1000).toFixed(3));

  // 「1.234」などメートルの入力を mm にする。空や数字でないものは null
  function parseMeters(s) {
    const t = String(s == null ? '' : s).normalize('NFKC').replace(/[\s,m]/g, '');
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(t)) return null;
    return Math.round(parseFloat(t) * 1000);
  }

  function normalize(text) {
    let s = String(text || '').normalize('NFKC').trim();
    s = s.replace(/零/g, '〇');
    // 末尾の漢数字（「一点二三四」）は 1 字ずつ数字にする。点名の中の漢字には触らない
    s = s.replace(/[〇一二三四五六七八九\d\s.点]+$/, (tail) =>
      tail.replace(/[〇一二三四五六七八九]/g, (c) => String(KANJI_DIGITS.indexOf(c)))
    );
    // 数字にはさまれた「点・てん・コンマ」は小数点
    s = s.replace(/(\d)\s*(?:点|てん|テン|コンマ|,|、)\s*(?=\d)/g, '$1.');
    return s;
  }

  // 文の末尾から標尺の読みを取り出す。{ r: mm, rest: 読みより前の部分 } か null
  function extractReading(text, mmDefault) {
    let s = normalize(text);
    let unit = '';
    const u = s.match(/\s*(ミリメートル|ミリ|mm|メートル|メーター|m)$/i);
    if (u) {
      unit = /ミリ|mm/i.test(u[1]) ? 'mm' : 'm';
      s = s.slice(0, u.index);
    }
    const m = s.match(/(\d[\d\s]*(?:\.\s*\d[\d\s]*)?)$/);
    if (!m) return null;
    // 「1 2 3 4」「1.2 3 4」のように区切られて返ることがある。
    // 全部つなげた値が標尺に収まらなければ、前の区切りは点名の一部とみて順に外す
    const groups = m[1].trim().split(/\s+/);
    for (let i = 0; i < groups.length; i++) {
      const numStr = groups.slice(i).join('').replace(/\s/g, '');
      if (!/^\d+(\.\d+)?$/.test(numStr)) continue;
      const hasDot = numStr.includes('.');
      const asMm = unit === 'mm' || (!hasDot && unit !== 'm' && mmDefault);
      const r = Math.round(parseFloat(numStr) * (asMm ? 1 : 1000));
      if (r >= 0 && r <= MAX_READING) {
        const head = s.slice(0, m.index) + groups.slice(0, i).join(' ');
        return { r, rest: head };
      }
    }
    return null;
  }

  const cleanName = (s) => String(s || '').replace(/^[\s、。,.のはがを:：]+|[\s、。,のはがを:：]+$/g, '').slice(0, 20);

  // 聞き取った文を読み解く。
  //  { kind:'obs', type:'BS'|'FS'|'IS'|null, point, r }  type が null は「数字だけ」
  //  { kind:'undo' } / { kind:'name', point } / { kind:'unknown' }
  function parseUtterance(text, opts) {
    const mmDefault = !opts || opts.mmDefault !== false;
    const s = normalize(text);
    if (!s) return { kind: 'unknown' };
    const upper = s.toUpperCase();
    let hit = null;
    for (const k of KEYWORDS) {
      for (const w of k.words) {
        const i = upper.indexOf(w.toUpperCase());
        if (i >= 0 && (!hit || i < hit.index || (i === hit.index && w.length > hit.len))) {
          hit = { kind: k.kind, index: i, len: w.length };
        }
      }
    }
    if (!hit) {
      const got = extractReading(s, mmDefault);
      if (got && !cleanName(got.rest)) return { kind: 'obs', type: null, point: '', r: got.r };
      return { kind: 'unknown' };
    }
    if (hit.kind === 'undo') return { kind: 'undo' };
    const rest = s.slice(hit.index + hit.len);
    if (hit.kind === 'name') {
      const point = cleanName(rest);
      return point ? { kind: 'name', point } : { kind: 'unknown' };
    }
    const got = extractReading(rest, mmDefault);
    if (!got) return { kind: 'unknown', type: hit.kind };
    return { kind: 'obs', type: hit.kind, point: cleanName(got.rest), r: got.r };
  }

  function newJob(id, name) {
    return { id, name: name || '現場', startName: 'BM', startGH: null, endGH: null, distKm: null, tolK: 20, obs: [] };
  }

  // いま器械が据わっていて、前視・中間を受けられる状態か
  function setupOpen(obs) {
    for (let i = obs.length - 1; i >= 0; i--) {
      if (obs[i].type === 'BS') return true;
      if (obs[i].type === 'FS') return false;
    }
    return false;
  }

  // この種類の読みを続けて入れられるか。入れられないときは理由を返す
  function canAdd(obs, type) {
    const open = setupOpen(obs);
    if (type === 'BS') return open ? '先に前視を入れてください' : '';
    return open ? '' : '先に後視を入れてください';
  }

  const nextType = (obs) => (setupOpen(obs) ? 'FS' : 'BS');

  function autoName(obs, type) {
    if (type === 'FS') return 'TP' + (obs.filter((o) => o.type === 'FS').length + 1);
    if (type === 'IS') return String(obs.filter((o) => o.type === 'IS').length + 1);
    return '';
  }

  // 器高式で野帳の行を組み立てる。もりかえ点は前視と次の後視を同じ行に並べる
  function compute(job) {
    const rows = [];
    const start = job.startGH == null ? 0 : job.startGH;
    let ih = null;
    let gh = start;
    let sumBS = 0;
    let sumFS = 0;
    let pendingBS = 0;
    let last = null;
    let lastRow = null;
    let hasError = false;
    for (const o of job.obs) {
      let row;
      if (o.type === 'BS') {
        if (last && last.type === 'FS' && lastRow.gh != null) {
          row = lastRow;
        } else {
          row = { point: rows.length ? '' : job.startName || 'BM', gh, ids: {}, note: o.note || '' };
          if (rows.length) row.error = '前視がないまま後視が続いています';
          rows.push(row);
        }
        row.bs = o.r;
        row.ids.bs = o.id;
        ih = gh + o.r;
        row.ih = ih;
        pendingBS = o.r;
      } else {
        row = { point: o.point || '', ids: {}, note: o.note || '' };
        row.gh = ih == null ? null : ih - o.r;
        if (ih == null) row.error = '後視がありません';
        if (o.type === 'FS') {
          row.fs = o.r;
          row.ids.fs = o.id;
          if (ih != null) {
            gh = row.gh;
            sumBS += pendingBS;
            sumFS += o.r;
          }
          pendingBS = 0;
          ih = null;
        } else {
          row.is = o.r;
          row.ids.is = o.id;
        }
        rows.push(row);
      }
      if (row.error) hasError = true;
      last = o;
      lastRow = row;
    }
    const closed = !!last && last.type === 'FS' && !hasError;
    const out = { rows, sumBS, sumFS, startGH: start, lastGH: gh, closed, hasError, misclosure: null, tol: null, ok: null };
    if (closed && job.endGH != null) {
      out.misclosure = gh - job.endGH;
      if (job.distKm > 0 && job.tolK > 0) {
        out.tol = job.tolK * Math.sqrt(job.distKm);
        out.ok = Math.abs(out.misclosure) <= out.tol;
      }
    }
    return out;
  }

  const csvCell = (v) => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  function toCSV(job) {
    const c = compute(job);
    const lines = [['測点', '後視', '器械高', '前視', '中間点', '地盤高', '備考']];
    for (const r of c.rows) lines.push([r.point, fmt(r.bs), fmt(r.ih), fmt(r.fs), fmt(r.is), fmt(r.gh), r.note || r.error || '']);
    lines.push([]);
    lines.push(['計', fmt(c.sumBS), '', fmt(c.sumFS), '', '', '後視計−前視計 = ' + fmt(c.sumBS - c.sumFS)]);
    if (c.misclosure != null) lines.push(['閉合差', '', '', '', '', fmt(c.misclosure), '終点の既知標高 ' + fmt(job.endGH)]);
    return lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  return { TYPE_LABEL, MAX_READING, fmt, parseMeters, normalize, extractReading, parseUtterance, newJob, setupOpen, canAdd, nextType, autoName, compute, toCSV };
});
