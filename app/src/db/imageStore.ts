import type { ProofImageRecord } from '../types/models';
import { deleteOne, getAll, getByKey, putOne, STORES } from './database';

const MAX_EDGE = 1080;
const SOFT_LIMIT_BYTES = 220 * 1024;

function loadImageWithElement(file: File): Promise<{
  drawSource: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        drawSource: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('无法读取图片文件'));
    };
    img.src = url;
  });
}

function loadImageDimensions(file: File): Promise<{
  drawSource: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file)
      .then((bitmap) => ({
        drawSource: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      }))
      .catch(() => loadImageWithElement(file));
  }
  return loadImageWithElement(file);
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('图片压缩失败'));
      },
      'image/jpeg',
      quality,
    );
  });
}

/** 前端 Canvas 等比压缩图片至最大边 <= 1080px、目标 <= 220KB */
export async function compressImageFile(file: File): Promise<{
  blob: Blob;
  width: number;
  height: number;
}> {
  const { drawSource, width: srcW, height: srcH, cleanup } = await loadImageDimensions(file);
  try {
    let targetW = srcW;
    let targetH = srcH;
    const maxDim = Math.max(srcW, srcH);
    if (maxDim > MAX_EDGE) {
      const ratio = MAX_EDGE / maxDim;
      targetW = Math.max(1, Math.round(srcW * ratio));
      targetH = Math.max(1, Math.round(srcH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持 Canvas 绘图');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    let blob = await canvasToJpegBlob(canvas, 0.75);
    if (blob.size > SOFT_LIMIT_BYTES) {
      blob = await canvasToJpegBlob(canvas, 0.58);
    }

    canvas.width = 0;
    canvas.height = 0;

    return { blob, width: targetW, height: targetH };
  } finally {
    cleanup();
  }
}

export function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function saveProofImage(file: File): Promise<ProofImageRecord> {
  const { blob, width, height } = await compressImageFile(file);
  const record: ProofImageRecord = {
    id: generateId('img'),
    blob,
    mimeType: blob.type || 'image/jpeg',
    sizeBytes: blob.size,
    width,
    height,
    createdAt: Date.now(),
  };
  await putOne(STORES.proofImages, record);
  return record;
}

export async function getProofImage(id: string): Promise<ProofImageRecord | undefined> {
  return getByKey<ProofImageRecord>(STORES.proofImages, id);
}

export async function getAllProofImages(): Promise<ProofImageRecord[]> {
  return getAll<ProofImageRecord>(STORES.proofImages);
}

export async function deleteProofImage(id: string): Promise<void> {
  await deleteOne(STORES.proofImages, id);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}
