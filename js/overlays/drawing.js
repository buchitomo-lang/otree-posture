// キャンバス描画: 骨格スケルトン / 位置合わせガイド / ドラッグハンドル
import { LM } from '../pose/calculations.js';

const BONES = [
  [LM.L_EAR, LM.L_SHOULDER], [LM.R_EAR, LM.R_SHOULDER],
  [LM.L_SHOULDER, LM.R_SHOULDER],
  [LM.L_SHOULDER, LM.L_ELBOW], [LM.L_ELBOW, LM.L_WRIST],
  [LM.R_SHOULDER, LM.R_ELBOW], [LM.R_ELBOW, LM.R_WRIST],
  [LM.L_SHOULDER, LM.L_HIP], [LM.R_SHOULDER, LM.R_HIP],
  [LM.L_HIP, LM.R_HIP],
  [LM.L_HIP, LM.L_KNEE], [LM.L_KNEE, LM.L_ANKLE],
  [LM.R_HIP, LM.R_KNEE], [LM.R_KNEE, LM.R_ANKLE],
];

// k: 線や点の太さの倍率。レポートのように写真を縮小して載せる場合に太くする
export function drawSkeleton(ctx, points, scale, color = 'rgba(0,155,148,0.85)', k = 1) {
  if (!points) return;
  ctx.lineWidth = 3 * k;
  ctx.strokeStyle = color;
  for (const [a, b] of BONES) {
    if ((points[a].visibility ?? 1) < 0.3 || (points[b].visibility ?? 1) < 0.3) continue;
    ctx.beginPath();
    ctx.moveTo(points[a].x * scale, points[a].y * scale);
    ctx.lineTo(points[b].x * scale, points[b].y * scale);
    ctx.stroke();
  }
  ctx.fillStyle = color;
  for (let i = 0; i < points.length; i++) {
    if ((points[i].visibility ?? 1) < 0.3) continue;
    ctx.beginPath();
    ctx.arc(points[i].x * scale, points[i].y * scale, 4 * k, 0, Math.PI * 2);
    ctx.fill();
  }
}

// 撮影ガイド: 中央鉛直線 + 3分割グリッド。毎回同じ立ち位置で撮るための目安
export function drawAlignmentGuide(ctx, w, h) {
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1;
  ctx.setLineDash([8, 8]);
  for (const fx of [1 / 3, 2 / 3]) {
    ctx.beginPath(); ctx.moveTo(w * fx, 0); ctx.lineTo(w * fx, h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, h * fx); ctx.lineTo(w, h * fx); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(224,178,181,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h); ctx.stroke();
  ctx.restore();
}

// ポインターが乗っている小さいマーカー（移動できない関節）を目立たせる
export function drawLandmarkHighlight(ctx, point, scale) {
  const x = point.x * scale, y = point.y * scale;
  ctx.beginPath();
  ctx.arc(x, y, 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(224,178,181,0.45)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#e0b2b5';
  ctx.stroke();
}

// 写真の外に出たマーカーを、画面内の縁に寄せた位置に置き換える。
// MediaPipeは枠外に出た関節も座標を推定して返すため、そのまま描くと見えず掴めない。
export function handleDrawPos(x, y, w, h, k = 1) {
  const m = 16 * k;
  const cx = Math.min(Math.max(x, m), Math.max(m, w - m));
  const cy = Math.min(Math.max(y, m), Math.max(m, h - m));
  return { x: cx, y: cy, off: cx !== x || cy !== y };
}

// 測定画面のドラッグハンドル（補正対象ランドマークを大きめの円で表示）
// 写真の外に出たハンドルは端に寄せ、破線で「枠外」であることを示す。
// skipOff=true のとき（レポート写真）は枠外のハンドルを描かない。
export function drawHandles(ctx, points, handleIdxs, scale, activeIdx = -1, k = 1, skipOff = false) {
  const W = ctx.canvas ? ctx.canvas.width : 0;
  const H = ctx.canvas ? ctx.canvas.height : 0;
  for (const i of handleIdxs) {
    if (!points[i]) continue;
    const pos = handleDrawPos(points[i].x * scale, points[i].y * scale, W, H, k);
    if (pos.off && skipOff) continue;
    const { x, y } = pos;
    const active = i === activeIdx;
    ctx.beginPath();
    ctx.arc(x, y, (active ? 18 : 13) * k, 0, Math.PI * 2);
    ctx.fillStyle = active ? 'rgba(224,178,181,0.6)' : 'rgba(0,155,148,0.35)';
    ctx.fill();
    ctx.lineWidth = 2.5 * k;
    ctx.strokeStyle = active ? '#e0b2b5' : pos.off ? '#e0b2b5' : '#009b94';
    ctx.setLineDash(pos.off && !active ? [5 * k, 4 * k] : []);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x, y, 3 * k, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
  }
}
