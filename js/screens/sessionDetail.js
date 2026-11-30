// 測定の詳細: 選んだ撮影グループのチェックリスト・進捗・完了操作
import * as db from '../db.js';
import { GROUPS, VIEWS, itemsOfGroup, phaseLabel, visitKey, sessionGroups } from '../models.js';
import { exportSessionCsv } from '../csv/csvExport.js';
import { createSession, showNewSessionModal } from './sessionList.js';

export async function render(root, { patientId, sessionId }, ctx) {
  const [patient, session, mmap] = await Promise.all([
    db.get('patients', patientId),
    db.get('sessions', sessionId),
    db.getMeasurementMap(sessionId),
  ]);
  const phase = phaseLabel(session);
  ctx.setHeader(`${patient.name} さん ${session.date}（${phase}）`, true);

  const groups = sessionGroups(session);
  const doneGroup = (g) => itemsOfGroup(g.key).every((it) => mmap[it.key]);
  const doneCount = groups.filter(doneGroup).length;
  const allDone = doneCount === groups.length;

  // 同じ来院の相手（施術前⇔施術後）を探す
  const siblings = (await db.listSessions(patientId)).filter(
    (s) => s.id !== session.id && visitKey(s) === visitKey(session));
  const counterpart = siblings.find((s) => s.phase === (session.phase === 'pre' ? 'post' : 'pre'));

  root.innerHTML = `
    <div class="card">
      <div class="row">
        <div class="grow">
          <span class="badge ${session.phase === 'post' ? 'done' : session.phase === 'pre' ? 'pink' : ''}">${phase}</span>
          <b style="margin-left:6px">進捗: ${doneCount} / ${groups.length}</b> グループ
        </div>
        <label style="font-size:13px">測定日
          <input type="date" id="dateInput" value="${session.date}" style="width:auto;display:inline-block;padding:6px 8px;font-size:14px">
        </label>
        <button class="secondary small" id="editBtn">項目を変更</button>
        <button class="secondary small" id="csvBtn">CSV書き出し</button>
        ${session.status !== 'completed'
          ? `<button class="primary small" id="doneBtn">${allDone ? '測定を完了' : '途中でも完了にする'}</button>`
          : '<span class="badge done">完了</span>'}
      </div>
    </div>
    <div id="nextbar"></div>
    <div id="groups"></div>
    <div id="afterbar"></div>
  `;

  const wrap = root.querySelector('#groups');
  let lastView = null;
  let nextTarget = null;
  for (const g of groups) {
    if (g.view !== lastView) {
      lastView = g.view;
      const h = document.createElement('h2');
      h.textContent = VIEWS[g.view];
      wrap.appendChild(h);
    }
    const done = doneGroup(g);
    if (!done && !nextTarget) nextTarget = g.key;
    const vals = itemsOfGroup(g.key)
      .filter((it) => mmap[it.key])
      .map((it) => `${it.label}: ${mmap[it.key].finalValue ?? '—'}${shortUnit(it.unit)}`)
      .join('　');
    const card = document.createElement('div');
    card.className = 'card grouprow' + (done ? ' done' : '');
    card.style.cursor = 'pointer';
    card.innerHTML = `
      <div class="check">${done ? '✓' : ''}</div>
      <div class="grow">
        <div style="font-weight:600">${g.label}</div>
        <div class="hint">${done ? vals : '姿勢: ' + g.pose}</div>
      </div>
      <button class="${done ? 'secondary' : 'primary'} small">${done ? '再測定' : '測定'}</button>`;
    card.addEventListener('click', () => ctx.nav('capture', { patientId, sessionId, groupKey: g.key }));
    wrap.appendChild(card);
  }

  if (nextTarget && session.status !== 'completed') {
    const g = GROUPS.find((x) => x.key === nextTarget);
    const bar = root.querySelector('#nextbar');
    bar.className = 'row';
    bar.style.marginBottom = '8px';
    bar.innerHTML = `<button class="primary grow" style="padding:16px">▶ 次の測定: ${g.label}</button>`;
    bar.querySelector('button').addEventListener('click', () =>
      ctx.nav('capture', { patientId, sessionId, groupKey: nextTarget }));
  }

  // 測定を終えたあとの導線: 施術後へ進む / 前後を比較する
  const after = root.querySelector('#afterbar');
  if (doneCount > 0) {
    const mk = (label, fn) => {
      const b = document.createElement('button');
      b.className = 'primary grow';
      b.style.padding = '16px';
      b.textContent = label;
      b.addEventListener('click', fn);
      return b;
    };
    after.className = 'row';
    after.style.marginTop = '14px';
    if (session.phase === 'pre' && !counterpart) {
      after.appendChild(mk('施術後の測定へ進む', async () => {
        const s = await createSession(patientId, {
          date: session.date, phase: 'post', visitId: visitKey(session), groupKeys: session.groupKeys,
        });
        if (session.status !== 'completed') { session.status = 'completed'; await db.put('sessions', session); }
        ctx.nav('sessionDetail', { patientId, sessionId: s.id }, { replace: true });
      }));
    }
    if (counterpart) {
      const pre = session.phase === 'pre' ? session : counterpart;
      const post = session.phase === 'pre' ? counterpart : session;
      after.appendChild(mk('施術前後を比較する', () =>
        ctx.nav('report', { patientId, curId: post.id, pastId: pre.id })));
    }
    // 日をあけた経過の比較（数週間〜数か月のケアの結果をみる場合）
    const others = (await db.listSessions(patientId)).filter((s) => s.id !== session.id);
    if (others.length) {
      const oldest = others.reduce((a, b) => (a.date <= b.date ? a : b));
      after.appendChild(mk('過去の測定と比較する', () =>
        ctx.nav('report', { patientId, curId: session.id, pastId: oldest.id })));
    }
  }

  // 過去の写真を取り込む場合に、その撮影日へ変更できるようにする
  root.querySelector('#dateInput').addEventListener('change', async (e) => {
    if (!e.target.value) return;
    session.date = e.target.value;
    await db.put('sessions', session);
    ctx.setHeader(`${patient.name} さん ${session.date}（${phase}）`, true);
    ctx.toast('測定日を変更しました');
  });

  root.querySelector('#editBtn').addEventListener('click', () =>
    showEditGroupsModal(session, mmap, ctx, async () => {
      await db.put('sessions', session);
      ctx.toast('測定項目を変更しました');
      render(root, { patientId, sessionId }, ctx);
    }));

  root.querySelector('#csvBtn').addEventListener('click', async () => {
    await exportSessionCsv(patientId, sessionId);
    ctx.toast('CSVを書き出しました');
  });

  root.querySelector('#doneBtn')?.addEventListener('click', async () => {
    session.status = 'completed';
    await db.put('sessions', session);
    ctx.toast('測定を完了にしました');
    render(root, { patientId, sessionId }, ctx);
  });
}

// 測定途中でも項目を増減できるようにする
function showEditGroupsModal(session, mmap, ctx, onSaved) {
  const selected = new Set(sessionGroups(session).map((g) => g.key));
  const measured = new Set();
  for (const g of GROUPS) {
    if (itemsOfGroup(g.key).some((it) => mmap[it.key])) measured.add(g.key);
  }

  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `
    <div class="modal">
      <h2>測定する項目</h2>
      <p class="hint">測定済みの項目は外せません（データを残すため）。</p>
      <div class="selgrid" id="g"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px">
        <button class="secondary" id="c">キャンセル</button>
        <button class="primary" id="s">保存</button>
      </div>
    </div>`;
  document.body.appendChild(bg);

  const grid = bg.querySelector('#g');
  let lastView = null;
  for (const g of GROUPS) {
    if (g.view !== lastView) {
      lastView = g.view;
      const h = document.createElement('div');
      h.className = 'selhead';
      h.textContent = VIEWS[g.view];
      grid.appendChild(h);
    }
    const locked = measured.has(g.key);
    const lab = document.createElement('label');
    lab.className = 'selitem' + (locked ? ' locked' : '');
    lab.innerHTML = `<input type="checkbox" value="${g.key}"
      ${selected.has(g.key) || locked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
      <span>${g.label}${locked ? '（測定済み）' : ''}</span>`;
    grid.appendChild(lab);
  }

  bg.querySelector('#c').addEventListener('click', () => bg.remove());
  bg.querySelector('#s').addEventListener('click', () => {
    const keys = [...grid.querySelectorAll('input')].filter((b) => b.checked).map((b) => b.value);
    if (!keys.length) { ctx.toast('項目を1つ以上選んでください'); return; }
    session.groupKeys = keys;
    bg.remove();
    onSaved();
  });
}

function shortUnit(u) {
  return u === 'deg' ? '°' : u === 'pct' ? '%' : '';
}
