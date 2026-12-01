// 水準野帳：画面と音声入力
(function () {
  const L = SuijunLogic;
  const KEY = 'suijun-v1';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---- 保存 ----
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.jobs) && s.jobs.length) {
        s.settings = Object.assign({ mmDefault: true, readback: true }, s.settings);
        return s;
      }
    } catch (e) { /* 壊れていたら作り直す */ }
    const j = L.newJob(uid(), '現場1');
    return { jobs: [j], currentId: j.id, settings: { mmDefault: true, readback: true } };
  }
  let state = load();
  const save = () => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { setHeard('保存できませんでした', 'ng'); }
  };
  const job = () => state.jobs.find((j) => j.id === state.currentId) || state.jobs[0];

  let selType = L.nextType(job().obs);
  let pendingName = ''; // 「点名 ○○」で先に言われた名前

  // ---- 表示 ----
  function setHeard(text, cls) {
    const el = $('#heard');
    el.textContent = text;
    el.className = cls || '';
  }

  function render() {
    const j = job();
    const c = L.compute(j);
    $('#job-btn').innerHTML = `<b>${esc(j.name)}</b><small>${esc(j.startName || 'BM')} ${j.startGH == null ? '標高未設定' : 'H=' + L.fmt(j.startGH)}</small>`;
    $('#notice').innerHTML = j.startGH == null
      ? '出発点の標高が未設定です（仮に 0.000 で計算中）<button class="btn ghost" id="notice-set">設定する</button>'
      : '';
    const lastIdx = c.rows.length - 1;
    $('#rows').innerHTML = c.rows.map((r, i) => {
      const cls = [i === lastIdx ? 'latest' : '', r.error ? 'err' : ''].join(' ').trim();
      let html = `<tr data-i="${i}" class="${cls}"><td class="pt">${esc(r.point)}</td><td class="bs">${L.fmt(r.bs)}</td><td class="ih">${L.fmt(r.ih)}</td><td class="fs">${L.fmt(r.fs)}</td><td class="is">${L.fmt(r.is)}</td><td class="gh">${L.fmt(r.gh)}</td></tr>`;
      if (r.error) html += `<tr data-i="${i}" class="msg"><td colspan="6">⚠ ${esc(r.error)}</td></tr>`;
      else if (r.note) html += `<tr data-i="${i}" class="note"><td colspan="6">${esc(r.note)}</td></tr>`;
      return html;
    }).join('') || '<tr><td colspan="6" class="empty">まだ記録がありません。<br>「後視 1.234」と話すか、下の欄に入力してください。</td></tr>';

    let sum = '';
    if (c.rows.length) {
      sum += `<dt>後視計 − 前視計</dt><dd>${L.fmt(c.sumBS)} − ${L.fmt(c.sumFS)} = ${L.fmt(c.sumBS - c.sumFS)}</dd>`;
      sum += `<dt>地盤高の差（最後のもりかえ点 − 出発点）</dt><dd>${L.fmt(c.lastGH - c.startGH)}</dd>`;
      if (c.misclosure != null) {
        const cls = c.ok == null ? '' : c.ok ? 'ok' : 'ng';
        const sign = c.misclosure > 0 ? '+' : '';
        sum += `<dt>閉合差（終点 H=${L.fmt(j.endGH)}）</dt><dd class="${cls}">${sign}${c.misclosure} mm</dd>`;
        if (c.tol != null) sum += `<dt>許容範囲 ${j.tolK}mm×√${j.distKm}km</dt><dd class="${cls}">±${c.tol.toFixed(1)} mm ${c.ok ? '◯' : '✕ 超過'}</dd>`;
      } else if (j.endGH != null) {
        sum += `<dt>閉合差</dt><dd>終点の前視で終わると表示</dd>`;
      }
    }
    $('#summary').innerHTML = sum ? `<dl>${sum}</dl>` : '';

    document.querySelectorAll('.types button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === selType)));
    $('#in-point').placeholder = pendingName || (selType === 'BS' ? (j.obs.length ? 'もりかえ点' : j.startName || 'BM') : L.autoName(j.obs, selType));
    $('#in-point').disabled = selType === 'BS';
    $('#undo-btn').disabled = !j.obs.length;
  }

  function scrollToEnd() {
    const m = $('#main');
    m.scrollTop = m.scrollHeight;
  }

  // ---- 記録 ----
  // 読みを 1 つ足す。うまくいかなければ理由を返す
  function addObs(type, point, r) {
    const j = job();
    const why = L.canAdd(j.obs, type);
    if (why) return why;
    const name = type === 'BS' ? '' : point || pendingName || L.autoName(j.obs, type);
    if (type === 'BS' && !j.obs.length && (point || pendingName)) j.startName = point || pendingName;
    j.obs.push({ id: uid(), type, point: name, r });
    pendingName = '';
    selType = L.nextType(j.obs);
    save();
    render();
    scrollToEnd();
    if (navigator.vibrate) navigator.vibrate(40);
    return '';
  }

  function undo() {
    const j = job();
    const o = j.obs.pop();
    if (!o) return null;
    selType = L.nextType(j.obs);
    save();
    render();
    scrollToEnd();
    return o;
  }

  // 聞き取り・手入力の結果をまとめて処理する。話して返す文も決める
  function handle(parsed, sourceText) {
    if (parsed.kind === 'undo') {
      const o = undo();
      const msg = o ? `取り消し：${L.TYPE_LABEL[o.type]} ${L.fmt(o.r)}` : '取り消すものがありません';
      setHeard(msg, o ? 'ok' : 'ng');
      say(o ? `${L.TYPE_LABEL[o.type]}、${L.fmt(o.r)}を取り消しました` : msg);
      return true;
    }
    if (parsed.kind === 'name') {
      pendingName = parsed.point;
      render();
      setHeard(`次の点名：${parsed.point}`, 'ok');
      say(`点名、${parsed.point}`);
      return true;
    }
    if (parsed.kind === 'obs') {
      const type = parsed.type || selType;
      const usedName = type === 'BS' ? '' : parsed.point || pendingName;
      const why = addObs(type, parsed.point, parsed.r);
      if (why) {
        setHeard(`✕ ${L.TYPE_LABEL[type]} ${L.fmt(parsed.r)}：${why}`, 'ng');
        say(why);
        return true;
      }
      setHeard(`✓ ${L.TYPE_LABEL[type]} ${usedName ? usedName + ' ' : ''}${L.fmt(parsed.r)}`, 'ok');
      say(`${L.TYPE_LABEL[type]}、${usedName ? usedName + '、' : ''}${L.fmt(parsed.r)}`);
      return true;
    }
    if (sourceText != null) setHeard(`？ 「${sourceText}」`, 'ng');
    return false;
  }

  // ---- 読み上げ ----
  let speaking = false;
  let speakTimer = 0;
  function say(text) {
    if (!state.settings.readback || !('speechSynthesis' in window) || !text) return;
    // 読み上げの声をマイクが拾って二重に記録しないよう、話している間は聞き取りを止める
    speaking = true;
    stopRec();
    const done = () => {
      if (!speaking) return;
      speaking = false;
      clearTimeout(speakTimer);
      if (listening) startRec();
    };
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ja-JP';
      u.rate = 1.15;
      u.onend = done;
      u.onerror = done;
      speechSynthesis.speak(u);
      clearTimeout(speakTimer);
      speakTimer = setTimeout(done, 6000); // 終了の通知が来ない端末の保険
    } catch (e) {
      done();
    }
  }

  // ---- 聞き取り ----
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  let listening = false; // 利用者が「聞き取り中」にしているか
  let wakeLock = null;

  function startRec() {
    if (!SR || rec || speaking) return;
    const r = new SR();
    r.lang = 'ja-JP';
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 3;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res.isFinal) {
          setHeard('… ' + res[0].transcript);
          continue;
        }
        // 候補のうち、意味の取れた最初のものを採る
        let parsed = null;
        for (let k = 0; k < res.length; k++) {
          const p = L.parseUtterance(res[k].transcript, state.settings);
          if (p.kind !== 'unknown') { parsed = p; break; }
        }
        handle(parsed || { kind: 'unknown' }, res[0].transcript.trim());
      }
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        listening = false;
        setHeard('マイクが許可されていません。ブラウザの設定で許可してください', 'ng');
      } else if (e.error === 'network') {
        setHeard('音声の聞き取りには通信が必要です（圏外では手入力で）', 'ng');
      }
    };
    r.onend = () => {
      if (rec === r) rec = null;
      // 無音が続くと勝手に止まるので、聞き取り中ならつなぎ直す
      if (listening && !speaking) setTimeout(startRec, 250);
      renderMic();
    };
    rec = r;
    try { r.start(); } catch (e) { rec = null; }
  }

  function stopRec() {
    const r = rec;
    rec = null;
    if (r) { try { r.abort(); } catch (e) { /* すでに止まっている */ } }
  }

  async function setListening(on) {
    listening = on;
    if (on) {
      setHeard('聞いています…「後視 1.234」のように話してください');
      startRec();
      try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* 使えない端末はそのまま */ }
    } else {
      stopRec();
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      speaking = false;
      if (wakeLock) { try { wakeLock.release(); } catch (e) { /* 解放済み */ } wakeLock = null; }
      setHeard('');
    }
    renderMic();
  }

  function renderMic() {
    const b = $('#mic-btn');
    if (!SR) {
      b.disabled = true;
      $('#mic-label').textContent = 'このブラウザは音声入力に未対応';
      return;
    }
    b.setAttribute('aria-pressed', String(listening));
    $('#mic-label').textContent = listening ? '聞き取り中（止める）' : '音声入力を始める';
  }

  // 画面を戻したときに画面消灯の防止を取り直す
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && listening && navigator.wakeLock) {
      try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* そのまま */ }
    }
  });

  // ---- ダイアログ ----
  const dlg = $('#dialog');
  let onSubmit = null;
  let onDelete = null;
  function openDialog(title, bodyHtml, opts) {
    opts = opts || {};
    $('#dialog-title').textContent = title;
    $('#dialog-body').innerHTML = bodyHtml;
    onSubmit = opts.onSubmit || null;
    onDelete = opts.onDelete || null;
    $('#dialog-submit').hidden = !onSubmit;
    $('#dialog-delete').hidden = !onDelete;
    $('#dialog-delete').textContent = opts.deleteLabel || '削除';
    if (dlg.open) dlg.close();
    dlg.showModal();
  }
  const field = (name, label, value, attrs) =>
    `<label>${esc(label)}<input name="${name}" value="${esc(value == null ? '' : value)}" ${attrs || ''}></label>`;
  const check = (name, label, on) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}>${esc(label)}</label>`;

  $('#dialog-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!onSubmit) return;
    const err = onSubmit(new FormData(e.target));
    if (err) { alert(err); return; }
    dlg.close();
    save();
    render();
  });
  $('#dialog-cancel').addEventListener('click', () => dlg.close());
  $('#dialog-delete').addEventListener('click', () => {
    if (onDelete && onDelete() !== false) {
      dlg.close();
      save();
      render();
    }
  });

  // 空欄は null、数字でなければ undefined
  const metersOrNull = (v) => {
    if (!String(v || '').trim()) return null;
    const mm = L.parseMeters(v);
    return mm == null ? undefined : mm;
  };

  function jobDialog(j, isNew) {
    openDialog(isNew ? '新しい現場' : '現場の設定',
      field('name', '現場名・路線名', j.name, 'required') +
      field('startName', '出発点の名前', j.startName) +
      field('startGH', '出発点の標高（m）', L.fmt(j.startGH), 'inputmode="decimal" placeholder="例 12.345"') +
      field('endGH', '終点の既知標高（m）※閉合差を出すとき', L.fmt(j.endGH), 'inputmode="decimal" placeholder="空欄でもよい"') +
      field('distKm', '路線長 S（km）※許容範囲を出すとき', j.distKm == null ? '' : j.distKm, 'inputmode="decimal" placeholder="空欄でもよい"') +
      field('tolK', '許容範囲の係数 K（mm）… K×√S', j.tolK == null ? '' : j.tolK, 'inputmode="decimal"'),
      {
        onSubmit: (fd) => {
          const s = metersOrNull(fd.get('startGH'));
          const e = metersOrNull(fd.get('endGH'));
          if (s === undefined || e === undefined) return '標高は「12.345」のように数字で入れてください';
          const dist = String(fd.get('distKm')).trim() ? parseFloat(fd.get('distKm')) : null;
          const k = String(fd.get('tolK')).trim() ? parseFloat(fd.get('tolK')) : null;
          if ((dist != null && !(dist > 0)) || (k != null && !(k > 0))) return '路線長と係数は 0 より大きい数字で入れてください';
          Object.assign(j, { name: String(fd.get('name')).trim() || '現場', startName: String(fd.get('startName')).trim() || 'BM', startGH: s, endGH: e, distKm: dist, tolK: k });
          if (isNew) {
            state.jobs.push(j);
            state.currentId = j.id;
            selType = 'BS';
            pendingName = '';
          }
          return '';
        },
      });
  }

  function rowDialog(i) {
    const j = job();
    const row = L.compute(j).rows[i];
    if (!row) return;
    const find = (id) => j.obs.find((o) => o.id === id);
    const main = find(row.ids.fs || row.ids.is); // 点名と備考を持つ読み
    const bs = find(row.ids.bs);
    let body = main ? field('point', '点名', main.point) : field('startName', '点名（出発点）', j.startName);
    if (row.ids.fs) body += field('fs', '前視', L.fmt(row.fs), 'inputmode="decimal" required');
    if (row.ids.is) body += field('is', '中間', L.fmt(row.is), 'inputmode="decimal" required');
    if (bs) body += field('bs', '後視', L.fmt(row.bs), 'inputmode="decimal" required');
    body += field('note', '備考', (main || bs).note || '');
    openDialog('記録の修正', body, {
      onSubmit: (fd) => {
        const next = {};
        for (const k of ['fs', 'is', 'bs']) {
          if (!fd.has(k)) continue;
          const got = L.extractReading(String(fd.get(k)), state.settings.mmDefault);
          if (!got || got.rest.trim()) return `読みは 0〜${L.fmt(L.MAX_READING)} の数字で入れてください`;
          next[k] = got.r;
        }
        if (main) main.point = String(fd.get('point')).trim();
        else j.startName = String(fd.get('startName')).trim() || 'BM';
        if (main && (next.fs != null || next.is != null)) main.r = next.fs != null ? next.fs : next.is;
        if (bs && next.bs != null) bs.r = next.bs;
        (main || bs).note = String(fd.get('note')).trim();
        return '';
      },
      deleteLabel: 'この行を削除',
      onDelete: () => {
        if (!confirm('この行を削除しますか？')) return false;
        const ids = Object.values(row.ids);
        j.obs = j.obs.filter((o) => !ids.includes(o.id));
        selType = L.nextType(j.obs);
        return true;
      },
    });
  }

  function jobsDialog() {
    const list = state.jobs.map((j) =>
      `<button type="button" data-job="${esc(j.id)}" class="${j.id === state.currentId ? 'current' : ''}">${esc(j.name)}（${j.obs.length} 件）</button>`).join('');
    openDialog('現場の切り替え', `<div class="list">${list}</div>`, {
      deleteLabel: 'いまの現場を削除',
      onDelete: () => {
        const j = job();
        if (!confirm(`「${j.name}」の記録をすべて削除しますか？元に戻せません。`)) return false;
        state.jobs = state.jobs.filter((x) => x.id !== j.id);
        if (!state.jobs.length) state.jobs.push(L.newJob(uid(), '現場1'));
        state.currentId = state.jobs[0].id;
        selType = L.nextType(job().obs);
        return true;
      },
    });
  }

  function settingsDialog() {
    openDialog('入力の設定',
      check('mmDefault', '小数点のない数字は mm として扱う（「1234」→ 1.234）', state.settings.mmDefault) +
      check('readback', '記録した内容を声で読み返す', state.settings.readback),
      { onSubmit: (fd) => { state.settings.mmDefault = fd.has('mmDefault'); state.settings.readback = fd.has('readback'); return ''; } });
  }

  function helpDialog() {
    openDialog('話し方', `<div class="help">
      <p>マイクのボタンを押すと聞き取りを続けます。区切って 1 件ずつ話してください。</p>
      <h3>読みを記録する</h3>
      <ul><li><code>後視 1.234</code>（「バック」でも可）</li><li><code>前視 0.987</code>（「フォア」でも可）</li><li><code>中間 1.500</code></li>
      <li>数字だけ <code>1.234</code> … 画面で選ばれている種類で記録</li>
      <li><code>1234</code> のように 4 桁で言うと mm として 1.234</li></ul>
      <h3>点名を付ける</h3>
      <ul><li><code>中間 No.3 1.500</code> … 種類・点名・読みの順</li><li><code>点名 No.3</code> … 次に記録する読みの点名</li>
      <li>言わなければ TP1、TP2…／1、2…と自動で付きます</li></ul>
      <h3>直す</h3>
      <ul><li><code>取り消し</code> … 最後の 1 件を消す</li><li>表の行をタップすると数字や点名を直せます</li></ul>
      <h3>注意</h3>
      <p>記録のたびに内容を読み返します。読みが違っていたら「取り消し」と言ってください。聞き取りには通信が必要です。圏外や騒音の大きい場所では下の欄から手で入力できます。</p>
    </div>`);
  }

  function menuDialog() {
    openDialog('メニュー', `<div class="list">
      <button type="button" data-act="job">現場の設定（標高・閉合差）</button>
      <button type="button" data-act="new">新しい現場を作る</button>
      <button type="button" data-act="jobs">現場を切り替える</button>
      <button type="button" data-act="csv">CSV で書き出す</button>
      <button type="button" data-act="settings">入力の設定</button>
      <button type="button" data-act="help">話し方</button>
    </div>`);
  }

  function exportCSV() {
    const j = job();
    const blob = new Blob(['﻿' + L.toCSV(j)], { type: 'text/csv' }); // Excel で文字化けしないよう BOM を付ける
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${j.name.replace(/[\\/:*?"<>|]/g, '_')}_水準.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---- 操作 ----
  $('#dialog-body').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.job) {
      state.currentId = b.dataset.job;
      selType = L.nextType(job().obs);
      pendingName = '';
      dlg.close();
      save();
      render();
      return;
    }
    const act = b.dataset.act;
    if (!act) return;
    dlg.close();
    if (act === 'job') jobDialog(job(), false);
    if (act === 'new') jobDialog(L.newJob(uid(), `現場${state.jobs.length + 1}`), true);
    if (act === 'jobs') jobsDialog();
    if (act === 'csv') exportCSV();
    if (act === 'settings') settingsDialog();
    if (act === 'help') helpDialog();
  });
  $('#menu-btn').addEventListener('click', menuDialog);
  $('#job-btn').addEventListener('click', () => jobDialog(job(), false));
  $('#notice').addEventListener('click', (e) => { if (e.target.id === 'notice-set') jobDialog(job(), false); });
  $('#rows').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-i]');
    if (tr) rowDialog(Number(tr.dataset.i));
  });
  document.querySelector('.types').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-type]');
    if (!b) return;
    selType = b.dataset.type;
    render();
  });
  $('#entry').addEventListener('submit', (e) => {
    e.preventDefault();
    const got = L.extractReading($('#in-reading').value, state.settings.mmDefault);
    if (!got || got.rest.trim()) {
      setHeard(`✕ 読みは 0〜${L.fmt(L.MAX_READING)} の数字で入れてください`, 'ng');
      return;
    }
    const before = job().obs.length;
    handle({ kind: 'obs', type: selType, point: $('#in-point').value.trim(), r: got.r });
    if (job().obs.length > before) {
      $('#in-reading').value = '';
      $('#in-point').value = '';
    }
  });
  $('#undo-btn').addEventListener('click', () => handle({ kind: 'undo' }));
  $('#mic-btn').addEventListener('click', () => setListening(!listening));

  render();
  renderMic();
  scrollToEnd();

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
