/**
 * poster.js — Экспорт музейного постера 1600×2000 (4:5) для «Свободного хода»
 * Нативный ES2022, без зависимостей.
 */

const POSTER_W = 1600;
const POSTER_H = 2000;

const SERIF_FONT = "'Cormorant Garamond', Georgia, 'Times New Roman', serif";
const MONO_FONT = "'IBM Plex Mono', 'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";

function createPaperGrainTile(isDark) {
  const size = 256;
  const tile = document.createElement('canvas');
  tile.width = size;
  tile.height = size;
  const tctx = tile.getContext('2d');
  const img = tctx.createImageData(size, size);
  const data = img.data;

  // Деликатная архивная фактура 2–3% непрозрачности
  for (let i = 0; i < data.length; i += 4) {
    const grain = Math.random() > 0.5 ? (isDark ? 255 : 24) : isDark ? 0 : 210;
    data[i] = grain;
    data[i + 1] = grain;
    data[i + 2] = grain;
    data[i + 3] = Math.floor(4 + Math.random() * 5); // ~1.6%..3.5%
  }
  tctx.putImageData(img, 0, 0);
  return tile;
}

/**
 * Создаёт музейный постер 1600×2000 с паспарту и швейцарской типографикой,
 * запускает скачивание PNG и возвращает dataUrl.
 */
export function exportMuseumPoster(sourceCanvas, metadata = {}) {
  const {
    title = 'Свободный ход',
    presetName = 'Сад струн',
    scaleName = 'Пентатоника',
    voiceName = 'Арфа',
    seed = '0000',
    stringCount = 0,
    theme = 'paper',
  } = metadata;

  const isGraphite = theme === 'graphite';
  const bgColor = isGraphite ? '#141513' : '#F2EFE9';
  const matColor = isGraphite ? '#191B18' : '#F8F6F1';
  const inkColor = isGraphite ? '#ECE8DF' : '#181715';
  const mutedInk = isGraphite ? 'rgba(236, 232, 223, 0.58)' : 'rgba(24, 23, 21, 0.56)';
  const frameBorder = isGraphite ? 'rgba(236, 232, 223, 0.20)' : 'rgba(24, 23, 21, 0.22)';
  const ruleColor = isGraphite ? 'rgba(236, 232, 223, 0.16)' : 'rgba(24, 23, 21, 0.16)';
  const vermilion = isGraphite ? '#E8502C' : '#D93D1A';

  const poster = document.createElement('canvas');
  poster.width = POSTER_W;
  poster.height = POSTER_H;
  const ctx = poster.getContext('2d');

  // 1. Архивный фон
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, POSTER_W, POSTER_H);

  // 2. Бумажная фактура (процедурный шум 2–3%)
  const grainTile = createPaperGrainTile(isGraphite);
  const pattern = ctx.createPattern(grainTile, 'repeat');
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, POSTER_W, POSTER_H);
  }

  // 3. Паспарту и центральный кадр
  const marginX = 112;
  const frameX = marginX;
  const frameY = 112;
  const frameW = POSTER_W - marginX * 2; // 1376
  const frameH = 1416;

  // Заливка окна паспарту цветом холста
  ctx.fillStyle = matColor;
  ctx.fillRect(frameX, frameY, frameW, frameH);

  // Деликатная непрерывная сетка крестиков + по всему окну паспарту
  const gridColor = isGraphite ? 'rgba(236, 232, 223, 0.08)' : 'rgba(24, 23, 21, 0.08)';
  const gridStep = 56;
  const gridArm = 3.5;
  ctx.save();
  ctx.beginPath();
  ctx.rect(frameX, frameY, frameW, frameH);
  ctx.clip();
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = frameX + gridStep; gx < frameX + frameW; gx += gridStep) {
    for (let gy = frameY + gridStep; gy < frameY + frameH; gy += gridStep) {
      ctx.moveTo(gx - gridArm, gy + 0.5);
      ctx.lineTo(gx + gridArm + 1, gy + 0.5);
      ctx.moveTo(gx + 0.5, gy - gridArm);
      ctx.lineTo(gx + 0.5, gy + gridArm + 1);
    }
  }
  ctx.stroke();

  // Отрисовка sourceCanvas с обрезкой 26 CSS-px сверху и слева (убираем линейки)
  if (sourceCanvas && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
    const dpr = sourceCanvas.clientWidth > 0 ? sourceCanvas.width / sourceCanvas.clientWidth : 1;
    const cropPx = Math.round(26 * dpr);
    const sx = Math.min(cropPx, Math.floor(sourceCanvas.width * 0.1));
    const sy = Math.min(cropPx, Math.floor(sourceCanvas.height * 0.1));
    const sw = Math.max(1, sourceCanvas.width - sx);
    const sh = Math.max(1, sourceCanvas.height - sy);

    const srcRatio = sw / sh;
    const dstRatio = frameW / frameH;
    let drawW = frameW;
    let drawH = frameH;
    let drawX = frameX;
    let drawY = frameY;

    if (srcRatio > dstRatio) {
      drawW = frameW;
      drawH = frameW / srcRatio;
      drawY = frameY + (frameH - drawH) * 0.5;
    } else {
      drawH = frameH;
      drawW = frameH * srcRatio;
      drawX = frameX + (frameW - drawW) * 0.5;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, drawX, drawY, drawW, drawH);
  }
  ctx.restore();

  // Тонкая 1px рамка-паспарту и деликатный внешний срез
  ctx.strokeStyle = frameBorder;
  ctx.lineWidth = 1;
  ctx.strokeRect(frameX + 0.5, frameY + 0.5, frameW - 1, frameH - 1);

  ctx.strokeStyle = isGraphite ? 'rgba(236, 232, 223, 0.08)' : 'rgba(24, 23, 21, 0.09)';
  ctx.lineWidth = 1;
  ctx.strokeRect(frameX - 5.5, frameY - 5.5, frameW + 11, frameH + 11);

  // Деликатные угловые типографские метки (crop marks)
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;
  const cm = 14;
  const gap = 10;
  const corners = [
    [frameX, frameY, -1, -1],
    [frameX + frameW, frameY, 1, -1],
    [frameX, frameY + frameH, -1, 1],
    [frameX + frameW, frameY + frameH, 1, 1],
  ];
  ctx.beginPath();
  for (const [cx, cy, dx, dy] of corners) {
    ctx.moveTo(cx + dx * gap, cy + 0.5);
    ctx.lineTo(cx + dx * (gap + cm), cy + 0.5);
    ctx.moveTo(cx + 0.5, cy + dy * gap);
    ctx.lineTo(cx + 0.5, cy + dy * (gap + cm));
  }
  ctx.stroke();

  // 4. Швейцарская музейная подпись внизу
  const captionTop = frameY + frameH + 64;

  // Верхняя тонкая разделительная линия
  ctx.beginPath();
  ctx.moveTo(frameX, captionTop);
  ctx.lineTo(frameX + frameW, captionTop);
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Заголовок крупной антиквой
  const titleY = captionTop + 114;
  ctx.fillStyle = inkColor;
  ctx.font = `400 88px ${SERIF_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, frameX, titleY);

  // Вермильоновая точка-метка справа от заголовка
  const dotX = frameX + frameW - 9;
  const dotY = titleY - 26;
  ctx.beginPath();
  ctx.arc(dotX, dotY, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = vermilion;
  ctx.fill();

  // Подзаголовок-индекс справа над точкой (моноширинный)
  ctx.font = `400 18px ${MONO_FONT}`;
  ctx.fillStyle = mutedInk;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(`ЭКЗ. № ${String(seed).toUpperCase()}`, dotX - 24, dotY + 1);

  // Нижняя разделительная линия перед метаданными
  const metaRuleY = titleY + 58;
  ctx.beginPath();
  ctx.moveTo(frameX, metaRuleY);
  ctx.lineTo(frameX + frameW, metaRuleY);
  ctx.strokeStyle = ruleColor;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Моноширинный блок метаданных
  const metaY = metaRuleY + 46;
  const metaLeft = [
    `ЭТЮД: ${String(presetName).toUpperCase()}`,
    `ЛАД: ${String(scaleName).toUpperCase()}`,
    `ТЕМБР: ${String(voiceName).toUpperCase()}`,
    `СТРУН: ${Number(stringCount) || 0}`,
  ].join('   ·   ');

  const metaRight = `SEED ${String(seed).toUpperCase()}   ·   2026`;

  ctx.font = `400 19px ${MONO_FONT}`;
  ctx.fillStyle = mutedInk;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(metaLeft, frameX, metaY);

  ctx.textAlign = 'right';
  ctx.fillText(metaRight, frameX + frameW, metaY);

  // Финальный лёгкий слой фактуры поверх рамки и текста (1% объединяет печать)
  if (pattern) {
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, POSTER_W, POSTER_H);
    ctx.restore();
  }

  // 5. Экспорт PNG: Share Sheet на touch-устройствах, на desktop — сразу <a download>
  const safeSeed = String(seed || 'sketch')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'sketch';
  const filename = `svobodny-hod-${safeSeed}.png`;

  const triggerDownload = (href) => {
    if (typeof document !== 'undefined' && document.body) {
      const link = document.createElement('a');
      link.href = href;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const canTryShare =
    typeof navigator !== 'undefined' &&
    (navigator.maxTouchPoints || 0) > 0 &&
    typeof navigator.canShare === 'function' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined' &&
    typeof poster.toBlob === 'function';

  if (canTryShare) {
    return new Promise((resolve) => {
      poster.toBlob(async (blob) => {
        if (blob) {
          try {
            const file = new File([blob], filename, { type: 'image/png' });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({
                files: [file],
                title: 'Свободный ход',
              });
              resolve({ method: 'share', filename });
              return;
            }
          } catch (err) {
            if (err && err.name === 'AbortError') {
              resolve({ method: 'cancelled', filename });
              return;
            }
          }
          const blobUrl = URL.createObjectURL(blob);
          triggerDownload(blobUrl);
          window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
          resolve({ method: 'download', filename });
          return;
        }
        const dataUrl = poster.toDataURL('image/png');
        triggerDownload(dataUrl);
        resolve({ method: 'download', filename, dataUrl });
      }, 'image/png');
    });
  }

  const dataUrl = poster.toDataURL('image/png');
  triggerDownload(dataUrl);
  return dataUrl;
}
