// 患者の測定一覧: 来院ごとに施術前/施術後をまとめて表示し、新規測定・比較を行う
import * as db from '../db.js';
import { newId, GROUPS, VIEWS, GROUP_PRESETS, PHASES, phaseLabel, visitKey, sessionGroups } from '../models.js';
import { exportSessionCsv, exportPatientCsv } from '../csv/csvExport.js';
import { esc } from './patientList.js';

export async function render(root, { patientId }, ctx) {
  const patient = await db.get('patients', patientId);
  ctx.setHeader(patient.name + ' さん', true);

  const sessions = await db.listSessions(patientId);

  root.innerHTML = `
    <div class="row" style="margin-bottom:14px">
      <button class="primary grow" id="newBtn">＋ 新規測定を開始</button>
      <button class="secondary" id="reportBtn" ${sessions.length === 0 ? 'disabled' : ''}>比較レポート</button>
      <button class="secondary" id="csvAllBtn" ${sessions.length === 0 ? 'disabled' : ''}>CSV（全回）</button>
    </div>
    <div id="visits"></div>
  `;

  const wrap = root.querySelector('#visits');
  if (sessions.length === 0) {
    wrap.innerHTML = '<div class="empty">まだ測定記録がありません</div>';
  }

  // 来院単位にまとめる（施術前と施術後を1枚のカードに）
  const visits = [];
  const byKey = new Map();
  for (const s of sessions) {
    const k = visitKey(s);
    if (!byKey.has(k)) { byKey.set(k, []); visits.push({ key: k, list: byKey.get(k) }); }
    byKey.get(k).push(s);
  }

  const order = { pre: 0, single: 1, post: 2 };
  for (const visit of visits) {
    visit.list.sort((a, b) => (order[a.phase] ?? 1) - (order[b.phase] ?? 1));
    const pre = visit.list.find((s) => s.phase === 'pre');
    const post = visit.list.find((s) => s.phase === 'post');

    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="row" style="margin-bottom:8px">
        <b class="grow">${visit.list[0].date}</b>
        ${pre && post ? '<span class="badge">施術前後あり</span>' : ''}
      </div>
      <div class="visitrows"></div>`;
    const rows = card.querySelector('.visitrows');

    for (const s of visit.list) {
      const ms = await db.listMeasurements(s.id);
      const total = sessionGroups(s).length;
      const done = new Set(ms.map((m) => m.groupKey)).size;
      const row = document.createElement('div');
      row.className = 'sessionrow';
      row.innerHTML = `
        <span class="badge ${s.phase === 'post' ? 'done' : s.phase === 'pre' ? 'pink' : ''}">${phaseLabel(s)}</span>
        <div class="grow">
          <div class="sub">${done} / ${total} グループ測定済み</div>
        </div>
        ${s.status === 'completed' ? '<span class="badge done">完了</span>' : '<span class="badge pink">測定中</span>'}
        <button class="secondary small csvBtn">CSV</button>
        <button class="danger small delBtn">削除</button>
        <span class="chev">›</span>`;
      row.addEventListener('click', () => ctx.nav('sessionDetail', { patientId, sessionId: s.id }));
      row.querySelector('.csvBtn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await exportSessionCsv(patientId, s.id);
        ctx.toast('CSVを書き出しました');
      });
      row.querySelector('.delBtn').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!confirm(`${s.date} の「${phaseLabel(s)}」を削除しますか？（写真・数値もすべて削除されます）`)) return;
        await db.deleteSession(s.id);
        ctx.toast('削除しました');
        render(root, { patientId }, ctx);
      });
      rows.appendChild(row);
    }

    // 来院単位の操作: 施術後の測定を足す / 前後を比較する
    const actions = document.createElement('div');
    actions.className = 'row';
    actions.style.marginTop = '10px';
    if (pre && !post) {
      const b = document.createElement('button');
      b.className = 'primary small';
      b.textContent = '＋ 施術後を測定';
      b.addEventListener('click', async () => {
        const s = await createSession(patientId, {
          date: pre.date, phase: 'post', visitId: visitKey(pre), groupKeys: pre.groupKeys,
        });
        ctx.nav('sessionDetail', { patientId, sessionId: s.id });
      });
      actions.appendChild(b);
    }
    if (pre && post) {
      const b = document.createElement('button');
      b.className = 'primary small';
      b.textContent = '施術前後を比較';
      b.addEventListener('click', () =>
        ctx.nav('report', { patientId, curId: post.id, pastId: pre.id }));
      actions.appendChild(b);
    }
    if (actions.children.length) card.appendChild(actions);
    wrap.appendChild(card);
  }

  root.querySelector('#newBtn').addEventListener('click', () =>
    showNewSessionModal(patientId, sessions, ctx, async (session) => {
      ctx.nav('sessionDetail', { patientId, sessionId: session.id });
    }));

  root.querySelector('#reportBtn').addEventListener('click', () => ctx.nav('report', { patientId }));

  root.querySelector('#csvAllBtn').addEventListener('click', async () => {
    await exportPatientCsv(patientId);
    ctx.toast('全セッションのCSVを書き出しました');
  });
}

export async function createSession(patientId, { date, phase, visitId, groupKeys }) {
  const id = newId('s');
  const session = {
    id, patientId,
    date: date || new Date().toISOString().slice(0, 10),
    phase: phase || 'single',
    visitId: visitId || id,
    groupKeys: groupKeys && groupKeys.length ? groupKeys.slice() : GROUPS.map((g) => g.key),
    status: 'in_progress', note: '', createdAt: new Date().toISOString(),
  };
  await db.put('sessions', session);
  return session;
}

// 測定する項目を選んでから開始する
export function showNewSessionModal(patientId, sessions, ctx, onStart) {
  // 直前の測定と同じ項目を初期選択にする（毎回同じ項目を測ることが多いため）
  const prev = sessions[0];
  const initial = new Set(prev && prev.groupKeys && prev.groupKeys.length
    ? prev.groupKeys
    : GROUPS.map((g) => g.key));

  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `
    <div class="modal">
      <h2>新しい測定</h2>
      <label class="field"><span>測定日</span>
        <input type="date" id="nDate" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label class="field"><span>区分</span>
        <select id="nPhase">
          <option value="single">${PHASES.single}（日をあけた経過の比較に使う）</option>
          <option value="pre">${PHASES.pre}（このあと施術後も測り、その場の変化を見る）</option>
        </select>
        <span class="hint" style="display:block;margin-top:4px;font-weight:400">
          どちらの区分でも、あとから任意の2回を選んで比較できます。
          数週間〜数か月のケアの経過をみる場合は「${PHASES.single}」のままで構いません。
        </span>
      </label>
      <div class="field"><span style="display:block;margin-bottom:5px;font-weight:600">測定する項目</span>
        <div class="row" id="presets" style="gap:6px;margin-bottom:10px"></div>
        <div class="selgrid" id="selgrid"></div>
      </div>
      <div class="row" style="justify-content:space-between;margin-top:10px">
        <span class="hint" id="selCount"></span>
        <span>
          <button class="secondary" id="nCancel">キャンセル</button>
          <button class="primary" id="nStart">測定を開始</button>
        </span>
      </div>
    </div>`;
  document.body.appendChild(bg);

  const grid = bg.querySelector('#selgrid');
  let lastView = null;
  for (const g of GROUPS) {
    if (g.view !== lastView) {
      lastView = g.view;
      const h = document.createElement('div');
      h.className = 'selhead';
      h.textContent = VIEWS[g.view];
      grid.appendChild(h);
    }
    const lab = document.createElement('label');
    lab.className = 'selitem';
    lab.innerHTML = `<input type="checkbox" value="${g.key}" ${initial.has(g.key) ? 'checked' : ''}><span>${esc(g.label)}</span>`;
    grid.appendChild(lab);
  }

  const boxes = () => [...grid.querySelectorAll('input[type=checkbox]')];
  const updateCount = () => {
    const n = boxes().filter((b) => b.checked).length;
    bg.querySelector('#selCount').textContent = `${n} グループを選択中`;
    bg.querySelector('#nStart').disabled = n === 0;
  };
  grid.addEventListener('change', updateCount);
  updateCount();

  const presets = bg.querySelector('#presets');
  for (const p of GROUP_PRESETS) {
    const b = document.createElement('button');
    b.className = 'secondary small';
    b.textContent = p.label;
    b.addEventListener('click', () => {
      const set = new Set(p.groupKeys);
      boxes().forEach((cb) => { cb.checked = set.has(cb.value); });
      updateCount();
    });
    presets.appendChild(b);
  }

  bg.querySelector('#nCancel').addEventListener('click', () => bg.remove());
  bg.querySelector('#nStart').addEventListener('click', async () => {
    const groupKeys = boxes().filter((b) => b.checked).map((b) => b.value);
    if (!groupKeys.length) { ctx.toast('項目を1つ以上選んでください'); return; }
    const session = await createSession(patientId, {
      date: bg.querySelector('#nDate').value,
      phase: bg.querySelector('#nPhase').value,
      groupKeys,
    });
    bg.remove();
    onStart(session);
  });
}
