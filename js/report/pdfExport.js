// レポートPDF書き出し: html2canvasでレポートDOMを画像化 → jsPDFでA4複数ページに分割
// ・ページの区切りは「見出し・項目ブロックの切れ目」でのみ行い、写真や表が途中で切れないようにする
// ・写真の大きさはページに収まりのよい高さへ自動調整し、余白が無駄に空かないようにする

const PAGE_W = 210, PAGE_H = 297, MARGIN = 10;

// 1項目（見出し＋写真＋表）がページにきれいに収まる写真の高さを決める
function fitPhotoHeight(reportEl) {
  const repRect = reportEl.getBoundingClientRect();
  if (!repRect.width) return;
  const mm = repRect.width / (PAGE_W - MARGIN * 2);     // 1mmあたりのCSSピクセル
  const pageH = (PAGE_H - MARGIN * 2) * mm;             // 1ページに入る高さ
  const groups = [...reportEl.querySelectorAll('.rgroup')];
  const imgs = [...reportEl.querySelectorAll('.photos img')];
  if (!groups.length || !imgs.length) return;

  // 写真以外（項目名・表・余白）に必要な高さ。
  // 表の行数は項目によって違うので、代表値として中央値を使う（極端に行数の多い項目に引きずられないため）
  const rests = [];
  for (const g of groups) {
    const im = g.querySelector('.photos img');
    if (!im) continue;
    rests.push(g.getBoundingClientRect().height - im.getBoundingClientRect().height);
  }
  if (!rests.length) return;
  rests.sort((a, b) => a - b);
  const nonPhoto = rests[Math.floor(rests.length / 2)];
  // 1ページ目の最初の項目までに入るもの（表題・部位の見出し）を実測で差し引く
  const firstTop = groups[0].getBoundingClientRect().top - repRect.top;
  const gap = groups.length > 1
    ? Math.max(0, groups[1].getBoundingClientRect().top - groups[0].getBoundingClientRect().bottom)
    : 0;
  // 末尾の発行元表記も同じページに収まるよう、その分を確保しておく
  // （最後の項目の下端からレポート下端まで＝余白を含めた実寸）
  const footH = repRect.bottom - groups[groups.length - 1].getBoundingClientRect().bottom;
  const avail = pageH - firstTop - footH - 4;           // 4px は端数の保険
  const fixed = nonPhoto + gap;

  // 元の画素数を超えて引き伸ばさない上限
  let cap = Infinity;
  for (const im of imgs) {
    const w = im.parentElement.getBoundingClientRect().width;
    if (im.naturalWidth && im.naturalHeight && w) {
      cap = Math.min(cap, (im.naturalHeight * w) / im.naturalWidth);
    }
  }

  const minPhoto = 55 * mm;                              // これ以上は小さくしない
  const n = Math.max(1, Math.floor(avail / (fixed + minPhoto)));   // 1ページに載せる項目数
  const h = Math.floor(Math.min(avail / n - fixed, cap));
  if (h > 0) reportEl.style.setProperty('--pdf-photo-h', h + 'px');
}

// ページを切ってよい位置（キャンバス上のy座標）を、レポートのDOMから求める
export function breakCandidates(reportEl, ratio) {
  const top = reportEl.getBoundingClientRect().top;
  const ys = [];
  for (const el of reportEl.querySelectorAll('h3.viewtitle, .rgroup, .rfooter')) {
    // 見出しの直後では切らない（見出しだけがページ末尾に残るのを防ぐ）
    const prev = el.previousElementSibling;
    if (prev && prev.classList.contains('viewtitle')) continue;
    ys.push((el.getBoundingClientRect().top - top) * ratio);
  }
  return ys;
}

export async function exportReportPdf(reportEl, filename) {
  reportEl.classList.add('pdfmode');
  fitPhotoHeight(reportEl);
  try {
    await renderPdf(reportEl, filename);
  } finally {
    reportEl.classList.remove('pdfmode');
    reportEl.style.removeProperty('--pdf-photo-h');
  }
}

async function renderPdf(reportEl, filename) {
  const canvas = await html2canvas(reportEl, {
    scale: 2,
    backgroundColor: '#ffffff',
    useCORS: true,
  });
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });

  const imgW = PAGE_W - MARGIN * 2;
  const pxPerMm = canvas.width / imgW;
  const pageHpx = Math.floor((PAGE_H - MARGIN * 2) * pxPerMm);
  const ratio = canvas.height / reportEl.getBoundingClientRect().height;
  const cands = breakCandidates(reportEl, ratio);

  let y = 0;
  let first = true;
  while (y < canvas.height) {
    let sliceH = Math.min(pageHpx, canvas.height - y);
    if (y + sliceH < canvas.height) {
      // このページに収まる切れ目のうち、いちばん下のものでページを区切る
      const fits = cands.filter((c) => c > y + pageHpx * 0.15 && c <= y + sliceH);
      // 切れ目が無い（1項目が1ページより大きい）場合のみ、やむを得ず途中で切る
      if (fits.length) sliceH = Math.round(Math.max(...fits)) - y;
    }
    const slice = document.createElement('canvas');
    slice.width = canvas.width;
    slice.height = sliceH;
    const sctx = slice.getContext('2d');
    sctx.fillStyle = '#ffffff';
    sctx.fillRect(0, 0, slice.width, slice.height);
    sctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
    if (!first) pdf.addPage();
    pdf.addImage(slice.toDataURL('image/jpeg', 0.92), 'JPEG', MARGIN, MARGIN, imgW, sliceH / pxPerMm);
    first = false;
    y += sliceH;
  }
  pdf.save(filename);
}
