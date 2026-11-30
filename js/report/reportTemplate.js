// 患者さん向け比較レポートのHTML生成（O'Treeブランドスタイル）
// 撮影グループごとに「写真の並び」＋「数値の表」を出し、変化が目で見て分かるようにする
import { GROUPS, VIEWS, itemsOfGroup, unitLabel, elapsedLabel } from '../models.js';
import { esc } from '../screens/patientList.js';

// 変化の評価: 可動域は増加=改善、姿勢はゼロ（正中・鉛直）に近づく=改善
function judge(item, before, after) {
  if (before == null || after == null) return null;
  if (item.unit === 'ratio') return null;
  const d = after - before;
  if (Math.abs(d) < 0.05) return null;
  if (item.category === 'rom') return d > 0 ? 'better' : 'worse';
  return Math.abs(after) < Math.abs(before) ? 'better' : 'worse';
}

const fmt = (v) => (v == null ? '—' : String(v));

function photoOf(side, groupKey) {
  return side ? side.photos.find((p) => p.groupKey === groupKey) : null;
}

export function buildReportHTML({ patient, cur, past, showPhotos = true }) {
  const hasPast = !!past;
  const curLabel = cur.label;
  const pastLabel = hasPast ? past.label : '';
  // 日をあけた比較では「約3か月後」のように経過も示す
  const span = hasPast ? elapsedLabel(past.session.date, cur.session.date) : '';

  let html = `
    <div class="rheader">
      <h2>姿勢・可動域測定レポート</h2>
      <div class="meta">
        <b>${esc(patient.name)} 様</b>
        ${hasPast
          ? `${esc(pastLabel)} → ${esc(curLabel)}${span ? `（${esc(span)}）` : ''} の比較`
          : `測定日: ${cur.session.date}`}
      </div>
    </div>`;

  const hasData = (side, g) =>
    side && itemsOfGroup(g.key).some((it) => side.map[it.key]);

  for (const viewKey of Object.keys(VIEWS)) {
    const groups = GROUPS.filter((g) => g.view === viewKey && (hasData(cur, g) || hasData(past, g)));
    if (groups.length === 0) continue;
    html += `<h3 class="viewtitle">${VIEWS[viewKey]}</h3>`;

    for (const g of groups) {
      const items = itemsOfGroup(g.key).filter(
        (it) => cur.map[it.key] || (hasPast && past.map[it.key]));
      if (items.length === 0) continue;

      html += `<div class="rgroup"><h4 class="grouptitle">${esc(g.label)}</h4>`;

      if (showPhotos) {
        const pastPh = photoOf(past, g.key);
        const curPh = photoOf(cur, g.key);
        if (pastPh || curPh) {
          html += '<div class="photos">';
          if (pastPh) html += `<figure><img src="${pastPh._url}"><figcaption>${esc(pastLabel || '前回')}</figcaption></figure>`;
          if (curPh) html += `<figure><img src="${curPh._url}"><figcaption>${esc(curLabel)}</figcaption></figure>`;
          html += '</div>';
        }
      }

      html += `<table class="rvals"><thead><tr>
        <th style="width:38%">測定項目</th>
        ${hasPast ? `<th style="text-align:right">${esc(pastLabel)}</th>` : ''}
        <th style="text-align:right">${esc(curLabel)}</th>
        <th>単位</th>
        ${hasPast ? '<th>変化</th>' : ''}
      </tr></thead><tbody>`;

      for (const it of items) {
        const after = cur.map[it.key]?.finalValue ?? null;
        const before = hasPast ? (past.map[it.key]?.finalValue ?? null) : null;
        const j = hasPast ? judge(it, before, after) : null;
        const delta = (before != null && after != null) ? Math.round((after - before) * 10) / 10 : null;
        html += `<tr>
          <td>${esc(it.label)}</td>
          ${hasPast ? `<td class="num">${fmt(before)}</td>` : ''}
          <td class="num"><b>${fmt(after)}</b></td>
          <td>${unitLabel(it.unit)}</td>
          ${hasPast ? `<td>${delta == null ? '—'
            : j === null ? '<span class="delta-same">変化なし</span>'
            : `<span class="${j === 'better' ? 'delta-better' : 'delta-worse'}">${delta > 0 ? '+' : ''}${delta}${j === 'better' ? ' ↗改善' : ' ↘'}</span>`}</td>` : ''}
        </tr>`;
      }
      html += '</tbody></table></div>';
    }
  }

  html += `
    <div class="rfooter">
      <span>O'Tree Chiropractic</span>
      <span>発行日: ${new Date().toISOString().slice(0, 10)}</span>
    </div>`;
  return html;
}
