// 比較レポート画面: 施術前後 / 過去の測定 を選んでプレビュー → 印刷 / PDF / CSV
import * as db from '../db.js';
import { phaseLabel, visitKey } from '../models.js';
import { buildReportHTML } from '../report/reportTemplate.js';
import { exportReportPdf } from '../report/pdfExport.js';
import { exportSessionCsv } from '../csv/csvExport.js';

export async function render(root, { patientId, curId, pastId }, ctx) {
  const patient = await db.get('patients', patientId);
  ctx.setHeader('比較レポート: ' + patient.name + ' さん', true);

  const sessions = await db.listSessions(patientId);
  if (sessions.length === 0) {
    root.innerHTML = '<div class="empty">測定記録がありません。先に測定してください。</div>';
    return;
  }

  // 施術前後の組を自動で見つけ、指定が無ければ直近の組を初期表示にする
  if (!curId) {
    const byVisit = new Map();
    for (const s of sessions) {
      const k = visitKey(s);
      if (!byVisit.has(k)) byVisit.set(k, []);
      byVisit.get(k).push(s);
    }
    for (const list of byVisit.values()) {
      const pre = list.find((s) => s.phase === 'pre');
      const post = list.find((s) => s.phase === 'post');
      if (pre && post) { curId = post.id; pastId = pre.id; break; }
    }
  }
  let cur = curId ?? sessions[0].id;
  let prev = pastId ?? (sessions.find((s) => s.id !== cur)?.id ?? '');
  let showPhotos = true;

  root.innerHTML = `
    <div class="card noprint">
      <div class="row">
        <label class="field grow" style="margin:0"><span>比較の基準（前）</span>
          <select id="pastSel">
            <option value="">（比較なし・1回分のみ）</option>
            ${options(sessions, prev)}
          </select>
        </label>
        <label class="field grow" style="margin:0"><span>比較する対象（後）</span>
          <select id="curSel">${options(sessions, cur)}</select>
        </label>
      </div>
      <div class="row" style="margin-top:12px">
        <label class="row" style="gap:6px;font-size:14px">
          <input type="checkbox" id="photoChk" checked style="width:auto"> 写真を載せる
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
  async function loadSide(id) {
    if (!id) return null;
    const [session, map, photos] = await Promise.all([
      db.get('sessions', id),
      db.getMeasurementMap(id),
      db.listPhotos(id),
    ]);
    for (const p of photos) {
      p._url = URL.createObjectURL(p.blob);
      urls.push(p._url);
    }
    return { session, map, photos, label: sideLabel(session) };
  }

  async function draw() {
    const after = await loadSide(cur);
    const before = prev && prev !== cur ? await loadSide(prev) : null;
    root.querySelector('#reportArea').innerHTML = buildReportHTML({
      patient, cur: after, past: before, showPhotos,
    });
  }
  await draw();

  root.querySelector('#curSel').addEventListener('change', (e) => { cur = e.target.value; draw(); });
  root.querySelector('#pastSel').addEventListener('change', (e) => { prev = e.target.value; draw(); });
  root.querySelector('#photoChk').addEventListener('change', (e) => { showPhotos = e.target.checked; draw(); });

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
