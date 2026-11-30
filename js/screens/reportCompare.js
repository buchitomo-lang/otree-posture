// 比較レポート画面: 施術前後 / 過去の測定 を選んでプレビュー → 印刷 / PDF / CSV
import * as db from '../db.js';
import { phaseLabel, visitKey } from '../models.js';
import { buildReportHTML } from '../report/reportTemplate.js';
import { exportReportPdf } from '../report/pdfExport.js';
import { exportSessionCsv } from '../csv/csvExport.js';
import { composePhotoWithMarkers, snapshotOfGroup, handlesOfGroup } from '../report/photoOverlay.js';

export async function render(root, { patientId, curId, pastId }, ctx) {
  const patient = await db.get('patients', patientId);
  ctx.setHeader('比較レポート: ' + patient.name + ' さん', true);

  const sessions = await db.listSessions(patientId);
  if (sessions.length === 0) {
    root.innerHTML = '<div class="empty">測定記録がありません。先に測定してください。</div>';
    return;
  }

  // 指定が無ければ直近2回を初期表示にする（同じ日の施術前後も、日をあけた経過もこれで入る）
  let cur = curId ?? sessions[0].id;
  let prev = pastId ?? (sessions.find((s) => s.id !== cur)?.id ?? '');
  let showPhotos = true;
  let showMarkers = true;

  root.innerHTML = `
    <div class="card noprint">
      <div class="row">
        <label class="field grow" style="margin:0"><span>ビフォー（比較の基準）</span>
          <select id="pastSel">
            <option value="">（比較しない・1回分のみ表示）</option>
            ${options(sessions, prev)}
          </select>
        </label>
        <label class="field grow" style="margin:0"><span>アフター（比較する測定）</span>
          <select id="curSel">${options(sessions, cur)}</select>
        </label>
      </div>
      <div class="hint" style="margin-top:8px">
        同じ日の施術前後でも、数週間〜数か月あけたケアの経過でも、任意の2回を選んで比較できます。
      </div>
      <div class="row" id="quick" style="margin-top:8px;gap:6px">
        <span class="hint" style="margin-right:2px">よく使う比較:</span>
      </div>
      <div class="row" style="margin-top:12px">
        <label class="row" style="gap:6px;font-size:14px">
          <input type="checkbox" id="photoChk" checked style="width:auto"> 写真を載せる
        </label>
        <label class="row" style="gap:6px;font-size:14px">
          <input type="checkbox" id="markerChk" checked style="width:auto"> 写真にマーカーを表示
        </label>
        <div class="grow"></div>
        <button class="primary" id="printBtn">🖨 印刷（AirPrint）</button>
        <button class="primary" id="pdfBtn">PDF保存</button>
        <button class="secondary" id="csvBtn">CSV書き出し</button>
      </div>
    </div>
    <div class="report" id="reportArea"><div class="empty">読み込み中…</div></div>
  `;

  const urls = [];
  const cache = new Map();   // sessionId + マーカー有無 ごとに合成結果を使い回す
  async function loadSide(id) {
    if (!id) return null;
    const key = id + (showMarkers ? ':m' : ':p');
    if (cache.has(key)) return cache.get(key);

    const [session, map, photos, measurements] = await Promise.all([
      db.get('sessions', id),
      db.getMeasurementMap(id),
      db.listPhotos(id),
      db.listMeasurements(id),
    ]);
    for (const p of photos) {
      const points = showMarkers ? snapshotOfGroup(measurements, p.groupKey) : null;
      if (points) {
        try {
          p._url = await composePhotoWithMarkers(p, points, handlesOfGroup(p.groupKey));
        } catch {
          p._url = URL.createObjectURL(p.blob);   // 合成できなければ元の写真を使う
        }
      } else {
        p._url = URL.createObjectURL(p.blob);
      }
      urls.push(p._url);
    }
    const side = { session, map, photos, label: sideLabel(session) };
    cache.set(key, side);
    return side;
  }

  async function draw() {
    const after = await loadSide(cur);
    const before = prev && prev !== cur ? await loadSide(prev) : null;
    root.querySelector('#reportArea').innerHTML = buildReportHTML({
      patient, cur: after, past: before, showPhotos,
    });
  }
  await draw();

  // よく使う比較をワンタップで選べるようにする
  const quick = root.querySelector('#quick');
  const sorted = [...sessions].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const pairs = [];
  if (sorted.length >= 2) {
    pairs.push({ label: '初回 → 最新', past: sorted[0].id, cur: sorted[sorted.length - 1].id });
    if (sorted.length >= 3) {
      pairs.push({ label: '前回 → 最新', past: sorted[sorted.length - 2].id, cur: sorted[sorted.length - 1].id });
    }
  }
  for (const list of groupByVisit(sessions).values()) {
    const pre = list.find((s) => s.phase === 'pre');
    const post = list.find((s) => s.phase === 'post');
    if (pre && post) { pairs.push({ label: `${pre.date} の施術前後`, past: pre.id, cur: post.id }); break; }
  }
  for (const p of pairs) {
    const b = document.createElement('button');
    b.className = 'secondary small';
    b.textContent = p.label;
    b.addEventListener('click', () => {
      prev = p.past; cur = p.cur;
      root.querySelector('#pastSel').value = prev;
      root.querySelector('#curSel').value = cur;
      draw();
    });
    quick.appendChild(b);
  }
  if (pairs.length === 0) quick.style.display = 'none';

  root.querySelector('#curSel').addEventListener('change', (e) => { cur = e.target.value; draw(); });
  root.querySelector('#pastSel').addEventListener('change', (e) => { prev = e.target.value; draw(); });
  root.querySelector('#photoChk').addEventListener('change', (e) => {
    showPhotos = e.target.checked;
    root.querySelector('#markerChk').disabled = !showPhotos;
    draw();
  });
  root.querySelector('#markerChk').addEventListener('change', (e) => { showMarkers = e.target.checked; draw(); });

  root.querySelector('#printBtn').addEventListener('click', () => window.print());

  root.querySelector('#pdfBtn').addEventListener('click', async () => {
    ctx.toast('PDFを生成しています…');
    const s = sessions.find((x) => x.id === cur);
    await exportReportPdf(root.querySelector('#reportArea'),
      `otree_report_${patient.name}_${s.date}.pdf`);
    ctx.toast('PDFを保存しました');
  });

  root.querySelector('#csvBtn').addEventListener('click', async () => {
    await exportSessionCsv(patientId, cur);
    ctx.toast('CSVを書き出しました');
  });

  root._cleanup = () => urls.forEach((u) => URL.revokeObjectURL(u));
}

function groupByVisit(sessions) {
  const byVisit = new Map();
  for (const s of sessions) {
    const k = visitKey(s);
    if (!byVisit.has(k)) byVisit.set(k, []);
    byVisit.get(k).push(s);
  }
  return byVisit;
}

// 「2026-11-30 施術前」のように、日付と区分で見分けられるようにする
function sideLabel(s) {
  return s.phase === 'pre' || s.phase === 'post'
    ? `${s.date} ${phaseLabel(s)}`
    : s.date;
}

function options(sessions, selected) {
  return sessions
    .map((s) => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${sideLabel(s)}${s.status !== 'completed' ? '（測定中）' : ''}</option>`)
    .join('');
}
