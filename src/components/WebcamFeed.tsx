import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Product } from '../types';
import {
  DEFAULT_TM_CONFIRM_SECONDS,
  DEFAULT_TM_MIN_CONFIDENCE,
  DEFAULT_TM_MIN_LEAD_MARGIN,
  DEFAULT_TM_MODEL_URL,
  ModelPrediction,
  TM_REARM_EMPTY_MS,
  TeachableModel,
  clearCachedModel,
  isEmptyScaleClass,
  loadTeachableMachineModel,
  matchClassToProduct
} from '../utils/teachableMachine';

type CameraStatus = 'connecting' | 'active' | 'off' | 'denied' | 'not_found' | 'in_use' | 'error';
type ModelStatus = 'loading' | 'ready' | 'error';

export interface WebcamFeedHandle {
  triggerEnterQuickOpen: () => void;
  resetRecognition: () => void;
}

interface WebcamFeedProps {
  activeProducts: Product[];
  modelUrl?: string;
  minConfidencePercent?: number;
  confirmationSeconds?: number;
  minLeadMarginPoints?: number;
  rearmToken?: number;
  lastAddedProductId?: string | null;
  lastAddedCartItemKey?: string | null;
  isRecognitionPaused?: boolean;
  recognizedProductName?: string | null;
  recognizedConfidence?: number | null;
  onProductRecognized?: (product: Product, confidencePercent: number) => void;
  onEnterFallbackOpenSearch?: () => void;
  onSimulateRecognition?: () => void;
}

const STORAGE_CAMERA_KEY = 'sacolao_pimp_selected_camera_id';
const PREDICT_INTERVAL_MS = 200; // ~5 inferences/second
const RECENT_WINDOW_MS = 500; // 0.5s rolling window for Enter quick-open shortcut
const DIFF_PRODUCT_UNLOCK_MS = 450; // ~0.5s on a different product unlocks previous-item lock
const WATCHDOG_IDENTICAL_MS = 3000; // Restart inference cycle if predictions stay bitwise-identical > 3s
const SAMPLE_WIDTH = 48;
const SAMPLE_HEIGHT = 36;
const GRID_COLS = 8;
const GRID_ROWS = 6;
const MIN_FRAME_BRIGHTNESS = 10; // Reject virtually black / covered camera frames
const MIN_FRAME_STDDEV = 4; // Reject flat / uniform dummy frames
const UNLOCK_LUMA_DELTA = 14; // Significant overall brightness shift
const UNLOCK_GRID_DELTA = 16; // Significant per-cell visual content change

interface LiveFrameSample {
  valid: boolean;
  meanLuma: number;
  grid: number[];
}

const WebcamFeed = forwardRef<WebcamFeedHandle, WebcamFeedProps>(function WebcamFeed(
  {
    activeProducts,
    modelUrl = DEFAULT_TM_MODEL_URL,
    minConfidencePercent = DEFAULT_TM_MIN_CONFIDENCE,
    confirmationSeconds = DEFAULT_TM_CONFIRM_SECONDS,
    minLeadMarginPoints = DEFAULT_TM_MIN_LEAD_MARGIN,
    rearmToken = 0,
    lastAddedProductId = null,
    lastAddedCartItemKey = null,
    isRecognitionPaused = false,
    recognizedProductName = null,
    recognizedConfidence = null,
    onProductRecognized,
    onEnterFallbackOpenSearch,
    onSimulateRecognition
  },
  ref
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const inferenceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isMountedRef = useRef<boolean>(true);
  const isCameraManuallyOffRef = useRef<boolean>(false);
  const requestIdRef = useRef<number>(0);
  const statusRef = useRef<CameraStatus>('connecting');

  // Epoch & timer refs to prevent dead or duplicate inference cycles
  const inferenceEpochRef = useRef<number>(0);
  const inferenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Teachable Machine refs to keep inference loop free of stale closures
  const modelRef = useRef<TeachableModel | null>(null);
  const modelStatusRef = useRef<ModelStatus>('loading');
  const activeProductsRef = useRef<Product[]>(activeProducts);
  const isPausedRef = useRef<boolean>(isRecognitionPaused);
  const minConfidenceRef = useRef<number>(minConfidencePercent);
  const confirmDurationMsRef = useRef<number>(Math.max(200, Math.round(confirmationSeconds * 1000)));
  const minLeadMarginRef = useRef<number>(minLeadMarginPoints);
  const onProductRecognizedRef = useRef(onProductRecognized);
  const onEnterFallbackOpenSearchRef = useRef(onEnterFallbackOpenSearch);

  const stabilityRef = useRef<{
    className: string;
    startedAt: number;
    triggered: boolean;
  } | null>(null);

  // Lock state: released on empty scale (~1s), different product (~0.5s), visual content shift, or manual/camera reset
  const needsEmptyRearmRef = useRef<boolean>(false);
  const emptyRearmStartedAtRef = useRef<number | null>(null);
  const blockedRepeatProductIdRef = useRef<string | null>(lastAddedProductId);
  const lastLockedProductIdRef = useRef<string | null>(lastAddedProductId);
  const lastTriggeredProductIdRef = useRef<string | null>(null);
  const prevCartItemKeyRef = useRef<string | null>(lastAddedCartItemKey);
  const prevRearmTokenRef = useRef<number>(rearmToken);
  const diffProductStreakRef = useRef<{ className: string; startedAt: number } | null>(null);
  const lockImageStatsRef = useRef<{ meanLuma: number; grid: number[]; capturedAt: number } | null>(null);

  // Watchdog for identical predictions > 3s while video is actively running
  const identicalSignatureRef = useRef<{ sig: string; since: number } | null>(null);

  // Rolling 0.5s top-1 history & latest predictions for instant Enter shortcut
  const recentTop1HistoryRef = useRef<
    Array<{ timestamp: number; className: string; probability: number }>
  >([]);
  const topPredictionsRef = useRef<ModelPrediction[]>([]);
  const shortcutFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [status, setStatus] = useState<CameraStatus>('connecting');
  const [cameraErrorDetail, setCameraErrorDetail] = useState<string | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_CAMERA_KEY) || '';
    } catch {
      return '';
    }
  });

  // Model & prediction UI state
  const [modelStatus, setModelStatus] = useState<ModelStatus>('loading');
  const [modelErrorMsg, setModelErrorMsg] = useState<string | null>(null);
  const [modelReloadTick, setModelReloadTick] = useState<number>(0);
  const [topPredictions, setTopPredictions] = useState<ModelPrediction[]>([]);
  const [unregisteredClass, setUnregisteredClass] = useState<string | null>(null);
  const [isRepeatBlockedHint, setIsRepeatBlockedHint] = useState<boolean>(false);
  const [shortcutFeedback, setShortcutFeedback] = useState<string | null>(null);
  const [analysisPulse, setAnalysisPulse] = useState<boolean>(false);

  useEffect(() => {
    activeProductsRef.current = activeProducts;
    stabilityRef.current = null;
  }, [activeProducts]);

  useEffect(() => {
    minConfidenceRef.current = minConfidencePercent;
    stabilityRef.current = null;
  }, [minConfidencePercent]);

  useEffect(() => {
    confirmDurationMsRef.current = Math.max(200, Math.round(confirmationSeconds * 1000));
    stabilityRef.current = null;
  }, [confirmationSeconds]);

  useEffect(() => {
    minLeadMarginRef.current = minLeadMarginPoints;
    stabilityRef.current = null;
  }, [minLeadMarginPoints]);

  useEffect(() => {
    if (lastAddedCartItemKey !== prevCartItemKeyRef.current) {
      prevCartItemKeyRef.current = lastAddedCartItemKey;
      blockedRepeatProductIdRef.current = lastAddedProductId;
      if (lastAddedProductId) {
        lastLockedProductIdRef.current = lastAddedProductId;
      }
      lockImageStatsRef.current = null;
      diffProductStreakRef.current = null;
      stabilityRef.current = null;
    } else if (!lastAddedProductId) {
      blockedRepeatProductIdRef.current = null;
    }
  }, [lastAddedCartItemKey, lastAddedProductId]);

  useEffect(() => {
    onProductRecognizedRef.current = onProductRecognized;
  }, [onProductRecognized]);

  useEffect(() => {
    onEnterFallbackOpenSearchRef.current = onEnterFallbackOpenSearch;
  }, [onEnterFallbackOpenSearch]);

  useEffect(() => {
    isPausedRef.current = isRecognitionPaused;
    if (isRecognitionPaused) {
      stabilityRef.current = null;
      identicalSignatureRef.current = null;
    }
  }, [isRecognitionPaused]);

  useEffect(() => {
    if (rearmToken !== prevRearmTokenRef.current) {
      prevRearmTokenRef.current = rearmToken;
      needsEmptyRearmRef.current = true;
      emptyRearmStartedAtRef.current = null;
      diffProductStreakRef.current = null;
      lockImageStatsRef.current = null;
      if (lastTriggeredProductIdRef.current) {
        lastLockedProductIdRef.current = lastTriggeredProductIdRef.current;
      }
      stabilityRef.current = null;
      setUnregisteredClass(null);
    }
  }, [rearmToken]);

  const updateStatus = useCallback((next: CameraStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  const updateModelStatus = useCallback((next: ModelStatus) => {
    modelStatusRef.current = next;
    setModelStatus(next);
  }, []);

  const showShortcutFeedback = useCallback((msg: string) => {
    setShortcutFeedback(msg);
    if (shortcutFeedbackTimerRef.current) {
      clearTimeout(shortcutFeedbackTimerRef.current);
    }
    shortcutFeedbackTimerRef.current = setTimeout(() => {
      if (isMountedRef.current) {
        setShortcutFeedback(null);
      }
      shortcutFeedbackTimerRef.current = null;
    }, 2500);
  }, []);

  useEffect(() => {
    return () => {
      if (shortcutFeedbackTimerRef.current) {
        clearTimeout(shortcutFeedbackTimerRef.current);
      }
    };
  }, []);

  const stopInferenceLoop = useCallback(() => {
    inferenceEpochRef.current += 1;
    if (inferenceTimerRef.current) {
      clearTimeout(inferenceTimerRef.current);
      inferenceTimerRef.current = null;
    }
    identicalSignatureRef.current = null;
  }, []);

  const clearRecognitionState = useCallback((resetLocks = false) => {
    stabilityRef.current = null;
    recentTop1HistoryRef.current = [];
    topPredictionsRef.current = [];
    identicalSignatureRef.current = null;
    setTopPredictions([]);
    setUnregisteredClass(null);
    setIsRepeatBlockedHint(false);

    if (resetLocks) {
      needsEmptyRearmRef.current = false;
      emptyRearmStartedAtRef.current = null;
      blockedRepeatProductIdRef.current = null;
      lastLockedProductIdRef.current = null;
      lastTriggeredProductIdRef.current = null;
      diffProductStreakRef.current = null;
      lockImageStatsRef.current = null;
    }
  }, []);

  // Verify video stream has live tracks and real pixel content, and capture an 8x6 luma grid for change detection
  const captureLiveVideoFrame = useCallback((videoEl: HTMLVideoElement): LiveFrameSample => {
    const invalid: LiveFrameSample = { valid: false, meanLuma: 0, grid: [] };
    if (isCameraManuallyOffRef.current || statusRef.current !== 'active') return invalid;

    const stream = streamRef.current;
    if (!stream) return invalid;

    const videoTracks = stream.getVideoTracks();
    const hasLiveTrack = videoTracks.some((track) => track.readyState === 'live' && track.enabled);
    if (!hasLiveTrack) return invalid;

    if (
      videoEl.paused ||
      videoEl.ended ||
      videoEl.readyState < 2 ||
      videoEl.videoWidth <= 0 ||
      videoEl.videoHeight <= 0
    ) {
      return invalid;
    }

    try {
      if (!sampleCanvasRef.current) {
        const canvas = document.createElement('canvas');
        canvas.width = SAMPLE_WIDTH;
        canvas.height = SAMPLE_HEIGHT;
        sampleCanvasRef.current = canvas;
      }

      const canvas = sampleCanvasRef.current;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return invalid;

      ctx.drawImage(videoEl, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const data = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data;
      const pixelCount = SAMPLE_WIDTH * SAMPLE_HEIGHT;

      const cellW = SAMPLE_WIDTH / GRID_COLS;
      const cellH = SAMPLE_HEIGHT / GRID_ROWS;
      const gridSums = new Array<number>(GRID_COLS * GRID_ROWS).fill(0);
      const gridCounts = new Array<number>(GRID_COLS * GRID_ROWS).fill(0);

      let sum = 0;
      let sumSq = 0;

      for (let y = 0; y < SAMPLE_HEIGHT; y++) {
        const rowIdx = Math.min(GRID_ROWS - 1, Math.floor(y / cellH));
        for (let x = 0; x < SAMPLE_WIDTH; x++) {
          const offset = (y * SAMPLE_WIDTH + x) * 4;
          const luma = (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
          sum += luma;
          sumSq += luma * luma;

          const colIdx = Math.min(GRID_COLS - 1, Math.floor(x / cellW));
          const cellIdx = rowIdx * GRID_COLS + colIdx;
          gridSums[cellIdx] += luma;
          gridCounts[cellIdx] += 1;
        }
      }

      const meanLuma = sum / pixelCount;
      const variance = Math.max(0, sumSq / pixelCount - meanLuma * meanLuma);
      const stdDev = Math.sqrt(variance);

      if (meanLuma < MIN_FRAME_BRIGHTNESS || stdDev < MIN_FRAME_STDDEV) {
        return invalid;
      }

      const grid = gridSums.map((s, idx) => (gridCounts[idx] > 0 ? s / gridCounts[idx] : 0));
      return { valid: true, meanLuma, grid };
    } catch {
      return invalid;
    }
  }, []);

  const drawFrameForInference = useCallback((videoEl: HTMLVideoElement): HTMLCanvasElement | null => {
    try {
      const targetW = videoEl.videoWidth || 320;
      const targetH = videoEl.videoHeight || 240;
      if (targetW <= 0 || targetH <= 0) return null;

      if (!inferenceCanvasRef.current) {
        inferenceCanvasRef.current = document.createElement('canvas');
      }
      const canvas = inferenceCanvasRef.current;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(videoEl, 0, 0, targetW, targetH);
      return canvas;
    } catch {
      return null;
    }
  }, []);

  const releaseAllLocks = useCallback(() => {
    needsEmptyRearmRef.current = false;
    emptyRearmStartedAtRef.current = null;
    blockedRepeatProductIdRef.current = null;
    lastLockedProductIdRef.current = null;
    diffProductStreakRef.current = null;
    lockImageStatsRef.current = null;
    setIsRepeatBlockedHint(false);
  }, []);

  const startNewInferenceCycleRef = useRef<(options?: { resetLocks?: boolean }) => void>(() => {});

  const runInferenceRound = useCallback(
    async (epoch: number) => {
      if (epoch !== inferenceEpochRef.current || !isMountedRef.current) return;

      let restartedByWatchdog = false;

      try {
        const videoEl = videoRef.current;
        const model = modelRef.current;

        if (isPausedRef.current) {
          stabilityRef.current = null;
          identicalSignatureRef.current = null;
        } else if (
          statusRef.current !== 'active' ||
          isCameraManuallyOffRef.current ||
          !videoEl
        ) {
          clearRecognitionState(false);
        } else {
          const frame = captureLiveVideoFrame(videoEl);

          if (!frame.valid) {
            clearRecognitionState(false);
          } else if (modelStatusRef.current === 'ready' && model) {
            const liveCanvas = drawFrameForInference(videoEl);
            if (liveCanvas) {
              const rawPredictions = await model.predict(liveCanvas);

              if (
                epoch !== inferenceEpochRef.current ||
                !isMountedRef.current ||
                isPausedRef.current ||
                isCameraManuallyOffRef.current ||
                statusRef.current !== 'active'
              ) {
                return;
              }

              setAnalysisPulse((prev) => !prev);

              const sorted: ModelPrediction[] = [...rawPredictions].sort(
                (a, b) => b.probability - a.probability
              );

              const now = Date.now();
              const predSignature = sorted
                .map((p) => `${p.className}:${p.probability}`)
                .join('|');

              // Watchdog: if exact prediction percentages stay identical > 3s while live video is running, restart cycle
              if (identicalSignatureRef.current && identicalSignatureRef.current.sig === predSignature) {
                if (now - identicalSignatureRef.current.since > WATCHDOG_IDENTICAL_MS) {
                  restartedByWatchdog = true;
                  startNewInferenceCycleRef.current({ resetLocks: false });
                  return;
                }
              } else {
                identicalSignatureRef.current = { sig: predSignature, since: now };
              }

              const topThree = sorted.slice(0, 3);
              topPredictionsRef.current = topThree;
              setTopPredictions(topThree);

              if (sorted.length > 0) {
                const top1 = sorted[0];
                const top2 = sorted[1];

                // Record into 0.5s rolling window for stable Enter shortcut
                const prunedHistory = recentTop1HistoryRef.current.filter(
                  (entry) => now - entry.timestamp <= RECENT_WINDOW_MS
                );
                prunedHistory.push({
                  timestamp: now,
                  className: top1.className,
                  probability: top1.probability
                });
                recentTop1HistoryRef.current = prunedHistory;

                const isTop1Empty = isEmptyScaleClass(top1.className);
                const matchedTop1 = !isTop1Empty
                  ? matchClassToProduct(top1.className, activeProductsRef.current)
                  : null;

                const isLocked =
                  needsEmptyRearmRef.current || blockedRepeatProductIdRef.current !== null;

                if (isLocked) {
                  // Snapshot image stats on first locked frame to detect product removal / swap
                  if (lockImageStatsRef.current === null) {
                    lockImageStatsRef.current = {
                      meanLuma: frame.meanLuma,
                      grid: frame.grid,
                      capturedAt: now
                    };
                  }

                  let unlockedNow = false;

                  // Unlock Condition 1: Camera sees "Balança vazia" for ~1s
                  if (isTop1Empty) {
                    diffProductStreakRef.current = null;
                    if (emptyRearmStartedAtRef.current === null) {
                      emptyRearmStartedAtRef.current = now;
                    } else if (now - emptyRearmStartedAtRef.current >= TM_REARM_EMPTY_MS) {
                      releaseAllLocks();
                      unlockedNow = true;
                    }
                  } else {
                    emptyRearmStartedAtRef.current = null;

                    // Unlock Condition 2: #1 class changed to a different product for ~0.5s
                    const lockedProdId =
                      blockedRepeatProductIdRef.current ?? lastLockedProductIdRef.current;
                    const isDifferentProduct = Boolean(
                      matchedTop1 && lockedProdId && matchedTop1.id !== lockedProdId
                    );

                    if (isDifferentProduct) {
                      if (
                        diffProductStreakRef.current &&
                        diffProductStreakRef.current.className === top1.className
                      ) {
                        if (now - diffProductStreakRef.current.startedAt >= DIFF_PRODUCT_UNLOCK_MS) {
                          releaseAllLocks();
                          unlockedNow = true;
                        }
                      } else {
                        diffProductStreakRef.current = {
                          className: top1.className,
                          startedAt: now
                        };
                      }
                    } else {
                      diffProductStreakRef.current = null;
                    }

                    // Unlock Condition 3: Significant brightness or visual content change (product removed/swapped)
                    if (!unlockedNow && lockImageStatsRef.current && now - lockImageStatsRef.current.capturedAt >= 300) {
                      const lumaDelta = Math.abs(frame.meanLuma - lockImageStatsRef.current.meanLuma);
                      let gridSumDelta = 0;
                      const prevGrid = lockImageStatsRef.current.grid;
                      const len = Math.min(prevGrid.length, frame.grid.length);
                      for (let i = 0; i < len; i++) {
                        gridSumDelta += Math.abs(frame.grid[i] - prevGrid[i]);
                      }
                      const gridDelta = len > 0 ? gridSumDelta / len : 0;

                      if (lumaDelta >= UNLOCK_LUMA_DELTA || gridDelta >= UNLOCK_GRID_DELTA) {
                        releaseAllLocks();
                        unlockedNow = true;
                      }
                    }
                  }

                  if (!unlockedNow) {
                    stabilityRef.current = null;
                    setUnregisteredClass(null);
                    setIsRepeatBlockedHint(!isTop1Empty && Boolean(matchedTop1));
                  }
                }

                // Evaluate automatic recognition once unlocked
                if (!needsEmptyRearmRef.current && blockedRepeatProductIdRef.current === null) {
                  setIsRepeatBlockedHint(false);

                  if (isTop1Empty) {
                    stabilityRef.current = null;
                    setUnregisteredClass(null);
                  } else {
                    const requiredProb =
                      minConfidenceRef.current >= 100
                        ? 0.995
                        : Math.min(0.995, Math.max(0.3, minConfidenceRef.current / 100));
                    const requiredLead = Math.min(0.8, Math.max(0, minLeadMarginRef.current / 100));
                    const leadMargin = top1.probability - (top2?.probability ?? 0);
                    const meetsThreshold =
                      top1.probability >= requiredProb && leadMargin >= requiredLead;

                    if (!meetsThreshold) {
                      stabilityRef.current = null;
                      setUnregisteredClass(null);
                    } else {
                      const prevStreak = stabilityRef.current;

                      if (prevStreak && prevStreak.className === top1.className) {
                        if (now - prevStreak.startedAt >= confirmDurationMsRef.current && !prevStreak.triggered) {
                          prevStreak.triggered = true;
                          if (matchedTop1) {
                            setUnregisteredClass(null);
                            needsEmptyRearmRef.current = true;
                            emptyRearmStartedAtRef.current = null;
                            lastTriggeredProductIdRef.current = matchedTop1.id;
                            lastLockedProductIdRef.current = matchedTop1.id;
                            lockImageStatsRef.current = null;
                            onProductRecognizedRef.current?.(
                              matchedTop1,
                              Math.min(100, Math.round(top1.probability * 100))
                            );
                          } else {
                            setUnregisteredClass(top1.className);
                          }
                        }
                      } else {
                        setUnregisteredClass(null);
                        stabilityRef.current = {
                          className: top1.className,
                          startedAt: now,
                          triggered: false
                        };
                      }
                    }
                  }
                }
              }
            }
          }
        }
      } catch {
        // Ignore transient errors; finally always reschedules next round
      } finally {
        if (
          !restartedByWatchdog &&
          epoch === inferenceEpochRef.current &&
          isMountedRef.current &&
          !isCameraManuallyOffRef.current &&
          statusRef.current === 'active'
        ) {
          inferenceTimerRef.current = setTimeout(() => {
            void runInferenceRound(epoch);
          }, PREDICT_INTERVAL_MS);
        }
      }
    },
    [captureLiveVideoFrame, clearRecognitionState, drawFrameForInference, releaseAllLocks]
  );

  const startNewInferenceCycle = useCallback(
    (options?: { resetLocks?: boolean }) => {
      const resetLocks = options?.resetLocks ?? true;
      stopInferenceLoop();
      clearRecognitionState(resetLocks);
      sampleCanvasRef.current = null;
      inferenceCanvasRef.current = null;

      if (!isMountedRef.current || isCameraManuallyOffRef.current || statusRef.current !== 'active') {
        return;
      }

      const nextEpoch = ++inferenceEpochRef.current;
      inferenceTimerRef.current = setTimeout(() => {
        void runInferenceRound(nextEpoch);
      }, 40);
    },
    [clearRecognitionState, runInferenceRound, stopInferenceLoop]
  );

  useEffect(() => {
    startNewInferenceCycleRef.current = startNewInferenceCycle;
  }, [startNewInferenceCycle]);

  const stopCurrentStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const refreshVideoDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) {
      return { allCount: 0, selectable: [] as MediaDeviceInfo[] };
    }
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const allVideoInputs = all.filter((d) => d.kind === 'videoinput');
      const selectable = allVideoInputs.filter((d) => Boolean(d.deviceId));
      if (isMountedRef.current) {
        setDevices(selectable);
      }
      return { allCount: allVideoInputs.length, selectable };
    } catch {
      return { allCount: 0, selectable: [] as MediaDeviceInfo[] };
    }
  }, []);

  const startCamera = useCallback(
    async (preferredDeviceId?: string) => {
      const currentRequestId = ++requestIdRef.current;
      isCameraManuallyOffRef.current = false;
      stopInferenceLoop();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        stopCurrentStream();
        clearRecognitionState(true);
        if (isMountedRef.current) {
          setCameraErrorDetail('Navegador sem suporte ou página sem HTTPS.');
          updateStatus('error');
        }
        return;
      }

      if (isMountedRef.current) {
        setCameraErrorDetail(null);
        updateStatus('connecting');
      }

      // Always release the previous stream before opening a new one
      stopCurrentStream();

      const targetId = preferredDeviceId !== undefined ? preferredDeviceId : selectedDeviceId;

      const buildConstraints = (deviceId?: string): MediaStreamConstraints => ({
        audio: false,
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          ...(deviceId ? { deviceId: { exact: deviceId } } : {})
        }
      });

      let stream: MediaStream | null = null;

      try {
        stream = await navigator.mediaDevices.getUserMedia(buildConstraints(targetId || undefined));
      } catch (err: any) {
        const isPermissionDenied =
          err?.name === 'NotAllowedError' ||
          err?.name === 'PermissionDeniedError' ||
          err?.name === 'SecurityError';

        // If permission wasn't blocked, retry with relaxed generic constraints
        if (!isPermissionDenied) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
            if (targetId) {
              try {
                localStorage.removeItem(STORAGE_CAMERA_KEY);
              } catch {
                // ignore storage errors
              }
              if (isMountedRef.current) {
                setSelectedDeviceId('');
              }
            }
          } catch (fallbackErr: any) {
            err = fallbackErr;
          }
        }

        if (!stream) {
          if (!isMountedRef.current || currentRequestId !== requestIdRef.current || isCameraManuallyOffRef.current) {
            return;
          }

          clearRecognitionState(true);
          const errName = err?.name || '';
          const errMsg = err?.message || '';
          setCameraErrorDetail(errName ? `${errName}${errMsg ? `: ${errMsg}` : ''}` : null);

          if (
            errName === 'NotAllowedError' ||
            errName === 'PermissionDeniedError' ||
            errName === 'SecurityError'
          ) {
            updateStatus('denied');
          } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
            updateStatus('not_found');
          } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
            updateStatus('in_use');
          } else {
            updateStatus('error');
          }
          await refreshVideoDevices();
          return;
        }
      }

      // If unmounted, superseded, or turned off manually while awaiting getUserMedia, close stream immediately
      if (!isMountedRef.current || currentRequestId !== requestIdRef.current || isCameraManuallyOffRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      const activeTrack = stream.getVideoTracks()[0];
      const activeSettingsId = activeTrack?.getSettings?.().deviceId;
      if (activeSettingsId) {
        setSelectedDeviceId(activeSettingsId);
        try {
          localStorage.setItem(STORAGE_CAMERA_KEY, activeSettingsId);
        } catch {
          // ignore storage errors
        }
      }

      if (activeTrack) {
        activeTrack.onended = () => {
          if (!isMountedRef.current || isCameraManuallyOffRef.current) return;
          stopInferenceLoop();
          stopCurrentStream();
          clearRecognitionState(true);
          updateStatus('not_found');
          void refreshVideoDevices();
        };
      }

      if (videoRef.current) {
        videoRef.current.muted = true;
        videoRef.current.playsInline = true;
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }

      updateStatus('active');
      // Full reset of history, locks, and inference cycle whenever camera turns on
      startNewInferenceCycle({ resetLocks: true });
      await refreshVideoDevices();
    },
    [
      clearRecognitionState,
      refreshVideoDevices,
      selectedDeviceId,
      startNewInferenceCycle,
      stopCurrentStream,
      stopInferenceLoop,
      updateStatus
    ]
  );

  const handleTurnOffCamera = useCallback(() => {
    isCameraManuallyOffRef.current = true;
    requestIdRef.current += 1;
    stopInferenceLoop();
    stopCurrentStream();
    clearRecognitionState(true);
    setCameraErrorDetail(null);
    updateStatus('off');
  }, [clearRecognitionState, stopCurrentStream, stopInferenceLoop, updateStatus]);

  const handleToggleCamera = useCallback(() => {
    if (statusRef.current === 'off' || isCameraManuallyOffRef.current) {
      void startCamera(selectedDeviceId);
    } else {
      handleTurnOffCamera();
    }
  }, [handleTurnOffCamera, selectedDeviceId, startCamera]);

  const handleResetRecognition = useCallback(() => {
    setShortcutFeedback(null);
    if (statusRef.current === 'active' && !isCameraManuallyOffRef.current) {
      startNewInferenceCycle({ resetLocks: true });
      showShortcutFeedback('IA reiniciada');
    } else if (statusRef.current !== 'connecting') {
      void startCamera(selectedDeviceId);
    } else {
      clearRecognitionState(true);
    }
  }, [clearRecognitionState, selectedDeviceId, showShortcutFeedback, startCamera, startNewInferenceCycle]);

  // Keep video element bound and playing whenever camera status becomes active
  useEffect(() => {
    const videoEl = videoRef.current;
    const stream = streamRef.current;
    if (status === 'active' && videoEl && stream) {
      videoEl.muted = true;
      videoEl.playsInline = true;
      if (videoEl.srcObject !== stream) {
        videoEl.srcObject = stream;
      }
      videoEl.play().catch(() => {});
    }
  }, [status]);

  // Start camera on mount (deferred briefly so React StrictMode doesn't lock hardware twice) & clean up on unmount
  useEffect(() => {
    isMountedRef.current = true;
    const initialStartTimer = setTimeout(() => {
      if (isMountedRef.current && !isCameraManuallyOffRef.current) {
        void startCamera(selectedDeviceId);
      }
    }, 60);

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const handleDeviceChange = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        if (!isMountedRef.current || isCameraManuallyOffRef.current) return;
        const { allCount, selectable } = await refreshVideoDevices();

        const currentTrack = streamRef.current?.getVideoTracks()[0];
        const isTrackLive = currentTrack && currentTrack.readyState === 'live';

        if (!isTrackLive && allCount > 0 && statusRef.current !== 'denied' && statusRef.current !== 'off') {
          const preferred =
            selectable.find((d) => d.deviceId === selectedDeviceId)?.deviceId ||
            selectable[0]?.deviceId ||
            '';
          void startCamera(preferred);
        } else if (allCount === 0 && statusRef.current === 'active') {
          stopInferenceLoop();
          stopCurrentStream();
          clearRecognitionState(true);
          updateStatus('not_found');
        }
      }, 300);
    };

    navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);

    return () => {
      isMountedRef.current = false;
      requestIdRef.current += 1;
      clearTimeout(initialStartTimer);
      if (debounceTimer) clearTimeout(debounceTimer);
      navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
      stopInferenceLoop();
      stopCurrentStream();
    };
    // Run lifecycle strictly on mount/unmount; camera switching is handled directly in handleSelectCamera
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load Teachable Machine model from configured URL (cached in memory for offline use once downloaded)
  useEffect(() => {
    let cancelled = false;

    const initModel = async () => {
      updateModelStatus('loading');
      setModelErrorMsg(null);
      stabilityRef.current = null;

      try {
        const loaded = await loadTeachableMachineModel(modelUrl);
        if (cancelled || !isMountedRef.current) return;
        modelRef.current = loaded;
        updateModelStatus('ready');
        if (statusRef.current === 'active' && !isCameraManuallyOffRef.current) {
          startNewInferenceCycle({ resetLocks: false });
        }
      } catch {
        if (cancelled || !isMountedRef.current) return;
        modelRef.current = null;
        updateModelStatus('error');
        const offlineHint =
          typeof navigator !== 'undefined' && !navigator.onLine
            ? 'Sem conexão com a internet para baixar o modelo.'
            : 'Falha ao carregar o modelo. Verifique o link em Configurações ou a conexão.';
        setModelErrorMsg(offlineHint);
      }
    };

    void initModel();

    return () => {
      cancelled = true;
    };
  }, [modelUrl, modelReloadTick, startNewInferenceCycle, updateModelStatus]);

  // Compute the most frequent #1 class over the last 0.5s window
  const getMostFrequentRecentTop1 = useCallback((): ModelPrediction | null => {
    const now = Date.now();
    const recent = recentTop1HistoryRef.current.filter(
      (entry) => now - entry.timestamp <= RECENT_WINDOW_MS
    );
    recentTop1HistoryRef.current = recent;

    if (recent.length === 0) return null;

    const stats = new Map<
      string,
      { count: number; probSum: number; latestTs: number; latestProb: number }
    >();

    for (const item of recent) {
      const existing = stats.get(item.className);
      if (existing) {
        existing.count += 1;
        existing.probSum += item.probability;
        if (item.timestamp >= existing.latestTs) {
          existing.latestTs = item.timestamp;
          existing.latestProb = item.probability;
        }
      } else {
        stats.set(item.className, {
          count: 1,
          probSum: item.probability,
          latestTs: item.timestamp,
          latestProb: item.probability
        });
      }
    }

    let bestClass = '';
    let bestStats: { count: number; probSum: number; latestTs: number; latestProb: number } | null =
      null;

    for (const [cls, st] of stats.entries()) {
      if (!bestStats) {
        bestClass = cls;
        bestStats = st;
      } else if (st.count > bestStats.count) {
        bestClass = cls;
        bestStats = st;
      } else if (st.count === bestStats.count) {
        const avg = st.probSum / st.count;
        const bestAvg = bestStats.probSum / bestStats.count;
        if (avg > bestAvg || (avg === bestAvg && st.latestTs > bestStats.latestTs)) {
          bestClass = cls;
          bestStats = st;
        }
      }
    }

    if (!bestStats) return null;
    return {
      className: bestClass,
      probability: bestStats.probSum / bestStats.count
    };
  }, []);

  // Expose imperative Enter quick-open & F6 resetRecognition shortcuts to PDV screen
  useImperativeHandle(
    ref,
    () => ({
      resetRecognition: () => {
        handleResetRecognition();
      },
      triggerEnterQuickOpen: () => {
        const videoEl = videoRef.current;
        const frame = videoEl ? captureLiveVideoFrame(videoEl) : { valid: false, meanLuma: 0, grid: [] };

        if (frame.valid) {
          const recentCandidate = getMostFrequentRecentTop1();
          if (recentCandidate && !isEmptyScaleClass(recentCandidate.className)) {
            const matched = matchClassToProduct(recentCandidate.className, activeProductsRef.current);
            if (matched) {
              setShortcutFeedback(null);
              setUnregisteredClass(null);
              lastTriggeredProductIdRef.current = matched.id;
              recentTop1HistoryRef.current = [];
              stabilityRef.current = null;
              onProductRecognizedRef.current?.(matched, Math.round(recentCandidate.probability * 100));
              return;
            }
          }

          // Check latest top predictions (in case 0.5s top1 was empty scale or unregistered while #2/#3 has a product)
          for (const pred of topPredictionsRef.current) {
            if (isEmptyScaleClass(pred.className)) continue;
            const matched = matchClassToProduct(pred.className, activeProductsRef.current);
            if (matched) {
              setShortcutFeedback(null);
              setUnregisteredClass(null);
              lastTriggeredProductIdRef.current = matched.id;
              recentTop1HistoryRef.current = [];
              stabilityRef.current = null;
              onProductRecognizedRef.current?.(matched, Math.round(pred.probability * 100));
              return;
            }
          }

          const topPred = recentCandidate || topPredictionsRef.current[0];
          if (topPred && isEmptyScaleClass(topPred.className)) {
            showShortcutFeedback('Nenhum produto na balança');
          } else if (topPred) {
            setUnregisteredClass(topPred.className);
            showShortcutFeedback(`Produto não cadastrado: ${topPred.className}`);
          } else {
            showShortcutFeedback('Selecione o produto manualmente');
          }
        } else {
          showShortcutFeedback('Câmera sem imagem');
        }

        // Even if the AI did not recognize any product, pressing Enter still advances to product selection
        onEnterFallbackOpenSearchRef.current?.();
      }
    }),
    [captureLiveVideoFrame, getMostFrequentRecentTop1, handleResetRecognition, showShortcutFeedback]
  );

  const handleRetryModel = () => {
    clearCachedModel(modelUrl);
    setModelReloadTick((t) => t + 1);
  };

  const handleSelectCamera = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newId = e.target.value;
    setSelectedDeviceId(newId);
    try {
      if (newId) {
        localStorage.setItem(STORAGE_CAMERA_KEY, newId);
      } else {
        localStorage.removeItem(STORAGE_CAMERA_KEY);
      }
    } catch {
      // ignore storage errors
    }
    void startCamera(newId);
  };

  const errorHeadline =
    status === 'off'
      ? 'Câmera desligada'
      : status === 'denied'
        ? 'Permita o uso da câmera no navegador'
        : status === 'not_found'
          ? 'Câmera desconectada'
          : status === 'in_use'
            ? 'Câmera em uso por outro aplicativo'
            : 'Não foi possível acessar a câmera';

  const errorSubtext =
    status === 'off'
      ? 'O reconhecimento por imagem está pausado. Clique abaixo para ligar a câmera novamente.'
      : status === 'denied'
        ? 'Libere a permissão de câmera na barra de endereço do navegador e clique em tentar novamente.'
        : status === 'not_found'
          ? 'Conecte uma webcam para visualizar a imagem ao vivo.'
          : status === 'in_use'
            ? 'Feche outro programa ou aba que esteja usando a webcam e tente novamente.'
            : 'Verifique se a webcam está conectada e liberada no navegador.';

  return (
    <div className="relative w-full aspect-square rounded-2xl overflow-hidden bg-slate-900 border border-slate-200/80 shadow-inner shrink-0">
      {/* Live unmirrored webcam video */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        onLoadedMetadata={(e) => {
          e.currentTarget.muted = true;
          e.currentTarget.play().catch(() => {});
        }}
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-200 ${
          status === 'active' ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Top Overlay: Compact icon controls without text clutter */}
      <div className="absolute top-2 inset-x-2 z-20 flex items-center justify-between gap-1 pointer-events-none">
        <div className="flex items-center gap-1">
          {modelStatus === 'loading' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/90 text-slate-950 text-[10px] font-black shadow-sm">
              <span className="material-symbols-outlined text-[12px] animate-spin">progress_activity</span>
              <span>Carregando...</span>
            </span>
          )}
        </div>

        <div className="flex items-center justify-end gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleResetRecognition();
            }}
            className="h-7 px-2 bg-slate-950/75 hover:bg-emerald-700/90 active:scale-95 backdrop-blur-sm text-white/95 hover:text-white rounded-lg border border-white/20 flex items-center gap-1 cursor-pointer transition-all text-[10px] font-bold"
            aria-label="Reiniciar IA (F6)"
            title="Reiniciar IA e limpar travas (F6)"
          >
            <span className="material-symbols-outlined text-[14px] text-emerald-300">restart_alt</span>
            <span>Reiniciar IA</span>
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleToggleCamera();
            }}
            className={`w-7 h-7 active:scale-95 backdrop-blur-sm rounded-lg border flex items-center justify-center cursor-pointer transition-all ${
              status === 'off'
                ? 'bg-emerald-600/90 hover:bg-emerald-500 text-white border-emerald-400/50'
                : 'bg-slate-950/75 hover:bg-rose-700/90 text-white/90 hover:text-white border-white/20'
            }`}
            aria-label={status === 'off' ? 'Ligar câmera' : 'Desligar câmera'}
            title={status === 'off' ? 'Ligar câmera e retomar reconhecimento' : 'Desligar câmera e pausar reconhecimento'}
          >
            <span className="material-symbols-outlined text-[16px]">
              {status === 'off' ? 'videocam' : 'videocam_off'}
            </span>
          </button>

          {onSimulateRecognition && (
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.blur();
                onSimulateRecognition();
              }}
              className="w-7 h-7 bg-slate-950/75 hover:bg-emerald-700/90 active:scale-95 backdrop-blur-sm text-white/90 hover:text-white rounded-lg border border-white/20 flex items-center justify-center cursor-pointer transition-all"
              aria-label="Simular reconhecimento"
              title="Simular reconhecimento de produto pela câmera para testes"
            >
              <span className="material-symbols-outlined text-[16px] text-emerald-300">center_focus_strong</span>
            </button>
          )}

          {devices.length > 1 && (
            <select
              value={selectedDeviceId}
              onChange={handleSelectCamera}
              aria-label="Selecionar câmera"
              title="Escolher câmera"
              className="max-w-[90px] truncate bg-slate-950/75 hover:bg-slate-950/90 backdrop-blur-sm text-white text-[10px] font-semibold px-1.5 py-1 rounded-lg border border-white/20 outline-none focus:border-emerald-400 cursor-pointer"
            >
              {devices.map((device, idx) => (
                <option key={device.deviceId} value={device.deviceId} className="bg-slate-900 text-white">
                  {device.label || `Câmera ${idx + 1}`}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Model Load Error Banner */}
      {modelStatus === 'error' && modelErrorMsg && (
        <div className="absolute top-12 inset-x-2 z-20 bg-rose-950/90 backdrop-blur-sm border border-rose-400/50 rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-2 text-white shadow-lg">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="material-symbols-outlined text-[16px] text-rose-300 shrink-0">cloud_off</span>
            <p className="text-[10px] font-bold leading-snug line-clamp-2">{modelErrorMsg}</p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              handleRetryModel();
            }}
            className="shrink-0 bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-black uppercase px-2 py-1 rounded-md cursor-pointer transition-colors"
          >
            Tentar
          </button>
        </div>
      )}

      {/* Connecting / Off / Error / Disconnected Camera Overlay */}
      {status !== 'active' && (
        <div className="absolute inset-0 z-10 bg-slate-900/95 flex flex-col items-center justify-center text-center p-3 pt-10 pb-10 gap-2">
          {status === 'connecting' ? (
            <>
              <div className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-emerald-400">
                <span className="material-symbols-outlined text-[20px] animate-spin">progress_activity</span>
              </div>
              <p className="text-sm font-bold text-white">Conectando câmera...</p>
            </>
          ) : (
            <>
              <div className="w-9 h-9 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400">
                <span className="material-symbols-outlined text-[22px]">
                  {status === 'denied' ? 'no_photography' : 'videocam_off'}
                </span>
              </div>

              <div className="space-y-0.5 max-w-[230px]">
                <p className="text-sm font-black text-white leading-tight">
                  {errorHeadline}
                </p>
                <p className="text-[11px] text-slate-300 leading-snug line-clamp-2">
                  {errorSubtext}
                </p>
                {status === 'denied' && typeof window !== 'undefined' && window.self !== window.top && (
                  <p className="text-[10px] text-amber-300/95 leading-tight pt-0.5">
                    Abra em uma nova aba para liberar a câmera.
                  </p>
                )}
                {cameraErrorDetail && (
                  <p className="text-[9px] font-mono text-slate-400/90 truncate pt-0.5" title={cameraErrorDetail}>
                    {cameraErrorDetail}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void startCamera(selectedDeviceId)}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-[11px] font-black uppercase tracking-wide rounded-lg shadow-md flex items-center gap-1 cursor-pointer transition-all"
              >
                <span className="material-symbols-outlined text-[15px]">
                  {status === 'off' ? 'videocam' : 'refresh'}
                </span>
                <span>{status === 'off' ? 'Ligar câmera' : 'Tentar novamente'}</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Bottom Overlay: Top-3 Predictions + Recognition Status */}
      <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent pt-7 pb-2 px-2.5 space-y-1.5 pointer-events-none">
        {/* Small Top-3 Classes List inside camera frame */}
        {status === 'active' && topPredictions.length > 0 && (
          <div className="bg-slate-950/70 backdrop-blur-sm border border-white/10 rounded-xl px-2 py-1.5 space-y-0.5">
            {topPredictions.map((pred, idx) => {
              const pct = Math.round(pred.probability * 100);
              const isFirst = idx === 0;
              const isValidQuickCandidate =
                isFirst &&
                !isEmptyScaleClass(pred.className) &&
                Boolean(matchClassToProduct(pred.className, activeProducts));

              return (
                <div
                  key={`${pred.className}-${idx}`}
                  className={`flex items-center justify-between gap-1.5 leading-tight ${
                    isFirst ? 'pb-0.5' : ''
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <span
                      className={`truncate ${
                        isFirst
                          ? 'text-[13px] font-black text-emerald-300'
                          : 'text-[10px] font-medium text-slate-300/80'
                      }`}
                    >
                      {idx + 1}. {pred.className}
                    </span>

                    {isValidQuickCandidate && (
                      <span className="shrink-0 text-[9px] font-black uppercase tracking-tight bg-emerald-500/25 text-emerald-200 border border-emerald-400/45 px-1 py-0.5 rounded leading-none">
                        Enter para abrir
                      </span>
                    )}
                  </div>

                  <span
                    className={`font-mono tabular-nums shrink-0 ${
                      isFirst
                        ? 'text-xs font-black text-emerald-300'
                        : 'text-[10px] font-bold text-slate-300/90'
                    }`}
                  >
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Active Recognition Status Row */}
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-0.5">
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full transition-all duration-150 ${
                  status === 'active' && modelStatus === 'ready' && !isRecognitionPaused
                    ? analysisPulse
                      ? 'bg-emerald-400 scale-125 shadow-[0_0_6px_rgba(52,211,153,0.95)]'
                      : 'bg-emerald-500/40 scale-90'
                    : 'bg-slate-500/40'
                }`}
              />
              <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300/90 leading-none">
                Reconhecimento IA
              </span>
            </div>

            {shortcutFeedback ? (
              <p className="text-xs font-black text-amber-300 leading-tight line-clamp-2">
                {shortcutFeedback}
              </p>
            ) : status === 'off' ? (
              <p className="text-sm font-bold text-slate-300 truncate leading-tight">
                Câmera desligada
              </p>
            ) : recognizedProductName ? (
              <p className="text-sm font-bold text-white truncate leading-tight">
                {recognizedProductName}
              </p>
            ) : isRepeatBlockedHint ? (
              <p className="text-xs font-black text-amber-300 leading-tight line-clamp-2">
                Aperte Enter para vender de novo
              </p>
            ) : unregisteredClass ? (
              <p className="text-xs font-bold text-amber-300 truncate leading-tight">
                Produto não cadastrado: {unregisteredClass}
              </p>
            ) : (
              <p className="text-sm font-bold text-white truncate leading-tight">
                {modelStatus === 'loading' ? 'Carregando modelo...' : 'Aguardando produto'}
              </p>
            )}
          </div>

          <div className="shrink-0 flex items-center gap-1.5">
            <span className="inline-block font-mono tabular-nums text-xs font-black text-emerald-300 bg-slate-950/70 border border-white/15 px-2 py-0.5 rounded-lg min-w-[46px] text-center">
              {recognizedConfidence !== null && recognizedConfidence !== undefined
                ? `${Math.round(recognizedConfidence)}%`
                : '--%'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});

export default WebcamFeed;
