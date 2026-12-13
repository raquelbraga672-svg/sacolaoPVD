import * as tf from '@tensorflow/tfjs';
import * as tmImage from '@teachablemachine/image';
import { Product } from '../types';

export const DEFAULT_TM_MODEL_URL = 'https://teachablemachine.withgoogle.com/models/iTiG6UhJR/';
export const STORAGE_TM_MODEL_URL_KEY = 'sacolao_pimp_tm_model_url';
export const STORAGE_TM_MIN_CONFIDENCE_KEY = 'sacolao_pimp_tm_min_confidence_v3';
export const STORAGE_TM_CONFIRM_SECONDS_KEY = 'sacolao_pimp_tm_confirm_seconds_v3';
export const STORAGE_TM_MIN_LEAD_MARGIN_KEY = 'sacolao_pimp_tm_min_lead_margin_v2';

export const DEFAULT_TM_MIN_CONFIDENCE = 100; // 100% (99.5%+)
export const DEFAULT_TM_CONFIRM_SECONDS = 0.5; // 0.5s
export const DEFAULT_TM_MIN_LEAD_MARGIN = 15; // 15 percentage points lead over 2nd class
export const TM_REARM_EMPTY_MS = 1000; // 1s of empty scale to rearm after modal close

export type TeachableModel = tmImage.CustomMobileNet;

export interface ModelPrediction {
  className: string;
  probability: number;
}

// Keep loaded models cached in memory so recognition keeps working offline or across tab switches
const loadedModelCache = new Map<string, TeachableModel>();

export function normalizeModelBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return DEFAULT_TM_MODEL_URL;

  const withoutFiles = trimmed
    .replace(/\/model\.json(\?.*)?$/i, '/')
    .replace(/\/metadata\.json(\?.*)?$/i, '/');

  return withoutFiles.endsWith('/') ? withoutFiles : `${withoutFiles}/`;
}

export async function loadTeachableMachineModel(rawUrl: string): Promise<TeachableModel> {
  const baseUrl = normalizeModelBaseUrl(rawUrl);
  const cached = loadedModelCache.get(baseUrl);
  if (cached) {
    return cached;
  }

  await tf.ready();
  const modelURL = `${baseUrl}model.json`;
  const metadataURL = `${baseUrl}metadata.json`;
  const model = await tmImage.load(modelURL, metadataURL);
  loadedModelCache.set(baseUrl, model);
  return model;
}

export function clearCachedModel(rawUrl: string): void {
  const baseUrl = normalizeModelBaseUrl(rawUrl);
  loadedModelCache.delete(baseUrl);
}

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function isEmptyScaleClass(className: string): boolean {
  const norm = normalizeText(className);
  return (
    norm === 'balanca vazia' ||
    norm.includes('balanca vazia') ||
    norm === 'vazia' ||
    norm === 'vazio' ||
    norm === 'sem produto' ||
    norm === 'nada' ||
    norm === 'fundo' ||
    norm === 'empty'
  );
}

function getDiceCoefficient(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;

  const bigramsA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const gram = a.slice(i, i + 2);
    bigramsA.set(gram, (bigramsA.get(gram) || 0) + 1);
  }

  let intersection = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const gram = b.slice(i, i + 2);
    const count = bigramsA.get(gram) || 0;
    if (count > 0) {
      bigramsA.set(gram, count - 1);
      intersection++;
    }
  }

  return (2 * intersection) / (a.length - 1 + (b.length - 1));
}

function computeNameSimilarity(classNorm: string, productNorm: string): number {
  if (!classNorm || !productNorm) return 0;
  if (classNorm === productNorm) return 1;

  if (productNorm.includes(classNorm) || classNorm.includes(productNorm)) {
    const shorter = Math.min(classNorm.length, productNorm.length);
    const longer = Math.max(classNorm.length, productNorm.length);
    return 0.8 + 0.19 * (shorter / longer);
  }

  const classWords = classNorm.split(' ').filter(Boolean);
  const productWords = productNorm.split(' ').filter(Boolean);
  const sharedWords = classWords.filter((w) => productWords.includes(w));
  const wordScore =
    sharedWords.length > 0
      ? (2 * sharedWords.length) / (classWords.length + productWords.length)
      : 0;

  const diceScore = getDiceCoefficient(classNorm, productNorm);
  return Math.max(wordScore, diceScore);
}

export function matchClassToProduct(
  className: string,
  activeProducts: Product[]
): Product | null {
  if (!className.trim() || activeProducts.length === 0) return null;

  const trimmed = className.trim();
  const normClass = normalizeText(trimmed);

  // 0. Exact match on configured AI class name ("nome da classe da IA")
  const explicitAiMatch = activeProducts.find(
    (p) => p.aiClassName && normalizeText(p.aiClassName) === normClass
  );
  if (explicitAiMatch) return explicitAiMatch;

  const leadingNumberMatch = trimmed.match(/^(\d+)(?:\s*[-–.:]?\s*(.*))?$/);

  // 1. If the class name starts with a number, match strictly by product code
  if (leadingNumberMatch) {
    const rawCode = leadingNumberMatch[1];
    const exactMatch = activeProducts.find(
      (p) => p.code?.trim().toLowerCase() === rawCode.toLowerCase()
    );
    if (exactMatch) return exactMatch;

    const targetNum = parseInt(rawCode, 10);
    if (!isNaN(targetNum)) {
      const numericMatch = activeProducts.find((p) => {
        const pCode = p.code?.trim() || '';
        return /^\d+$/.test(pCode) && parseInt(pCode, 10) === targetNum;
      });
      if (numericMatch) return numericMatch;
    }

    return null;
  }

  // 2. Otherwise search by most similar product name (case & accent insensitive)
  let bestProduct: Product | null = null;
  let bestScore = 0;

  for (const product of activeProducts) {
    const normName = normalizeText(product.name);
    const score = computeNameSimilarity(normClass, normName);
    if (score > bestScore) {
      bestScore = score;
      bestProduct = product;
    }
  }

  return bestScore >= 0.55 ? bestProduct : null;
}
