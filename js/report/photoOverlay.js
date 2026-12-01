// レポート用に、保存済みの写真へ測定時の関節マーカーを重ねた画像を作る
// 元の写真は変更せず、表示用の画像をその場で合成する
import { itemsOfGroup } from '../models.js';
import { drawSkeleton, drawHandles } from '../overlays/drawing.js';

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { resolve({ img, url }); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('写真を読み込めませんでした')); };
    img.src = url;
  });
}

// 撮影グループの測定から、保存されている関節座標を取り出す
// （同じグループの項目は同じ写真・同じ座標を共有している）
export function snapshotOfGroup(measurements, groupKey) {
  const m = measurements.find(
    (x) => x.groupKey === groupKey && Array.isArray(x.landmarksSnapshot) && x.landmarksSnapshot.length);
  return m ? m.landmarksSnapshot : null;
}

// そのグループで計算に使っている関節（大きい丸で強調する）
export function handlesOfGroup(groupKey) {
  return [...new Set(itemsOfGroup(groupKey).flatMap((it) => it.handles))];
}

// 写真 + マーカーを合成し、表示用のblob URLを返す
export async function composePhotoWithMarkers(photo, points, handleIdxs) {
  const { img, url } = await loadImage(photo.blob);
  const W = photo.width || img.naturalWidth;
  const H = photo.height || img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, W, H);
  URL.revokeObjectURL(url);

  // レポートでは写真を小さく載せるため、画像サイズに応じて線を太くする
  const k = Math.max(1, Math.min(3, W / 700));
  drawSkeleton(ctx, points, 1, 'rgba(0,155,148,0.55)', k);
  drawHandles(ctx, points, handleIdxs, 1, -1, k, true);   // 枠外のマーカーはレポートには出さない

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
  return URL.createObjectURL(blob);
}
