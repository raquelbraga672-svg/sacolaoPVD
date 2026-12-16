/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Product,
  CartItem,
  Customer,
  CustomerPurchase,
  CompletedSale,
  PaymentMethodType,
  SystemSettings
} from '../types';
import ReceiptPrintModal from './ReceiptPrintModal';
import WebcamFeed, { WebcamFeedHandle } from './WebcamFeed';
import {
  DEFAULT_TM_CONFIRM_SECONDS,
  DEFAULT_TM_MIN_CONFIDENCE,
  DEFAULT_TM_MIN_LEAD_MARGIN,
  DEFAULT_TM_MODEL_URL,
  clearCachedModel,
  normalizeModelBaseUrl,
  normalizeText
} from '../utils/teachableMachine';

interface PdvScreenProps {
  products: Product[];
  cart: CartItem[];
  customers: Customer[];
  systemSettings: SystemSettings;
  onSaveSystemSettings: (settings: SystemSettings) => Promise<void> | void;
  isOnline: boolean;
  hasPendingSync?: boolean;
  onExportData: () => void;
  onImportData: (file: File) => Promise<void>;
  hasLegacyLocalData?: boolean;
  onExportLegacyLocalData?: () => void;
  onMigrateLegacyLocalData?: () => Promise<void>;
  externalSettingsTabTrigger?: { tab: 'balanca' | 'teste' | 'ia' | 'dados'; tick: number } | null;
  selectedCustomerId?: string | null;
  onSelectCustomerId?: (id: string | null) => void;
  onSaveCustomer: (customer: Customer) => void;
  onUpdateCart: (newCart: CartItem[]) => void;
  onCompleteSale: (sale: CompletedSale, customerId?: string | null, purchaseRecord?: CustomerPurchase) => void;
  onToast: (msg: string, type: 'success' | 'info') => void;
  onNavigate?: (tab: string) => void;
  isSidebarExpanded?: boolean;
  onToggleSidebar?: () => void;
}

export default function PdvScreen({
  products,
  cart,
  customers,
  systemSettings,
  onSaveSystemSettings,
  isOnline,
  hasPendingSync = false,
  onExportData,
  onImportData,
  hasLegacyLocalData = false,
  onExportLegacyLocalData,
  onMigrateLegacyLocalData,
  externalSettingsTabTrigger,
  selectedCustomerId: controlledCustomerId,
  onSelectCustomerId,
  onSaveCustomer,
  onUpdateCart,
  onCompleteSale,
  onToast,
  onNavigate,
  isSidebarExpanded = false,
  onToggleSidebar
}: PdvScreenProps) {
  // Available active items from registered products
  const activeProducts = useMemo(() => {
    return products.filter(p => p.active);
  }, [products]);

  // Unified top search bar (code, SKU, barcode, or product name)
  const [topSearchQuery, setTopSearchQuery] = useState<string>('');
  const topSearchQueryRef = useRef<string>('');
  const receiptOpenedAtRef = useRef<number>(0);
  const [isTopSearchDropdownOpen, setIsTopSearchDropdownOpen] = useState<boolean>(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState<number>(0);
  const topSearchInputRef = useRef<HTMLInputElement>(null);
  const searchBlurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suggestionItemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const cartListRef = useRef<HTMLDivElement>(null);
  const prevCartLengthRef = useRef<number>(cart.length);

  useEffect(() => {
    topSearchQueryRef.current = topSearchQuery;
  }, [topSearchQuery]);

  useEffect(() => {
    return () => {
      if (searchBlurTimerRef.current) {
        clearTimeout(searchBlurTimerRef.current);
      }
    };
  }, []);

  // Auto-scroll Comprovante de venda list when new items are added
  useEffect(() => {
    if (cart.length > prevCartLengthRef.current && cartListRef.current) {
      requestAnimationFrame(() => {
        if (cartListRef.current) {
          cartListRef.current.scrollTo({
            top: cartListRef.current.scrollHeight,
            behavior: 'smooth'
          });
        }
      });
    }
    prevCartLengthRef.current = cart.length;
  }, [cart.length]);

  // Modals state
  const [isProductSearchOpen, setIsProductSearchOpen] = useState<boolean>(false);
  const [productSearchQuery, setProductSearchQuery] = useState<string>('');
  const [manualSearchActiveIdx, setManualSearchActiveIdx] = useState<number>(0);
  const manualSearchOpenedAtRef = useRef<number>(0);
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState<boolean>(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [completedReceipt, setCompletedReceipt] = useState<CompletedSale | null>(null);
  const [settingsActiveTab, setSettingsActiveTab] = useState<'balanca' | 'teste' | 'ia' | 'dados'>('balanca');
  const [isImportingBackup, setIsImportingBackup] = useState<boolean>(false);
  const [isMigratingLegacy, setIsMigratingLegacy] = useState<boolean>(false);
  const [isSavingAiSettings, setIsSavingAiSettings] = useState<boolean>(false);
  const importFileInputRef = useRef<HTMLInputElement>(null);

  // Sync external request to open a specific Settings tab (e.g., Exportar/Importar Dados from sidebar)
  useEffect(() => {
    if (externalSettingsTabTrigger && externalSettingsTabTrigger.tick > 0) {
      setSettingsActiveTab(externalSettingsTabTrigger.tab);
      setIsSettingsOpen(true);
    }
  }, [externalSettingsTabTrigger]);

  // Teachable Machine Model URL & Recognition Rules configuration (backed by Firestore)
  const tmModelUrl = systemSettings.tmModelUrl || DEFAULT_TM_MODEL_URL;
  const tmMinConfidence =
    typeof systemSettings.tmMinConfidence === 'number'
      ? systemSettings.tmMinConfidence
      : DEFAULT_TM_MIN_CONFIDENCE;
  const tmConfirmSeconds =
    typeof systemSettings.tmConfirmSeconds === 'number'
      ? systemSettings.tmConfirmSeconds
      : DEFAULT_TM_CONFIRM_SECONDS;
  const tmMinLeadMargin =
    typeof systemSettings.tmMinLeadMargin === 'number'
      ? systemSettings.tmMinLeadMargin
      : DEFAULT_TM_MIN_LEAD_MARGIN;

  const [tmModelUrlInput, setTmModelUrlInput] = useState<string>(tmModelUrl);
  const [tmMinConfidenceInput, setTmMinConfidenceInput] = useState<string>(String(tmMinConfidence));
  const [tmConfirmSecondsInput, setTmConfirmSecondsInput] = useState<string>(
    String(tmConfirmSeconds).replace('.', ',')
  );
  const [tmMinLeadMarginInput, setTmMinLeadMarginInput] = useState<string>(String(tmMinLeadMargin));

  useEffect(() => {
    setTmModelUrlInput(tmModelUrl);
    setTmMinConfidenceInput(String(tmMinConfidence));
    setTmConfirmSecondsInput(String(tmConfirmSeconds).replace('.', ','));
    setTmMinLeadMarginInput(String(tmMinLeadMargin));
  }, [tmModelUrl, tmMinConfidence, tmConfirmSeconds, tmMinLeadMargin]);

  // Incremented whenever a confirmation modal is confirmed or canceled to require empty scale rearm
  const [rearmToken, setRearmToken] = useState<number>(0);

  // Camera AI & Search confirmation modal state
  interface AiConfirmationState {
    product: Product;
    source: 'camera' | 'search' | 'simulation';
    confidence: number | null;
    weightInput: string;
    unitQtyInput: string;
    highlightedTotal: number | null;
    statusMessage: string | null;
    statusType: 'warning' | 'error' | null;
    isConfirmingFlash: boolean;
  }
  const [aiConfirmation, setAiConfirmation] = useState<AiConfirmationState | null>(null);
  const aiConfirmationRef = useRef<AiConfirmationState | null>(null);
  const aiModalOpenedAtRef = useRef<number>(0);
  const aiModalClosedAtRef = useRef<number>(0);
  const webcamFeedRef = useRef<WebcamFeedHandle>(null);
  const confirmFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const weightModalInputRef = useRef<HTMLInputElement>(null);
  const unitQtyModalInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    aiConfirmationRef.current = aiConfirmation;
  }, [aiConfirmation]);

  // Auto-focus PESO or QUANTIDADE input inside the confirmation modal whenever it opens or switches product
  useEffect(() => {
    if (!aiConfirmation || isProductSearchOpen) return;
    const focusTimer = setTimeout(() => {
      if (aiConfirmation.product.unitType === 'un') {
        unitQtyModalInputRef.current?.focus();
        unitQtyModalInputRef.current?.select();
      } else {
        weightModalInputRef.current?.focus();
        weightModalInputRef.current?.select();
      }
    }, 30);
    return () => clearTimeout(focusTimer);
  }, [aiConfirmation?.product.id, aiConfirmation?.product.unitType, Boolean(aiConfirmation), isProductSearchOpen]);

  useEffect(() => {
    return () => {
      if (confirmFlashTimerRef.current) {
        clearTimeout(confirmFlashTimerRef.current);
      }
    };
  }, []);

  // Checkout payment details & customer link
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('dinheiro');
  const [cashReceived, setCashReceived] = useState<string>('');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [internalCustomerId, setInternalCustomerId] = useState<string | null>(null);
  const selectedCustomerId = controlledCustomerId !== undefined ? controlledCustomerId : internalCustomerId;
  const setSelectedCustomerId = (id: string | null) => {
    setInternalCustomerId(id);
    onSelectCustomerId?.(id);
  };
  const [isCustomerPickerOpen, setIsCustomerPickerOpen] = useState<boolean>(false);
  const [customerSearchQuery, setCustomerSearchQuery] = useState<string>('');
  const [isQuickAddCustomerOpen, setIsQuickAddCustomerOpen] = useState<boolean>(false);
  const [quickCustName, setQuickCustName] = useState<string>('');
  const [quickCustPhone, setQuickCustPhone] = useState<string>('');
  const [quickCustStreet, setQuickCustStreet] = useState<string>('');
  const [quickCustNumber, setQuickCustNumber] = useState<string>('');
  const [quickCustNeighborhood, setQuickCustNeighborhood] = useState<string>('');
  const [quickCustCity, setQuickCustCity] = useState<string>('São Paulo');

  const selectedCustomer = useMemo(
    () => customers.find(c => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const filteredCustomersForPicker = useMemo(() => {
    if (!customerSearchQuery.trim()) return customers;
    const q = customerSearchQuery.toLowerCase();
    return customers.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      (c.cpfCnpj && c.cpfCnpj.toLowerCase().includes(q)) ||
      c.address.neighborhood.toLowerCase().includes(q)
    );
  }, [customers, customerSearchQuery]);


  // =========================================================================
  // WEB SERIAL API & SCALE CONFIGURATION STATE
  // =========================================================================
  const [serialPort, setSerialPort] = useState<any>(null);
  const [isSerialConnected, setIsSerialConnected] = useState<boolean>(false);
  const [serialBaudRate, setSerialBaudRate] = useState<number>(9600);
  const [liveRawSerialData, setLiveRawSerialData] = useState<string>('');
  const [scaleStableWeight, setScaleStableWeight] = useState<number | null>(null);
  const serialReaderRef = useRef<any>(null);

  // Fallback / Simulated Test Mode
  const [simulatedScaleWeight, setSimulatedScaleWeight] = useState<number>(0.485);
  const [isScaleZeroCalibrating, setIsScaleZeroCalibrating] = useState<boolean>(false);

  // Helper to match code/SKU/barcode cleanly including numeric padding (e.g. 1, 01, 001)
  const doesProductMatchExactCode = (prod: Product, rawQuery: string): boolean => {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return false;
    const pCode = (prod.code || '').trim().toLowerCase();
    const pSku = (prod.sku || '').trim().toLowerCase();
    const pBarcode = (prod.barcode || '').trim().toLowerCase();
    if (pCode === q || pSku === q || (pBarcode && pBarcode === q)) return true;
    if (/^\d+$/.test(q)) {
      const qNum = parseInt(q, 10);
      if (pCode && /^\d+$/.test(pCode) && parseInt(pCode, 10) === qNum) return true;
      if (pSku && /^\d+$/.test(pSku) && parseInt(pSku, 10) === qNum) return true;
      if (pBarcode && /^\d+$/.test(pBarcode) && parseInt(pBarcode, 10) === qNum) return true;
    }
    return false;
  };

  const parseWeightInput = (raw: string): number => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned || cleaned === '.') return 0;
    const parsed = parseFloat(cleaned);
    return !isNaN(parsed) && parsed > 0 ? parsed : 0;
  };

  const sanitizeWeightChars = (raw: string): string => {
    let result = '';
    let hasDecimal = false;
    for (const ch of raw) {
      if (ch >= '0' && ch <= '9') {
        result += ch;
      } else if ((ch === ',' || ch === '.') && !hasDecimal) {
        result += ch;
        hasDecimal = true;
      }
    }
    return result;
  };

  // Unified top search suggestions while typing
  const topSearchSuggestions = useMemo(() => {
    const trimmed = topSearchQuery.trim();
    if (!trimmed) return [];
    const rawQ = trimmed.toLowerCase();
    const normQ = normalizeText(trimmed);

    const matches = activeProducts.filter((p) => {
      if (doesProductMatchExactCode(p, trimmed)) return true;
      if ((p.code || '').toLowerCase().includes(rawQ)) return true;
      if ((p.sku || '').toLowerCase().includes(rawQ)) return true;
      if ((p.barcode || '').toLowerCase().includes(rawQ)) return true;
      if (normalizeText(p.name).includes(normQ)) return true;
      return false;
    });

    return matches
      .sort((a, b) => {
        const aExact = doesProductMatchExactCode(a, trimmed) ? 1 : 0;
        const bExact = doesProductMatchExactCode(b, trimmed) ? 1 : 0;
        if (aExact !== bExact) return bExact - aExact;

        const aCodeStart = (a.code || '').toLowerCase().startsWith(rawQ) ? 1 : 0;
        const bCodeStart = (b.code || '').toLowerCase().startsWith(rawQ) ? 1 : 0;
        if (aCodeStart !== bCodeStart) return bCodeStart - aCodeStart;

        const aNameStart = normalizeText(a.name).startsWith(normQ) ? 1 : 0;
        const bNameStart = normalizeText(b.name).startsWith(normQ) ? 1 : 0;
        if (aNameStart !== bNameStart) return bNameStart - aNameStart;

        return a.name.localeCompare(b.name, 'pt-BR');
      })
      .slice(0, 12);
  }, [activeProducts, topSearchQuery]);

  useEffect(() => {
    setActiveSuggestionIdx(0);
  }, [topSearchQuery]);

  useEffect(() => {
    if (!isTopSearchDropdownOpen) return;
    const el = suggestionItemRefs.current[activeSuggestionIdx];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [activeSuggestionIdx, isTopSearchDropdownOpen, topSearchSuggestions.length]);

  const handleReceiptCodeClick = (code: string) => {
    const cleanCode = code.trim();
    if (!cleanCode) return;
    if (searchBlurTimerRef.current) {
      clearTimeout(searchBlurTimerRef.current);
      searchBlurTimerRef.current = null;
    }
    topSearchQueryRef.current = cleanCode;
    setTopSearchQuery(cleanCode);
    setActiveSuggestionIdx(0);
    setIsTopSearchDropdownOpen(true);

    const focusInput = () => {
      const input = topSearchInputRef.current;
      if (input) {
        input.focus();
        input.value = cleanCode;
        input.setSelectionRange(cleanCode.length, cleanCode.length);
      }
    };
    focusInput();
    requestAnimationFrame(focusInput);
  };

  const openConfirmationModal = (
    prod: Product,
    source: 'camera' | 'search' | 'simulation',
    confidence: number | null
  ) => {
    aiModalOpenedAtRef.current = Date.now();
    setAiConfirmation({
      product: prod,
      source,
      confidence,
      weightInput: '',
      unitQtyInput: '1',
      highlightedTotal: null,
      statusMessage: null,
      statusType: null,
      isConfirmingFlash: false
    });
  };

  // Used by "Trocar produto" modal or search selection
  const handleSelectProduct = (prod: Product) => {
    if (aiConfirmationRef.current && !aiConfirmationRef.current.isConfirmingFlash) {
      aiModalOpenedAtRef.current = Date.now();
      setAiConfirmation(prev =>
        prev
          ? {
              ...prev,
              product: prod,
              weightInput: '',
              unitQtyInput: '1',
              highlightedTotal: null,
              statusMessage: null,
              statusType: null
            }
          : null
      );
      setIsProductSearchOpen(false);
      setProductSearchQuery('');
      return;
    }

    setIsProductSearchOpen(false);
    setProductSearchQuery('');
    openConfirmationModal(prod, 'search', null);
  };

  const handleSelectFromTopSearch = (prod: Product) => {
    topSearchQueryRef.current = '';
    setTopSearchQuery('');
    setIsTopSearchDropdownOpen(false);
    setActiveSuggestionIdx(0);
    topSearchInputRef.current?.blur();
    openConfirmationModal(prod, 'search', null);
  };

  const handleTopSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = topSearchQuery.trim();
    if (!trimmed) {
      onToast('Digite o código ou nome do produto para buscar.', 'info');
      return;
    }

    const exactCodeMatches = activeProducts.filter((p) => doesProductMatchExactCode(p, trimmed));
    if (exactCodeMatches.length === 1) {
      handleSelectFromTopSearch(exactCodeMatches[0]);
      return;
    }

    if (topSearchSuggestions.length > 0) {
      const chosen =
        topSearchSuggestions[activeSuggestionIdx] || topSearchSuggestions[0];
      if (chosen) {
        handleSelectFromTopSearch(chosen);
        return;
      }
    }

    onToast(`Nenhum produto ativo encontrado para "${trimmed}".`, 'info');
  };

  // Web Serial connection logic
  const handleConnectSerialScale = async () => {
    if (!('serial' in navigator)) {
      onToast('Web Serial API não suportada neste navegador. Use o Google Chrome ou Microsoft Edge.', 'info');
      return;
    }

    try {
      const port = await (navigator as any).serial.requestPort();
      await port.open({ baudRate: serialBaudRate });
      setSerialPort(port);
      setIsSerialConnected(true);
      onToast(`Balança conectada com sucesso na porta serial (${serialBaudRate} bps)!`, 'success');

      startSerialStreamReader(port);
    } catch (err: any) {
      if (err?.name !== 'NotFoundError') {
        onToast(`Erro ao conectar balança: ${err?.message || 'Falha ao abrir porta'}`, 'info');
      }
    }
  };

  const startSerialStreamReader = async (port: any) => {
    try {
      const textDecoder = new TextDecoderStream();
      port.readable.pipeTo(textDecoder.writable);
      const reader = textDecoder.readable.getReader();
      serialReaderRef.current = reader;

      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += value;
          setLiveRawSerialData(buffer.slice(-60));

          const lines = buffer.split(/[\r\n]+/);
          if (lines.length > 1) {
            const lastLine = lines[lines.length - 2];
            buffer = lines[lines.length - 1];

            const match = lastLine.match(/([0-9]+\.[0-9]{2,3})/);
            if (match) {
              const parsedVal = parseFloat(match[1]);
              if (!isNaN(parsedVal)) {
                setScaleStableWeight(parsedVal);
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn('Conexão serial da balança encerrada:', err);
      setIsSerialConnected(false);
      setSerialPort(null);
    }
  };

  const handleDisconnectSerialScale = async () => {
    try {
      if (serialReaderRef.current) {
        await serialReaderRef.current.cancel();
      }
      if (serialPort) {
        await serialPort.close();
      }
    } catch (e) {
      // ignore
    }
    setSerialPort(null);
    setIsSerialConnected(false);
    onToast('Balança desconectada. Modo de teste/simulado ativado.', 'info');
  };

  const handleCalibrateZeroScale = () => {
    setIsScaleZeroCalibrating(true);
    setTimeout(() => {
      setIsScaleZeroCalibrating(false);
      setSimulatedScaleWeight(0.000);
      setScaleStableWeight(0.000);
      onToast('Balança zerada e calibrada com sucesso (0,000 kg).', 'success');
    }, 1000);
  };

  // Shared cart insertion helper used by confirmation modal (always creates a new line)
  const commitItemToCart = (productToAdd: Product, qty: number, unitPrice: number) => {
    const lineTotal = parseFloat((qty * unitPrice).toFixed(2));
    const updatedCart = [
      ...cart,
      {
        id: `item-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
        product: productToAdd,
        quantity: qty,
        total: lineTotal,
        customPrice: unitPrice
      }
    ];

    onUpdateCart(updatedCart);

    const qtyLabel = productToAdd.unitType === 'un'
      ? `${qty} un`
      : `${qty.toFixed(3).replace('.', ',')} kg`;
    onToast(`+ ${qtyLabel} ${productToAdd.name} adicionado ao comprovante!`, 'success');

    // Update simulated next platter weight for test mode (preserving 0.000 if explicitly zeroed)
    if (simulatedScaleWeight > 0) {
      const nextScaleKg = parseFloat((Math.random() * 1.2 + 0.3).toFixed(3));
      setSimulatedScaleWeight(nextScaleKg);
    }
  };

  // =========================================================================
  // CAMERA AI CONFIRMATION MODAL FLOW
  // =========================================================================
  const handleAiProductDetected = (product: Product, confidence: number) => {
    // Ignore new camera detections while confirmation modal (or any other modal) is already open
    if (
      aiConfirmationRef.current ||
      isProductSearchOpen ||
      isCheckoutOpen ||
      isCancelConfirmOpen ||
      isSettingsOpen ||
      isCustomerPickerOpen ||
      isQuickAddCustomerOpen ||
      completedReceipt
    ) {
      return;
    }

    setIsTopSearchDropdownOpen(false);
    openConfirmationModal(product, 'camera', confidence);
  };

  const handleSimulateAiRecognition = () => {
    if (aiConfirmationRef.current) return;
    if (activeProducts.length === 0) {
      onToast('Nenhum produto ativo cadastrado para simular reconhecimento.', 'info');
      return;
    }
    const randomProduct = activeProducts[Math.floor(Math.random() * activeProducts.length)];
    const randomConfidence = Math.floor(91 + Math.random() * 8); // 91% to 98%
    openConfirmationModal(randomProduct, 'simulation', randomConfidence);
  };

  const handleAiModalReadWeight = () => {
    const current = aiConfirmationRef.current;
    if (!current || current.isConfirmingFlash) return;
    if (current.product.unitType === 'un') return;

    const reading = isSerialConnected ? scaleStableWeight : simulatedScaleWeight;

    if (reading === null || isNaN(reading) || reading <= 0) {
      setAiConfirmation(prev =>
        prev
          ? {
              ...prev,
              highlightedTotal: null,
              statusMessage: 'Coloque o produto na balança e tente de novo',
              statusType: 'error'
            }
          : null
      );
      weightModalInputRef.current?.focus();
      return;
    }

    const formattedWeightStr = reading.toFixed(3).replace('.', ',');
    setAiConfirmation(prev =>
      prev
        ? {
            ...prev,
            weightInput: formattedWeightStr,
            statusMessage: null,
            statusType: null
          }
        : null
    );
    weightModalInputRef.current?.focus();
  };

  const adjustAiUnitQuantity = (delta: number) => {
    setAiConfirmation(prev => {
      if (!prev || prev.isConfirmingFlash || prev.product.unitType !== 'un') return prev;
      const currentNum = parseInt(prev.unitQtyInput, 10) || 1;
      const nextQty = Math.max(1, currentNum + delta);
      return {
        ...prev,
        unitQtyInput: String(nextQty),
        statusMessage: null,
        statusType: null
      };
    });
  };

  const handleConfirmAiModal = () => {
    const current = aiConfirmationRef.current;
    if (!current || current.isConfirmingFlash) return;

    const { product, weightInput, unitQtyInput } = current;

    // Unit-based products: add directly without asking for scale/F10
    if (product.unitType === 'un') {
      const parsedQty = parseInt(unitQtyInput, 10);
      if (isNaN(parsedQty) || parsedQty <= 0) {
        setAiConfirmation(prev =>
          prev
            ? {
                ...prev,
                statusMessage: 'Informe uma quantidade válida',
                statusType: 'warning'
              }
            : null
        );
        unitQtyModalInputRef.current?.focus();
        return;
      }

      const unitPrice = product.averageUnitPrice;
      commitItemToCart(product, parsedQty, unitPrice);
      aiModalClosedAtRef.current = Date.now();
      setAiConfirmation(null);
      setRearmToken(t => t + 1);
      return;
    }

    // Weight-based products: allow manual typed weight or F10 scale reading
    const parsedWeight = parseWeightInput(weightInput);
    if (parsedWeight <= 0) {
      setAiConfirmation(prev =>
        prev
          ? {
              ...prev,
              statusMessage: 'Informe o peso ou aperte F10',
              statusType: 'warning'
            }
          : null
      );
      weightModalInputRef.current?.focus();
      return;
    }

    const roundedWeight = parseFloat(parsedWeight.toFixed(3));
    const unitPrice = product.pricePerKg;
    const calculatedTotal = parseFloat((roundedWeight * unitPrice).toFixed(2));

    setAiConfirmation(prev =>
      prev
        ? {
            ...prev,
            highlightedTotal: calculatedTotal,
            statusMessage: null,
            statusType: null,
            isConfirmingFlash: true
          }
        : null
    );

    if (confirmFlashTimerRef.current) {
      clearTimeout(confirmFlashTimerRef.current);
    }

    confirmFlashTimerRef.current = setTimeout(() => {
      commitItemToCart(product, roundedWeight, unitPrice);
      aiModalClosedAtRef.current = Date.now();
      setAiConfirmation(null);
      setRearmToken(t => t + 1);
      confirmFlashTimerRef.current = null;
    }, 550);
  };

  const handleCancelAiConfirmation = () => {
    if (confirmFlashTimerRef.current) {
      clearTimeout(confirmFlashTimerRef.current);
      confirmFlashTimerRef.current = null;
    }
    aiModalClosedAtRef.current = Date.now();
    setAiConfirmation(null);
    setRearmToken(t => t + 1);
  };

  // Remove individual item from cart
  const handleRemoveItem = (id: string) => {
    const updated = cart.filter(item => item.id !== id);
    onUpdateCart(updated);
    onToast('Item removido do comprovante.', 'info');
  };

  // Cart total calculations
  const cartSubtotal = cart.reduce((acc, item) => acc + item.total, 0);
  const discountAmount = parseFloat((cartSubtotal * discountPercent / 100).toFixed(2));
  const cartTotal = Math.max(0, cartSubtotal - discountAmount);

  // Trigger Cancel sale with confirmation
  const handleCancelClick = () => {
    if (cart.length === 0) {
      onToast('Não há itens no comprovante para cancelar.', 'info');
      return;
    }
    setIsCancelConfirmOpen(true);
  };

  const handleConfirmCancel = () => {
    onUpdateCart([]);
    setDiscountPercent(0);
    setIsCancelConfirmOpen(false);
    onToast('Venda cancelada e lista de itens limpa.', 'info');
  };

  // Finalize sale checkout modal
  const handleOpenFinalize = () => {
    if (cart.length === 0) {
      onToast('Adicione pelo menos um item para finalizar a venda!', 'info');
      return;
    }
    setPaymentMethod('dinheiro');
    setCashReceived('');
    setIsCheckoutOpen(true);
  };

  // Confirm payment & produce simple non-fiscal receipt
  const handleConfirmPayment = () => {
    const cashNum = parseFloat(cashReceived.replace(',', '.')) || 0;
    if (paymentMethod === 'dinheiro' && cashNum < cartTotal) {
      onToast('O valor recebido é menor que o total da venda!', 'info');
      return;
    }

    if (paymentMethod === 'conta_receber' && !selectedCustomer) {
      onToast('Escolha o cliente (F7) para vender em conta a receber.', 'info');
      setIsCustomerPickerOpen(true);
      return;
    }

    const change = paymentMethod === 'dinheiro' ? Math.max(0, cashNum - cartTotal) : 0;

    const addr = selectedCustomer?.address;
    const customerAddressText = addr
      ? [
          [addr.street, addr.number].filter(Boolean).join(', ') + (addr.complement ? ` ${addr.complement}` : ''),
          addr.neighborhood,
          [addr.city, addr.state].filter(Boolean).join('/')
        ]
          .map((part) => part.trim())
          .filter(Boolean)
          .join(' - ')
      : '';

    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    const isoDate = now.toISOString().split('T')[0];
    const saleId = `PIMP-${Math.floor(100000 + Math.random() * 900000)}`;

    const saleItems = cart.map(item => {
      const unitPrice = item.customPrice !== undefined
        ? item.customPrice
        : (item.product.unitType === 'un' ? item.product.averageUnitPrice : item.product.pricePerKg);
      return {
        productId: item.product.id,
        ...(item.product.code ? { productCode: item.product.code } : {}),
        productName: item.product.name,
        quantity: item.quantity,
        unitType: item.product.unitType,
        unitPrice,
        total: item.total
      };
    });

    const purchaseRecord: CustomerPurchase = {
      id: `pur-${Date.now()}`,
      saleId,
      date: isoDate,
      timestamp: formattedDate,
      subtotal: cartSubtotal,
      discount: discountAmount,
      total: cartTotal,
      paymentMethod,
      items: saleItems
    };

    const completedSale: CompletedSale = {
      id: `sale-${Date.now()}`,
      saleId,
      date: isoDate,
      timestamp: formattedDate,
      items: saleItems,
      subtotal: cartSubtotal,
      discount: discountAmount,
      total: cartTotal,
      paymentMethod,
      cashReceived: paymentMethod === 'dinheiro' ? cashNum : undefined,
      change: paymentMethod === 'dinheiro' ? change : undefined,
      customerId: selectedCustomerId,
      customerName: selectedCustomer?.name,
      ...(customerAddressText ? { customerAddress: customerAddressText } : {}),
      operatorName: 'Carlos Oliveira',
      status: 'concluida'
    };

    onCompleteSale(completedSale, selectedCustomerId, purchaseRecord);
    if (selectedCustomer) {
      onToast(`Compra salva no histórico de ${selectedCustomer.name}!`, 'success');
    }
    onUpdateCart([]);
    setIsCheckoutOpen(false);
    setDiscountPercent(0);
    setSelectedCustomerId(null);
    receiptOpenedAtRef.current = Date.now();
    setCompletedReceipt(completedSale);
  };

  const handleQuickSaveCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCustName.trim() || !quickCustPhone.trim()) {
      onToast('Preencha nome e telefone do cliente.', 'info');
      return;
    }
    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      name: quickCustName.trim(),
      phone: quickCustPhone.trim(),
      address: {
        street: quickCustStreet.trim() || 'Não informado',
        number: quickCustNumber.trim() || 'S/N',
        neighborhood: quickCustNeighborhood.trim() || 'Não informado',
        city: quickCustCity.trim() || 'São Paulo',
        state: 'SP'
      },
      createdAt: new Date().toISOString().split('T')[0],
      purchases: []
    };
    onSaveCustomer(newCustomer);
    setSelectedCustomerId(newCustomer.id);
    setIsQuickAddCustomerOpen(false);
    setIsCustomerPickerOpen(false);
    setQuickCustName('');
    setQuickCustPhone('');
    setQuickCustStreet('');
    setQuickCustNumber('');
    setQuickCustNeighborhood('');
    onToast(`Cliente "${newCustomer.name}" cadastrado e vinculado à venda!`, 'success');
  };

  // Filtered products for "Trocar produto" modal (searches by code, normalized name, barcode, and SKU)
  const filteredProducts = useMemo(() => {
    if (!productSearchQuery.trim()) return activeProducts;
    const trimmed = productSearchQuery.trim();
    const q = trimmed.toLowerCase();
    const normQ = normalizeText(trimmed);
    return activeProducts.filter(p =>
      doesProductMatchExactCode(p, trimmed) ||
      (p.code && p.code.toLowerCase().includes(q)) ||
      (p.barcode && p.barcode.toLowerCase().includes(q)) ||
      normalizeText(p.name).includes(normQ) ||
      p.sku.toLowerCase().includes(q)
    );
  }, [activeProducts, productSearchQuery]);

  // =========================================================================
  // KEYBOARD ACCESSIBILITY (F2/F3: BUSCA, F10: LER PESO, AI MODAL KEYS)
  // =========================================================================
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInput =
        activeEl?.tagName === 'INPUT' ||
        activeEl?.tagName === 'TEXTAREA' ||
        activeEl?.tagName === 'SELECT' ||
        (activeEl instanceof HTMLElement && activeEl.isContentEditable);

      // Highest priority: "Trocar produto" Modal
      if (isProductSearchOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setIsProductSearchOpen(false);
        } else if (e.key === 'F10') {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      // Confirmation Modal — Keyboard-only workflow (F10, Enter, Esc, +/-)
      if (aiConfirmation) {
        if (e.key === 'F10') {
          e.preventDefault();
          e.stopPropagation();
          if (aiConfirmation.product.unitType !== 'un') {
            handleAiModalReadWeight();
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          handleCancelAiConfirmation();
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (Date.now() - aiModalOpenedAtRef.current < 300) {
            return;
          }
          handleConfirmAiModal();
          return;
        }
        if (e.key === 'F2') {
          e.preventDefault();
          e.stopPropagation();
          manualSearchOpenedAtRef.current = Date.now();
          setProductSearchQuery('');
          setManualSearchActiveIdx(0);
          setIsProductSearchOpen(true);
          return;
        }
        if (aiConfirmation.product.unitType === 'un') {
          if (e.key === '+' || e.key === '=' || e.key === 'ArrowUp') {
            e.preventDefault();
            e.stopPropagation();
            adjustAiUnitQuantity(1);
            return;
          }
          if (e.key === '-' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            adjustAiUnitQuantity(-1);
            return;
          }
        }
        return;
      }

      // Venda finalizada (comprovante): Enter (ou F8 / P) = imprimir, Esc = nova venda
      if (completedReceipt && !isCustomerPickerOpen && !isQuickAddCustomerOpen) {
        if (
          e.key === 'Enter' ||
          e.key === 'F8' ||
          ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey && !e.altKey)
        ) {
          e.preventDefault();
          e.stopPropagation();
          // O Enter que confirmou o pagamento não pode imprimir sozinho
          if (e.repeat || Date.now() - receiptOpenedAtRef.current < 600) return;
          window.print();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setCompletedReceipt(null);
          return;
        }
      }

      // Pagamento: F1 Dinheiro, F2 Pix, F3 Débito, F4 Crédito, F7 Cliente
      if (isCheckoutOpen && !isCancelConfirmOpen && !isCustomerPickerOpen && !isQuickAddCustomerOpen) {
        const metodos: Record<string, PaymentMethodType> = {
          F1: 'dinheiro',
          F2: 'pix',
          F3: 'debito',
          F4: 'credito',
          F6: 'conta_receber'
        };
        if (metodos[e.key]) {
          e.preventDefault();
          e.stopPropagation();
          setPaymentMethod(metodos[e.key]);
          if (metodos[e.key] === 'conta_receber' && !selectedCustomer) {
            setIsCustomerPickerOpen(true);
          }
          return;
        }
        if (e.key === 'F7') {
          e.preventDefault();
          e.stopPropagation();
          setIsCustomerPickerOpen(true);
          return;
        }
      }

      // F7 na tela principal -> escolher cliente
      if (
        e.key === 'F7' &&
        !isCheckoutOpen &&
        !isCancelConfirmOpen &&
        !isSettingsOpen &&
        !completedReceipt &&
        !isCustomerPickerOpen &&
        !isQuickAddCustomerOpen
      ) {
        e.preventDefault();
        e.stopPropagation();
        setIsCustomerPickerOpen(true);
        return;
      }

      // F2 or F3 on main screen -> focus unified search input
      if (
        (e.key === 'F2' || e.key === 'F3') &&
        !isCheckoutOpen &&
        !isCancelConfirmOpen &&
        !isSettingsOpen &&
        !completedReceipt &&
        !isCustomerPickerOpen &&
        !isQuickAddCustomerOpen
      ) {
        e.preventDefault();
        e.stopPropagation();
        topSearchInputRef.current?.focus();
        topSearchInputRef.current?.select();
        setIsTopSearchDropdownOpen(true);
        return;
      }

      if (
        e.key === 'F6' &&
        !isCheckoutOpen &&
        !isCancelConfirmOpen &&
        !isSettingsOpen &&
        !completedReceipt &&
        !isCustomerPickerOpen &&
        !isQuickAddCustomerOpen
      ) {
        e.preventDefault();
        e.stopPropagation();
        webcamFeedRef.current?.resetRecognition();
        return;
      }

      if (e.key === 'Escape') {
        if (isQuickAddCustomerOpen) setIsQuickAddCustomerOpen(false);
        else if (isCustomerPickerOpen) setIsCustomerPickerOpen(false);
        else if (isCancelConfirmOpen) setIsCancelConfirmOpen(false);
        else if (isCheckoutOpen) setIsCheckoutOpen(false);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (completedReceipt) setCompletedReceipt(null);
        else if (isTopSearchDropdownOpen) {
          setIsTopSearchDropdownOpen(false);
          topSearchInputRef.current?.blur();
        }
        return;
      }

      // Enter shortcuts for open dialogs or quick-opening camera #1 suggestion
      if (e.key === 'Enter') {
        if (isQuickAddCustomerOpen || isCustomerPickerOpen) return;
        if (isCancelConfirmOpen) {
          e.preventDefault();
          handleConfirmCancel();
        } else if (isCheckoutOpen) {
          e.preventDefault();
          handleConfirmPayment();
        } else if (
          !isInput &&
          !isSettingsOpen &&
          !completedReceipt &&
          topSearchQuery.trim() === ''
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (Date.now() - aiModalClosedAtRef.current < 500) {
            return;
          }
          webcamFeedRef.current?.triggerEnterQuickOpen();
        }
        return;
      }

      // Checkout payment method shortcuts (1 to 4)
      if (isCheckoutOpen && !isInput && !isCustomerPickerOpen && !isQuickAddCustomerOpen) {
        if (e.key === '1') setPaymentMethod('dinheiro');
        if (e.key === '2') setPaymentMethod('pix');
        if (e.key === '3') setPaymentMethod('debito');
        if (e.key === '4') setPaymentMethod('credito');
        if (e.key === '5') {
          setPaymentMethod('conta_receber');
          if (!selectedCustomer) setIsCustomerPickerOpen(true);
        }
        return;
      }

      // Main screen shortcuts & type-anywhere-to-search (when no field is focused and no dialog is open)
      if (!isInput && !isCheckoutOpen && !isCancelConfirmOpen && !isSettingsOpen && !completedReceipt && !isCustomerPickerOpen && !isQuickAddCustomerOpen) {
        if (e.key === 'F12' || e.key === '+') {
          e.preventDefault();
          handleOpenFinalize();
        } else if (e.key === 'Delete') {
          e.preventDefault();
          handleCancelClick();
        } else if (
          !e.ctrlKey &&
          !e.metaKey &&
          !e.altKey &&
          e.key.length === 1 &&
          /^[\p{L}\p{N}]$/u.test(e.key)
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (searchBlurTimerRef.current) {
            clearTimeout(searchBlurTimerRef.current);
            searchBlurTimerRef.current = null;
          }
          const nextVal = `${topSearchQueryRef.current}${e.key}`;
          topSearchQueryRef.current = nextVal;
          const input = topSearchInputRef.current;
          if (input) {
            input.focus();
            input.value = nextVal;
            input.setSelectionRange(nextVal.length, nextVal.length);
          }
          setTopSearchQuery(nextVal);
          setIsTopSearchDropdownOpen(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    aiConfirmation,
    isProductSearchOpen,
    isCancelConfirmOpen,
    isCheckoutOpen,
    isSettingsOpen,
    isCustomerPickerOpen,
    isQuickAddCustomerOpen,
    isTopSearchDropdownOpen,
    completedReceipt,
    selectedCustomerId,
    selectedCustomer,
    cart,
    cashReceived,
    paymentMethod,
    cartTotal,
    isSerialConnected,
    scaleStableWeight,
    simulatedScaleWeight,
    activeProducts,
    topSearchQuery
  ]);

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden bg-slate-50 relative p-3 md:p-4 gap-3 select-none font-sans text-slate-800">
      
      {/* ========================================================================= */}
      {/* TOP UTILITY BAR: BALANÇA & BUSCA UNIFICADA POR CÓDIGO OU NOME             */}
      {/* ========================================================================= */}
      <div className="shrink-0 ml-14 flex flex-wrap items-center justify-between gap-3 bg-white px-3.5 py-2 rounded-2xl border border-emerald-100/80 shadow-sm relative z-30">
        
        {/* Left: Scale Status & Online/Offline Cloud Indicator */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {isSerialConnected ? (
            <div className="flex items-center gap-2 bg-emerald-50 text-emerald-800 px-3 py-1.5 rounded-xl text-xs font-bold border border-emerald-300 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse"></span>
              <span>Balança Serial ({serialBaudRate} bps)</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 bg-amber-50 text-amber-900 px-3 py-1.5 rounded-xl text-xs font-bold border border-amber-300 whitespace-nowrap">
              <span className="w-2 h-2 rounded-full bg-amber-500"></span>
              <span>Balança (Modo Simulado)</span>
            </div>
          )}

          {/* Discreet Online / Offline Sync Pill */}
          <div
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border whitespace-nowrap ${
              isOnline
                ? 'bg-emerald-50/70 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-900 border-amber-300'
            }`}
            title={
              isOnline
                ? 'Conectado ao Firebase Firestore (sincronização automática ativa)'
                : 'Modo offline ativo: vendas e cadastros salvos no computador e enviados quando a internet voltar'
            }
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isOnline ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'
              }`}
            />
            <span>
              {isOnline
                ? hasPendingSync
                  ? 'Online (sincronizando)'
                  : 'Online'
                : 'Sem internet (salvando no computador)'}
            </span>
          </div>
        </div>

        {/* Center-Right: Single Wide Search Field (Code or Name, Barcode compatible) + Settings */}
        <div className="flex items-center gap-2.5 flex-1 justify-end min-w-[240px]">
          <form onSubmit={handleTopSearchSubmit} className="relative flex-1 max-w-2xl">
            <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-700 text-[20px] pointer-events-none">
              search
            </span>
            <input
              ref={topSearchInputRef}
              type="text"
              value={topSearchQuery}
              onFocus={() => {
                if (searchBlurTimerRef.current) {
                  clearTimeout(searchBlurTimerRef.current);
                  searchBlurTimerRef.current = null;
                }
                setIsTopSearchDropdownOpen(true);
              }}
              onBlur={() => {
                // Allow click/tap on suggestion or receipt code button before hiding
                if (searchBlurTimerRef.current) {
                  clearTimeout(searchBlurTimerRef.current);
                }
                searchBlurTimerRef.current = setTimeout(() => {
                  setIsTopSearchDropdownOpen(false);
                  searchBlurTimerRef.current = null;
                }, 150);
              }}
              onChange={(e) => {
                const val = e.target.value;
                topSearchQueryRef.current = val;
                setTopSearchQuery(val);
                setIsTopSearchDropdownOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  if (topSearchSuggestions.length > 0) {
                    e.preventDefault();
                    setIsTopSearchDropdownOpen(true);
                    setActiveSuggestionIdx((prev) =>
                      Math.min(topSearchSuggestions.length - 1, prev + 1)
                    );
                  }
                } else if (e.key === 'ArrowUp') {
                  if (topSearchSuggestions.length > 0) {
                    e.preventDefault();
                    setIsTopSearchDropdownOpen(true);
                    setActiveSuggestionIdx((prev) => Math.max(0, prev - 1));
                  }
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setIsTopSearchDropdownOpen(false);
                  topSearchInputRef.current?.blur();
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  handleTopSearchSubmit();
                }
              }}
              placeholder="Buscar por código ou nome (F2)"
              aria-label="Buscar por código ou nome (F2)"
              className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-300 focus:border-emerald-600 focus:bg-white rounded-xl text-sm md:text-base font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-semibold outline-none transition-colors shadow-inner"
            />
            {topSearchQuery && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  topSearchQueryRef.current = '';
                  setTopSearchQuery('');
                  topSearchInputRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg hover:bg-slate-200 text-slate-400 hover:text-slate-700 flex items-center justify-center cursor-pointer"
                aria-label="Limpar busca"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}

            {/* Live Autocomplete Suggestions Dropdown */}
            {isTopSearchDropdownOpen && topSearchQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-1.5 bg-white rounded-2xl shadow-2xl border border-slate-200 max-h-80 overflow-y-auto discrete-scrollbar z-50 p-1.5 space-y-0.5">
                {topSearchSuggestions.length > 0 ? (
                  topSearchSuggestions.map((prod, idx) => {
                    const isActive = idx === activeSuggestionIdx;
                    const prodPrice =
                      prod.unitType === 'un' ? prod.averageUnitPrice : prod.pricePerKg;
                    return (
                      <button
                        key={prod.id}
                        ref={(el) => {
                          suggestionItemRefs.current[idx] = el;
                        }}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleSelectFromTopSearch(prod);
                        }}
                        onMouseEnter={() => setActiveSuggestionIdx(idx)}
                        className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-all cursor-pointer ${
                          isActive
                            ? 'bg-emerald-100 text-emerald-950 ring-2 ring-inset ring-emerald-500 shadow-xs'
                            : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <span
                            className={`px-2.5 py-1 rounded-lg font-mono font-black text-xs md:text-sm shrink-0 min-w-[64px] text-center border tracking-wide ${
                              isActive
                                ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                                : 'bg-emerald-50 text-emerald-900 border-emerald-300'
                            }`}
                          >
                            #{prod.code || '---'}
                          </span>
                          <span className="font-bold text-sm md:text-base truncate">
                            {prod.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-bold text-xs md:text-sm text-emerald-800 tabular-nums">
                            R$ {prodPrice.toFixed(2).replace('.', ',')} / {prod.unitType}
                          </span>
                          {isActive && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-700 text-white text-[10px] font-black uppercase tracking-wider">
                              Enter
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })
                ) : (
                  <div className="px-4 py-4 text-center text-sm text-slate-400 font-medium">
                    Nenhum produto encontrado para &ldquo;{topSearchQuery.trim()}&rdquo;.
                  </div>
                )}
              </div>
            )}
          </form>

          {/* Discreet Settings trigger for scale calibration & AI settings */}
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="text-slate-600 hover:text-emerald-700 hover:bg-emerald-50 p-2 rounded-xl text-sm font-bold flex items-center justify-center transition-colors cursor-pointer border border-transparent hover:border-emerald-200 shrink-0"
            title="Configurações: Balança, IA e Testes"
          >
            <span className="material-symbols-outlined text-[20px]">tune</span>
          </button>
        </div>

      </div>

      {/* Main 2-Column Responsive Layout — Narrow Camera Column + Wide Comprovante Column */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 md:gap-4 overflow-hidden">
        
        {/* ========================================================================= */}
        {/* LEFT COLUMN: SMALL CAMERA SQUARE AT TOP + BLANK WHITE SPACE BELOW         */}
        {/* ========================================================================= */}
        <section className="shrink-0 lg:w-[270px] xl:w-[290px] flex flex-col bg-white rounded-2xl p-2.5 md:p-3 shadow-sm border border-emerald-100/70 overflow-hidden min-h-0">
          <div className="w-[210px] sm:w-[230px] lg:w-full mx-auto shrink-0">
            <WebcamFeed
              ref={webcamFeedRef}
              activeProducts={activeProducts}
              modelUrl={tmModelUrl}
              minConfidencePercent={tmMinConfidence}
              confirmationSeconds={tmConfirmSeconds}
              minLeadMarginPoints={tmMinLeadMargin}
              rearmToken={rearmToken}
              lastAddedProductId={cart.length > 0 ? cart[cart.length - 1].product.id : null}
              lastAddedCartItemKey={cart.length > 0 ? cart[cart.length - 1].id : null}
              isRecognitionPaused={Boolean(
                aiConfirmation ||
                  isProductSearchOpen ||
                  isCheckoutOpen ||
                  isCancelConfirmOpen ||
                  isSettingsOpen ||
                  isCustomerPickerOpen ||
                  isQuickAddCustomerOpen ||
                  completedReceipt
              )}
              recognizedProductName={aiConfirmation?.product.name ?? null}
              recognizedConfidence={aiConfirmation?.confidence ?? null}
              onProductRecognized={handleAiProductDetected}
              onEnterFallbackOpenSearch={() => {
                manualSearchOpenedAtRef.current = Date.now();
                setProductSearchQuery('');
                setManualSearchActiveIdx(0);
                setIsProductSearchOpen(true);
              }}
              onSimulateRecognition={handleSimulateAiRecognition}
            />
          </div>

          {/* Intentionally left blank below the camera */}
          <div className="hidden lg:block flex-1" aria-hidden="true" />
        </section>

        {/* ========================================================================= */}
        {/* RIGHT COLUMN: WIDER 3-PART COMPROVANTE DE VENDA                           */}
        {/* ========================================================================= */}
        <section className="flex-1 min-w-0 flex flex-col bg-white rounded-2xl p-3.5 md:p-5 shadow-sm border border-emerald-100/70 overflow-hidden min-h-0 gap-3">
          
          {/* PART 1 (TOP FIXED): Title & Item Count */}
          <div className="border-b border-slate-200 pb-2.5 shrink-0 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="material-symbols-outlined text-[26px] text-emerald-600">receipt_long</span>
              <h2 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight uppercase">
                Comprovante de venda
              </h2>
            </div>
            
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsCustomerPickerOpen(true)}
                className={`px-3 py-1.5 rounded-full text-xs md:text-sm font-bold flex items-center gap-1.5 cursor-pointer transition-colors border ${
                  selectedCustomer
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
                title="Selecionar cliente para salvar esta compra no histórico"
              >
                <span className="material-symbols-outlined text-[16px]">person</span>
                <span className="max-w-[160px] truncate">
                  {selectedCustomer ? selectedCustomer.name : 'Vincular cliente'} (F7)
                </span>
              </button>

              <span className="bg-emerald-100 text-emerald-800 text-sm md:text-base font-bold px-3.5 py-1 rounded-full tabular-nums">
                {cart.length} {cart.length === 1 ? 'item' : 'itens'}
              </span>
            </div>
          </div>

          {/* PART 2 (MIDDLE SCROLLABLE ONLY): List of Items */}
          <div
            ref={cartListRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain discrete-scrollbar pr-1.5 space-y-2 py-1"
          >
            {cart.length === 0 ? (
              <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-slate-400 p-4 select-none">
                <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-2.5">
                  <span className="material-symbols-outlined text-[32px]">shopping_basket</span>
                </div>
                <p className="text-lg md:text-xl font-bold text-slate-600 mb-1">
                  Nenhum item adicionado ainda
                </p>
                <p className="text-sm text-slate-400 text-center max-w-md">
                  Posicione o produto diante da câmera ou busque por código/nome (<strong className="text-emerald-700 font-black">F2</strong>).
                </p>
              </div>
            ) : (
              cart.map((item, index) => {
                const unitPrice = item.customPrice !== undefined 
                  ? item.customPrice 
                  : (item.product.unitType === 'un' ? item.product.averageUnitPrice : item.product.pricePerKg);
                
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-2.5 md:p-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-slate-200/90 transition-colors"
                  >
                    {/* Item Number & Product Name */}
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 font-mono tabular-nums font-black text-sm flex items-center justify-center shrink-0">
                        {index + 1}
                      </span>
                      
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-2">
                          <h3 className="text-base md:text-lg font-bold text-slate-900 truncate tracking-tight">
                            {item.product.name}
                          </h3>
                          {item.product.code && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                              }}
                              onClick={() => handleReceiptCodeClick(item.product.code!)}
                              title={`Clique para buscar o código #${item.product.code} e vender de novo`}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-600 text-emerald-800 hover:text-white border border-emerald-300/90 font-mono font-black text-xs transition-all cursor-pointer shrink-0 shadow-xs active:scale-95"
                            >
                              #{item.product.code}
                            </button>
                          )}
                        </div>
                        <p className="text-xs md:text-sm font-medium text-slate-600 font-mono tabular-nums">
                          {item.product.unitType === 'un'
                            ? `${item.quantity} un × R$ ${unitPrice.toFixed(2).replace('.', ',')}`
                            : `${item.quantity.toFixed(3).replace('.', ',')} kg × R$ ${unitPrice.toFixed(2).replace('.', ',')} / kg`}
                        </p>
                      </div>
                    </div>

                    {/* Subtotal & Remove Button */}
                    <div className="flex items-center gap-3 shrink-0 pl-3">
                      <span className="text-lg md:text-2xl font-black font-mono tabular-nums text-slate-900">
                        R$ {item.total.toFixed(2).replace('.', ',')}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.id)}
                        className="w-9 h-9 rounded-xl bg-slate-200/70 hover:bg-rose-100 text-slate-500 hover:text-rose-600 flex items-center justify-center transition-colors cursor-pointer border-0 outline-none"
                        title="Remover item da compra"
                      >
                        <span className="material-symbols-outlined text-[18px]">delete</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* PART 3 (BOTTOM FIXED): TOTAL A PAGAR + Cancelar venda / Finalizar venda */}
          <div className="shrink-0 pt-2 border-t border-slate-200 space-y-2.5">
            {/* TOTAL A PAGAR */}
            <div className="bg-gradient-to-r from-emerald-600 via-emerald-650 to-emerald-700 text-white rounded-2xl p-3.5 md:p-4 shadow-md flex items-center justify-between">
              <div>
                <span className="text-lg md:text-xl font-black tracking-wider uppercase text-emerald-100 block">
                  TOTAL A PAGAR
                </span>
                <span className="text-xs text-emerald-200">
                  {cart.length} {cart.length === 1 ? 'item registrado' : 'itens registrados'}
                </span>
              </div>

              <div className="text-right">
                <span className="text-3xl sm:text-4xl md:text-5xl lg:text-6xl font-black font-mono tabular-nums tracking-tight text-white drop-shadow-sm block leading-none">
                  R$ {cartTotal.toFixed(2).replace('.', ',')}
                </span>
              </div>
            </div>

            {/* Action Buttons: Cancelar venda & Finalizar venda */}
            <div className="grid grid-cols-2 gap-3 md:gap-4">
              <button
                type="button"
                onClick={handleCancelClick}
                className={`py-3.5 md:py-4 rounded-xl text-base md:text-xl font-black flex items-center justify-center gap-2 transition-all cursor-pointer uppercase select-none shadow-md ${
                  cart.length === 0
                    ? 'bg-rose-50 text-rose-300 border-2 border-rose-200 cursor-not-allowed opacity-60'
                    : 'bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white'
                }`}
                title="Cancelar venda (Delete)"
              >
                <span className="material-symbols-outlined text-[24px]">close</span>
                <span>Cancelar venda (Delete)</span>
              </button>

              <button
                type="button"
                onClick={handleOpenFinalize}
                className={`py-3.5 md:py-4 rounded-xl text-base md:text-xl font-black flex items-center justify-center gap-2 transition-all cursor-pointer uppercase select-none shadow-md ${
                  cart.length === 0
                    ? 'bg-emerald-50 text-emerald-300 border-2 border-emerald-200 cursor-not-allowed opacity-60'
                    : 'bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white'
                }`}
                title="Finalizar venda (F12)"
              >
                <span className="material-symbols-outlined text-[24px]">payments</span>
                <span>Finalizar venda (F12)</span>
              </button>
            </div>
          </div>

        </section>

      </div>

      {/* ========================================================================= */}
      {/* MODAL 0: CONFIRMAÇÃO DE PRODUTO RECONHECIDO PELA CÂMERA (TECLADO)         */}
      {/* ========================================================================= */}
      {aiConfirmation && (
        <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          {aiConfirmation.product.unitType === 'un' ? (
            /* UNIT-BASED PRODUCT CONFIRMATION (NO SCALE / NO F10) */
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ai-confirm-product-name"
              className="bg-white rounded-3xl shadow-2xl border-2 border-emerald-500/40 w-full max-w-2xl overflow-hidden flex flex-col"
            >
              {/* Top Bar with Product Price label ("Preço por unidade") and Trocar produto */}
              <div className="px-6 py-3.5 bg-emerald-700 text-white flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="material-symbols-outlined text-[24px] text-emerald-200">
                    {aiConfirmation.source === 'search' ? 'search' : 'center_focus_strong'}
                  </span>
                  <span className="text-base font-black uppercase tracking-wider">
                    {aiConfirmation.source === 'search' ? 'Confirmar Produto' : 'Produto Reconhecido'}
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  {aiConfirmation.confidence !== null && (
                    <span className="bg-emerald-900/60 border border-emerald-400/40 text-emerald-100 font-mono tabular-nums font-black text-sm md:text-base px-3 py-1 rounded-xl">
                      {aiConfirmation.confidence}% de certeza
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setProductSearchQuery('');
                      setIsProductSearchOpen(true);
                    }}
                    className="bg-white hover:bg-emerald-50 text-emerald-900 font-black text-xs md:text-sm px-3.5 py-1.5 rounded-xl shadow-sm flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
                    <span>Trocar produto</span>
                  </button>
                </div>
              </div>

              <div className="p-6 md:p-7 space-y-5 bg-slate-50">
                {/* 1. Nome do produto & Preço por unidade */}
                <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    {aiConfirmation.product.code && (
                      <span className="inline-block bg-emerald-100 text-emerald-900 border border-emerald-300 font-mono font-black text-sm md:text-base px-3 py-0.5 rounded-lg">
                        Cód. {aiConfirmation.product.code}
                      </span>
                    )}
                    <h3
                      id="ai-confirm-product-name"
                      className="text-3xl sm:text-4xl font-black text-slate-900 tracking-tight leading-tight break-words"
                    >
                      {aiConfirmation.product.name}
                    </h3>
                  </div>

                  <div className="shrink-0 bg-slate-100 border border-slate-200 rounded-2xl px-4 py-3 text-left sm:text-right">
                    <span className="block text-xs font-black uppercase tracking-wider text-slate-500 mb-0.5">
                      Preço por unidade
                    </span>
                    <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums text-emerald-800">
                      R$ {aiConfirmation.product.averageUnitPrice.toFixed(2).replace('.', ',')}
                    </span>
                  </div>
                </div>

                {/* 2. QUANTIDADE & 3. VALOR */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white rounded-2xl p-5 border-2 border-emerald-500/40 shadow-sm flex flex-col justify-between gap-3">
                    <span className="text-sm font-black uppercase tracking-wider text-slate-500">
                      QUANTIDADE
                    </span>

                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          adjustAiUnitQuantity(-1);
                        }}
                        disabled={(parseInt(aiConfirmation.unitQtyInput, 10) || 1) <= 1}
                        className="w-14 h-14 rounded-2xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-900 text-3xl font-black flex items-center justify-center cursor-pointer transition-colors border border-slate-300"
                        aria-label="Diminuir quantidade"
                      >
                        −
                      </button>

                      <div className="flex items-baseline justify-center gap-1.5">
                        <input
                          ref={unitQtyModalInputRef}
                          type="text"
                          inputMode="numeric"
                          value={aiConfirmation.unitQtyInput}
                          onChange={(e) => {
                            const digitsOnly = e.target.value.replace(/\D/g, '');
                            setAiConfirmation(prev =>
                              prev
                                ? {
                                    ...prev,
                                    unitQtyInput: digitsOnly,
                                    statusMessage: null,
                                    statusType: null
                                  }
                                : null
                            );
                          }}
                          className="w-20 text-center text-4xl sm:text-5xl font-black font-mono tabular-nums text-slate-900 bg-slate-50 rounded-xl border-2 border-emerald-300 focus:border-emerald-600 focus:bg-white outline-none py-1"
                          aria-label="Quantidade do cliente"
                        />
                        <span className="text-xl sm:text-2xl font-black text-slate-500 font-mono">
                          un
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          adjustAiUnitQuantity(1);
                        }}
                        className="w-14 h-14 rounded-2xl bg-emerald-100 hover:bg-emerald-200 text-emerald-900 text-3xl font-black flex items-center justify-center cursor-pointer transition-colors border border-emerald-300"
                        aria-label="Aumentar quantidade"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl p-5 border-2 border-slate-200 shadow-sm flex flex-col justify-between min-h-[146px]">
                    <span className="text-sm font-black uppercase tracking-wider text-slate-500">
                      VALOR DA QUANTIDADE
                    </span>
                    <div className="flex items-baseline gap-2 pt-2">
                      <span className="text-4xl sm:text-5xl font-black font-mono tabular-nums text-emerald-800 leading-none">
                        R${' '}
                        {(
                          Math.max(0, parseInt(aiConfirmation.unitQtyInput, 10) || 0) *
                          aiConfirmation.product.averageUnitPrice
                        )
                          .toFixed(2)
                          .replace('.', ',')}
                      </span>
                    </div>
                  </div>
                </div>

                {aiConfirmation.statusMessage && (
                  <div className="rounded-2xl px-5 py-3 border-2 bg-amber-100 border-amber-400 text-amber-950 flex items-center gap-3">
                    <span className="material-symbols-outlined text-[24px] shrink-0">warning</span>
                    <span className="text-lg font-black">{aiConfirmation.statusMessage}</span>
                  </div>
                )}

                {/* 4. Botões Confirmar (Enter) e Cancelar (Esc) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <button
                    type="button"
                    onClick={handleCancelAiConfirmation}
                    className="w-full py-4 px-5 rounded-2xl bg-white hover:bg-rose-50 active:scale-[0.99] text-rose-700 border-2 border-rose-300 text-lg md:text-xl font-black uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm"
                  >
                    <span>Cancelar (Esc)</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleConfirmAiModal}
                    className="w-full py-4 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 active:scale-[0.99] text-white text-lg md:text-xl font-black uppercase tracking-wide flex items-center justify-center gap-2 cursor-pointer transition-all shadow-md"
                  >
                    <span>Confirmar (Enter)</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            /* WEIGHT-BASED PRODUCT CONFIRMATION (MANUAL EDITABLE WEIGHT OR SCALE F10) */
            (() => {
              const liveWeight = parseWeightInput(aiConfirmation.weightInput);
              const liveTotal =
                liveWeight > 0
                  ? parseFloat((liveWeight * aiConfirmation.product.pricePerKg).toFixed(2))
                  : null;
              const displayedTotal = aiConfirmation.highlightedTotal ?? liveTotal;

              return (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="ai-confirm-product-name"
                  className="bg-white rounded-3xl shadow-2xl border-2 border-emerald-500/40 w-full max-w-3xl overflow-hidden flex flex-col"
                >
                  {/* Top Bar: Recognition Header + Trocar Produto */}
                  <div className="px-6 py-4 bg-emerald-700 text-white flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-[28px] text-emerald-200">
                        {aiConfirmation.source === 'search' ? 'search' : 'center_focus_strong'}
                      </span>
                      <span className="text-base md:text-lg font-black uppercase tracking-wider">
                        {aiConfirmation.source === 'search' ? 'Confirmar Produto' : 'Produto Reconhecido'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      {aiConfirmation.confidence !== null && (
                        <span className="bg-emerald-900/60 border border-emerald-400/40 text-emerald-100 font-mono tabular-nums font-black text-base md:text-lg px-3.5 py-1 rounded-xl">
                          {aiConfirmation.confidence}% de certeza
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.currentTarget.blur();
                          setProductSearchQuery('');
                          setIsProductSearchOpen(true);
                        }}
                        disabled={aiConfirmation.isConfirmingFlash}
                        className="bg-white hover:bg-emerald-50 text-emerald-900 font-black text-sm md:text-base px-4 py-2 rounded-xl shadow-sm flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
                      >
                        <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
                        <span>Trocar produto</span>
                      </button>
                    </div>
                  </div>

                  {/* Body: Large High-Visibility Product Info, Editable PESO and Live VALOR */}
                  <div className="p-6 md:p-7 space-y-5 bg-slate-50">
                    {/* Product Name, Code & Price per kg */}
                    <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <span className="bg-emerald-100 text-emerald-900 border border-emerald-300 font-mono font-black text-lg md:text-xl px-3.5 py-1 rounded-xl">
                            Cód. {aiConfirmation.product.code || '---'}
                          </span>
                          <span className="text-sm md:text-base font-bold text-slate-500 uppercase tracking-wide">
                            {aiConfirmation.product.category}
                          </span>
                        </div>

                        <h3
                          id="ai-confirm-product-name"
                          className="text-3xl sm:text-4xl md:text-5xl font-black text-slate-900 tracking-tight leading-tight break-words"
                        >
                          {aiConfirmation.product.name}
                        </h3>
                      </div>

                      <div className="shrink-0 bg-slate-100 border border-slate-200 rounded-2xl px-5 py-3.5 text-left md:text-right">
                        <span className="block text-xs md:text-sm font-black uppercase tracking-wider text-slate-500 mb-0.5">
                          Preço por kg
                        </span>
                        <span className="text-2xl sm:text-3xl md:text-4xl font-black font-mono tabular-nums text-emerald-800">
                          R$ {aiConfirmation.product.pricePerKg.toFixed(2).replace('.', ',')}
                        </span>
                      </div>
                    </div>

                    {/* Editable PESO + Live VALOR */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div
                        className={`rounded-2xl p-5 border-2 shadow-sm flex flex-col justify-between min-h-[148px] transition-colors ${
                          liveWeight > 0
                            ? 'bg-white border-emerald-500'
                            : aiConfirmation.statusType === 'error'
                              ? 'bg-rose-50 border-rose-400'
                              : 'bg-amber-50/60 border-amber-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-black uppercase tracking-wider text-slate-500">
                            PESO
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAiModalReadWeight()}
                            disabled={aiConfirmation.isConfirmingFlash}
                            className="px-2.5 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-black text-xs flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                            title="Ler peso da balança (F10)"
                          >
                            <span className="material-symbols-outlined text-[15px]">scale</span>
                            <span>F10 Balança</span>
                          </button>
                        </div>

                        <div className="flex items-baseline gap-2 pt-2">
                          <input
                            ref={weightModalInputRef}
                            type="text"
                            inputMode="decimal"
                            disabled={aiConfirmation.isConfirmingFlash}
                            value={aiConfirmation.weightInput}
                            onChange={(e) => {
                              const cleaned = sanitizeWeightChars(e.target.value);
                              setAiConfirmation(prev =>
                                prev
                                  ? {
                                      ...prev,
                                      weightInput: cleaned,
                                      statusMessage: null,
                                      statusType: null
                                    }
                                  : null
                              );
                            }}
                            placeholder="0,000"
                            aria-label="Peso em kg"
                            className="w-full min-w-0 text-4xl sm:text-5xl font-black font-mono tabular-nums text-slate-900 bg-transparent border-b-2 border-slate-300 focus:border-emerald-600 outline-none placeholder:text-slate-300 leading-none pb-1"
                          />
                          <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-700 shrink-0">
                            kg
                          </span>
                        </div>

                        <span className="text-xs font-bold text-slate-500 pt-1.5">
                          Digite o peso ou aperte F10
                        </span>
                      </div>

                      <div
                        className={`rounded-2xl p-5 border-2 shadow-sm flex flex-col justify-between min-h-[148px] transition-all ${
                          aiConfirmation.isConfirmingFlash && displayedTotal !== null
                            ? 'bg-emerald-600 border-emerald-700 text-white ring-4 ring-emerald-300 scale-[1.01]'
                            : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      >
                        <span
                          className={`text-sm font-black uppercase tracking-wider ${
                            aiConfirmation.isConfirmingFlash ? 'text-emerald-100' : 'text-slate-500'
                          }`}
                        >
                          VALOR
                        </span>

                        {displayedTotal !== null ? (
                          <div className="flex items-baseline gap-2 pt-2">
                            <span
                              className={`text-4xl sm:text-5xl font-black font-mono tabular-nums leading-none ${
                                aiConfirmation.isConfirmingFlash ? 'text-white' : 'text-emerald-800'
                              }`}
                            >
                              R$ {displayedTotal.toFixed(2).replace('.', ',')}
                            </span>
                          </div>
                        ) : (
                          <div className="min-h-[48px]" aria-label="Valor aguardando peso" />
                        )}
                      </div>
                    </div>

                    {/* Validation / Scale Error Notice */}
                    {aiConfirmation.statusMessage && (
                      <div
                        className={`rounded-2xl px-5 py-3.5 border-2 flex items-center gap-3 ${
                          aiConfirmation.statusType === 'error'
                            ? 'bg-rose-100 border-rose-400 text-rose-900'
                            : 'bg-amber-100 border-amber-400 text-amber-950'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[28px] shrink-0">warning</span>
                        <span className="text-xl md:text-2xl font-black leading-snug">
                          {aiConfirmation.statusMessage}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Footer: Shortcut Legends + Action Buttons */}
                  <div className="px-6 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-4 md:gap-5 text-sm md:text-base font-bold">
                      <span className="flex items-center gap-2">
                        <kbd className="px-2.5 py-1 bg-slate-800 border border-slate-600 rounded-lg font-mono text-xs md:text-sm font-black text-emerald-300">
                          F10
                        </kbd>
                        <span>Ler peso</span>
                      </span>

                      <span className="flex items-center gap-2">
                        <kbd className="px-2.5 py-1 bg-emerald-700 border border-emerald-500 rounded-lg font-mono text-xs md:text-sm font-black text-white">
                          Enter
                        </kbd>
                        <span>Confirmar</span>
                      </span>

                      <span className="flex items-center gap-2">
                        <kbd className="px-2.5 py-1 bg-slate-800 border border-slate-600 rounded-lg font-mono text-xs md:text-sm font-black text-rose-300">
                          Esc
                        </kbd>
                        <span>Cancelar</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCancelAiConfirmation}
                        disabled={aiConfirmation.isConfirmingFlash}
                        className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-rose-700 text-slate-200 hover:text-white font-black text-xs md:text-sm uppercase cursor-pointer transition-colors disabled:opacity-50"
                      >
                        Cancelar (Esc)
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmAiModal}
                        disabled={aiConfirmation.isConfirmingFlash}
                        className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs md:text-sm uppercase cursor-pointer transition-colors shadow-sm disabled:opacity-50"
                      >
                        Confirmar (Enter)
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: "Trocar produto" (Search by name if AI makes a mistake)          */}
      {/* ========================================================================= */}
      {isProductSearchOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[70] p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="p-4 md:p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[24px] text-emerald-700">search</span>
                <h3 className="text-xl font-black text-slate-800">Escolha de Produto Manual</h3>
              </div>
              <button
                onClick={() => setIsProductSearchOpen(false)}
                className="w-10 h-10 rounded-xl hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="p-4 border-b border-slate-200">
              <div className="relative">
                <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-[22px]">
                  search
                </span>
                <input
                  type="text"
                  autoFocus
                  placeholder="Digite o código ou nome do produto..."
                  value={productSearchQuery}
                  onChange={(e) => {
                    setProductSearchQuery(e.target.value);
                    setManualSearchActiveIdx(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                      if (filteredProducts.length > 0) {
                        e.preventDefault();
                        setManualSearchActiveIdx((prev) =>
                          Math.min(filteredProducts.length - 1, prev + 1)
                        );
                      }
                    } else if (e.key === 'ArrowUp') {
                      if (filteredProducts.length > 0) {
                        e.preventDefault();
                        setManualSearchActiveIdx((prev) => Math.max(0, prev - 1));
                      }
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (Date.now() - manualSearchOpenedAtRef.current < 300) {
                        return;
                      }
                      const chosen =
                        filteredProducts[manualSearchActiveIdx] || filteredProducts[0];
                      if (chosen) {
                        handleSelectProduct(chosen);
                      }
                    }
                  }}
                  className="w-full pl-11 pr-4 py-3 bg-slate-50 rounded-xl border border-slate-300 text-lg font-bold text-slate-800 outline-none focus:border-emerald-600 focus:bg-white transition-colors"
                />
              </div>
            </div>

            {/* Products List (No photos) */}
            <div className="p-4 overflow-y-auto flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredProducts.map((prod, idx) => {
                const isHighlighted = idx === manualSearchActiveIdx;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onMouseEnter={() => setManualSearchActiveIdx(idx)}
                    onClick={() => handleSelectProduct(prod)}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer group ${
                      isHighlighted
                        ? 'border-emerald-600 bg-emerald-50 ring-2 ring-emerald-200'
                        : 'border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/50'
                    }`}
                  >
                    <div className="px-2.5 py-2 rounded-lg bg-emerald-100 text-emerald-900 font-mono font-black text-sm shrink-0 min-w-[54px] text-center">
                      {prod.code || '---'}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="font-bold text-base text-slate-900 group-hover:text-emerald-800 block truncate">
                        {prod.name}
                      </span>
                      <span className="text-sm font-semibold text-slate-500 font-mono block">
                        R$ {(prod.unitType === 'un' ? prod.averageUnitPrice : prod.pricePerKg).toFixed(2).replace('.', ',')} / {prod.unitType}
                      </span>
                    </div>
                  </button>
                );
              })}
              {filteredProducts.length === 0 && (
                <div className="col-span-2 py-8 text-center text-slate-400">
                  Nenhum produto encontrado com esse código ou nome.
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setIsProductSearchOpen(false)}
                className="px-5 py-2.5 rounded-xl text-slate-700 hover:bg-slate-200 font-bold text-sm cursor-pointer"
              >
                Fechar (ESC)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: CONFIRMATION FOR "Cancelar Venda"                                */}
      {/* ========================================================================= */}
      {isCancelConfirmOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 flex flex-col items-center text-center">
            <div className="w-16 h-16 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mb-4">
              <span className="material-symbols-outlined text-[36px]">warning</span>
            </div>

            <h3 className="text-2xl font-black text-slate-900 mb-2">
              Cancelar esta venda?
            </h3>
            
            <p className="text-base text-slate-600 mb-6">
              Todos os <strong className="text-slate-900">{cart.length} itens</strong> serão removidos do comprovante. Essa ação não pode ser desfeita.
            </p>

            <div className="grid grid-cols-2 gap-3 w-full">
              <button
                type="button"
                onClick={() => setIsCancelConfirmOpen(false)}
                className="py-3 px-4 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-base cursor-pointer"
              >
                Voltar (ESC)
              </button>

              <button
                type="button"
                onClick={handleConfirmCancel}
                className="py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-base cursor-pointer shadow-md"
              >
                Sim, cancelar (Enter)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: FINALIZAR VENDA / PAYMENT CHOICE                                 */}
      {/* ========================================================================= */}
      {isCheckoutOpen && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">
            
            {/* Header */}
            <div className="p-5 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[26px]">point_of_sale</span>
                <h3 className="text-2xl font-black">Pagamento e Fechamento de Venda</h3>
              </div>
              <button
                onClick={() => setIsCheckoutOpen(false)}
                className="w-10 h-10 rounded-xl hover:bg-emerald-800 text-white/80 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-6">
              
              {/* Highlight Total */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <span className="text-sm font-bold text-slate-500 uppercase tracking-wider block">
                    TOTAL A RECEBER
                  </span>
                  <span className="text-xs text-slate-400">
                    {cart.length} itens no comprovante
                  </span>
                </div>
                <span className="text-4xl md:text-5xl font-black font-mono text-emerald-700">
                  R$ {cartTotal.toFixed(2).replace('.', ',')}
                </span>
              </div>

              {/* Customer Association Block (Optional) */}
              <div className="bg-emerald-50/50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]">person</span>
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-black uppercase tracking-wider text-emerald-800 block">
                      Cliente da Compra (Opcional)
                    </span>
                    <span className="text-sm font-bold text-slate-800 truncate block">
                      {selectedCustomer
                        ? `${selectedCustomer.name} • ${selectedCustomer.phone}`
                        : 'Consumidor Final (não vinculado)'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsCustomerPickerOpen(true)}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-bold cursor-pointer transition-colors"
                  >
                    {selectedCustomer ? 'Trocar Cliente' : 'Selecionar Cliente'} (F7)
                  </button>
                  {selectedCustomer && (
                    <button
                      type="button"
                      onClick={() => setSelectedCustomerId(null)}
                      className="p-2 rounded-xl bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 cursor-pointer"
                      title="Remover vínculo com cliente"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Payment Methods Selection */}
              <div>
                <label className="text-sm font-bold text-slate-700 uppercase tracking-wider block mb-3">
                  Escolha a forma de pagamento:
                </label>

                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('dinheiro')}
                    className={`p-4 rounded-xl border-2 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
                      paymentMethod === 'dinheiro'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-800 font-black shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700 font-bold'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[32px]">payments</span>
                    <span className="text-base">Dinheiro (F1)</span>
                    <span className="text-xs opacity-60 font-mono">[1]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('pix')}
                    className={`p-4 rounded-xl border-2 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
                      paymentMethod === 'pix'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-800 font-black shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700 font-bold'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[32px]">qr_code_2</span>
                    <span className="text-base">Pix (F2)</span>
                    <span className="text-xs opacity-60 font-mono">[2]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('debito')}
                    className={`p-4 rounded-xl border-2 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
                      paymentMethod === 'debito'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-800 font-black shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700 font-bold'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[32px]">credit_card</span>
                    <span className="text-base">Débito (F3)</span>
                    <span className="text-xs opacity-60 font-mono">[3]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPaymentMethod('credito')}
                    className={`p-4 rounded-xl border-2 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
                      paymentMethod === 'credito'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-800 font-black shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700 font-bold'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[32px]">credit_card_heart</span>
                    <span className="text-base">Crédito (F4)</span>
                    <span className="text-xs opacity-60 font-mono">[4]</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setPaymentMethod('conta_receber');
                      if (!selectedCustomer) setIsCustomerPickerOpen(true);
                    }}
                    className={`p-4 rounded-xl border-2 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all ${
                      paymentMethod === 'conta_receber'
                        ? 'border-emerald-600 bg-emerald-50/70 text-emerald-800 font-black shadow-sm'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700 font-bold'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[32px]">receipt_long</span>
                    <span className="text-base">Conta a receber (F6)</span>
                    <span className="text-xs opacity-60 font-mono">[5]</span>
                  </button>
                </div>
              </div>

              {/* Dynamic Payment Details Area */}
              {paymentMethod === 'dinheiro' && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <label className="text-sm font-bold text-slate-700 uppercase tracking-wide block">
                        Valor Recebido em Dinheiro (R$):
                      </label>
                      <span className="text-xs text-slate-500">
                        Digite ou clique nas notas rápidas
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-2xl font-bold text-slate-400">R$</span>
                      <input
                        type="text"
                        autoFocus
                        placeholder="0,00"
                        value={cashReceived}
                        onChange={(e) => setCashReceived(e.target.value)}
                        className="w-40 py-2 px-3 bg-white border-2 border-emerald-500 rounded-xl text-3xl font-black font-mono text-slate-900 outline-none text-right"
                      />
                    </div>
                  </div>

                  {/* Quick cash buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-xs font-bold text-slate-500 uppercase mr-1">Notas rápidas:</span>
                    {[cartTotal, 10, 20, 50, 100, 200].filter((v, idx, arr) => arr.indexOf(v) === idx && v >= cartTotal).slice(0, 5).map(val => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setCashReceived(val.toFixed(2))}
                        className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 font-mono font-bold text-sm cursor-pointer shadow-sm transition-all"
                      >
                        R$ {val.toFixed(2)}
                      </button>
                    ))}
                  </div>

                  {/* Troco Calculation */}
                  <div className="border-t border-slate-200 pt-3 flex items-center justify-between">
                    <span className="text-base font-extrabold text-slate-700 uppercase">
                      Troco a devolver:
                    </span>
                    {(() => {
                      const paidNum = parseFloat(cashReceived.replace(',', '.')) || 0;
                      if (paidNum === 0) {
                        return <span className="text-2xl font-black font-mono text-slate-400">R$ 0,00</span>;
                      } else if (paidNum < cartTotal) {
                        return (
                          <span className="text-lg font-black font-mono text-rose-600 bg-rose-50 px-3 py-1 rounded-lg">
                            Faltam R$ {(cartTotal - paidNum).toFixed(2).replace('.', ',')}
                          </span>
                        );
                      } else {
                        return (
                          <span className="text-3xl font-black font-mono text-emerald-700">
                            R$ {(paidNum - cartTotal).toFixed(2).replace('.', ',')}
                          </span>
                        );
                      }
                    })()}
                  </div>
                </div>
              )}

              {paymentMethod === 'pix' && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 flex flex-col items-center text-center gap-3">
                  <div className="w-36 h-36 bg-white p-2 rounded-xl border border-slate-300 shadow-sm flex items-center justify-center">
                    <div className="w-full h-full bg-slate-900 rounded-lg flex flex-col items-center justify-center text-white p-2">
                      <span className="material-symbols-outlined text-[48px] text-emerald-400">qr_code_2</span>
                      <span className="text-[10px] font-mono tracking-widest uppercase">PIX DIRETO</span>
                    </div>
                  </div>
                  <div>
                    <span className="text-base font-black text-slate-800 block">
                      Chave Pix: sacolao.pimp@pagamento.com.br
                    </span>
                    <span className="text-xs text-slate-500">
                      Peça ao cliente para ler o código acima com o aplicativo do banco
                    </span>
                  </div>
                </div>
              )}

              {paymentMethod === 'conta_receber' && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 text-center space-y-1">
                  <h4 className="text-lg font-bold text-amber-900">Venda para pagar depois (conta a receber)</h4>
                  <p className="text-sm text-amber-800">
                    {selectedCustomer
                      ? `Cliente: ${selectedCustomer.name}. O valor fica registrado na compra dela.`
                      : 'Escolha o cliente com F7 para continuar.'}
                  </p>
                </div>
              )}

              {(paymentMethod === 'debito' || paymentMethod === 'credito') && (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 text-center space-y-2">
                  <span className="material-symbols-outlined text-[48px] text-emerald-600 animate-pulse">
                    contactless
                  </span>
                  <h4 className="text-lg font-bold text-slate-800">
                    Aguardando aprovação na maquininha de cartão ({paymentMethod === 'debito' ? 'Débito' : 'Crédito'})
                  </h4>
                  <p className="text-sm text-slate-500">
                    Insira ou aproxime o cartão do cliente no terminal TEF / maquininha
                  </p>
                </div>
              )}

            </div>

            {/* Footer Buttons */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 grid grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => setIsCheckoutOpen(false)}
                className="py-3.5 rounded-xl border border-slate-300 hover:bg-slate-200 text-slate-700 font-bold text-base cursor-pointer"
              >
                Voltar (ESC)
              </button>

              <button
                type="button"
                onClick={handleConfirmPayment}
                className="py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-base cursor-pointer shadow-md flex items-center justify-center gap-2"
              >
                <span className="material-symbols-outlined">check_circle</span>
                <span>Confirmar pagamento (Enter)</span>
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: COMPROVANTE DE VENDA SIMPLES PARA IMPRIMIR                        */}
      {/* ========================================================================= */}
      {completedReceipt && (
        <ReceiptPrintModal
          sale={completedReceipt}
          title="Venda Finalizada com Sucesso!"
          closeLabel="Nova venda (Esc)"
          printLabel="Imprimir (Enter)"
          closeIcon="add"
          onClose={() => setCompletedReceipt(null)}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: CONFIGURAÇÕES (BALANÇA WEB SERIAL, MODO TESTE)                   */}
      {/* ========================================================================= */}
      {isSettingsOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl p-6 flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
            
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[26px] text-emerald-700">settings</span>
                <h3 className="text-xl font-black text-slate-900">Configurações do Sistema</h3>
              </div>
              <button
                onClick={() => setIsSettingsOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Navigation Tabs */}
            <div className="flex flex-wrap border-b border-slate-200 gap-2">
              <button
                type="button"
                onClick={() => setSettingsActiveTab('balanca')}
                className={`pb-2.5 px-3 font-bold text-sm cursor-pointer flex items-center gap-1.5 border-b-2 transition-all ${
                  settingsActiveTab === 'balanca'
                    ? 'border-emerald-600 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">scale</span>
                <span>Balança Serial</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsActiveTab('ia')}
                className={`pb-2.5 px-3 font-bold text-sm cursor-pointer flex items-center gap-1.5 border-b-2 transition-all ${
                  settingsActiveTab === 'ia'
                    ? 'border-emerald-600 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">center_focus_strong</span>
                <span>Reconhecimento IA</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsActiveTab('teste')}
                className={`pb-2.5 px-3 font-bold text-sm cursor-pointer flex items-center gap-1.5 border-b-2 transition-all ${
                  settingsActiveTab === 'teste'
                    ? 'border-emerald-600 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">science</span>
                <span>Modo de Teste</span>
              </button>

              <button
                type="button"
                onClick={() => setSettingsActiveTab('dados')}
                className={`pb-2.5 px-3 font-bold text-sm cursor-pointer flex items-center gap-1.5 border-b-2 transition-all ${
                  settingsActiveTab === 'dados'
                    ? 'border-emerald-600 text-emerald-800'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">cloud_sync</span>
                <span>Exportar / Importar</span>
              </button>
            </div>

            {/* TAB 2: SCALE SERIAL CONNECTION */}
            {settingsActiveTab === 'balanca' && (
              <div className="space-y-4 pt-1">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-base font-black text-slate-900">Balança Serial (Web Serial API)</h4>
                    <p className="text-xs text-slate-500">Conecte sua balança Toledo, Filizola ou Urano via cabo serial/USB.</p>
                  </div>
                  {isSerialConnected ? (
                    <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-300">
                      Conectada
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      Desconectada
                    </span>
                  )}
                </div>

                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="text-xs font-bold text-slate-700 uppercase">
                      Velocidade de Comunicação (Baud Rate):
                    </label>
                    <select
                      value={serialBaudRate}
                      disabled={isSerialConnected}
                      onChange={(e) => setSerialBaudRate(parseInt(e.target.value) || 9600)}
                      className="bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono font-bold outline-none focus:border-emerald-600"
                    >
                      <option value={2400}>2400 bps</option>
                      <option value={4800}>4800 bps</option>
                      <option value={9600}>9600 bps (Padrão Toledo Prix / Filizola)</option>
                      <option value={19200}>19200 bps</option>
                      <option value={38400}>38400 bps</option>
                      <option value={115200}>115200 bps</option>
                    </select>
                  </div>

                  {isSerialConnected ? (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500">Último peso estável detectado:</span>
                        <span className="font-mono font-bold text-emerald-800 text-sm">
                          {scaleStableWeight !== null ? `${scaleStableWeight.toFixed(3)} kg` : 'Aguardando peso...'}
                        </span>
                      </div>

                      {liveRawSerialData && (
                        <div className="bg-slate-900 text-emerald-400 p-2.5 rounded-lg font-mono text-[10px] break-all">
                          Stream bruto: {liveRawSerialData}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={handleDisconnectSerialScale}
                        className="w-full py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 font-bold text-xs rounded-xl cursor-pointer transition-colors"
                      >
                        Desconectar Balança Serial
                      </button>
                    </div>
                  ) : (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={handleConnectSerialScale}
                        className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm rounded-xl shadow-sm cursor-pointer transition-all flex items-center justify-center gap-2"
                      >
                        <span className="material-symbols-outlined text-[18px]">usb</span>
                        <span>Conectar Balança (Selecionar Porta USB/COM)</span>
                      </button>
                      <p className="text-[11px] text-slate-500 mt-1.5 text-center">
                        Disponível no Google Chrome ou Edge.
                      </p>
                    </div>
                  )}
                </div>

                {/* Zerar / Tara */}
                <button
                  type="button"
                  disabled={isScaleZeroCalibrating}
                  onClick={handleCalibrateZeroScale}
                  className="w-full py-3 bg-slate-800 hover:bg-slate-900 text-white font-bold text-sm rounded-xl cursor-pointer transition-all flex items-center justify-center gap-2"
                >
                  <span className="material-symbols-outlined text-[18px]">restart_alt</span>
                  <span>{isScaleZeroCalibrating ? 'Calibrando e Zerando...' : 'Zerar / Tara da Balança (0,000 kg)'}</span>
                </button>
              </div>
            )}

            {/* TAB 3: TEACHABLE MACHINE AI MODEL SETTINGS */}
            {settingsActiveTab === 'ia' && (
              <div className="space-y-4 pt-1">
                <div>
                  <h4 className="text-base font-black text-slate-900">
                    Modelo Teachable Machine (Reconhecimento por Câmera)
                  </h4>
                  <p className="text-xs text-slate-500">
                    O navegador carrega os arquivos <code className="font-mono">model.json</code> e{' '}
                    <code className="font-mono">metadata.json</code> diretamente e executa a IA localmente,
                    sem enviar imagens para servidores.
                  </p>
                </div>

                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="tm-model-url-input"
                      className="block text-xs font-bold text-slate-700 uppercase"
                    >
                      Link do Modelo Treinado (Teachable Machine):
                    </label>
                    <input
                      id="tm-model-url-input"
                      type="url"
                      value={tmModelUrlInput}
                      onChange={(e) => setTmModelUrlInput(e.target.value)}
                      placeholder="https://teachablemachine.withgoogle.com/models/..."
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 focus:border-emerald-600 rounded-xl font-mono text-xs md:text-sm text-slate-900 outline-none"
                    />
                  </div>

                  {/* Adjustable AI Thresholds: Certeza mínima, Tempo de confirmação & Diferença para o 2º lugar */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                      <label
                        htmlFor="tm-min-confidence-input"
                        className="block text-xs font-bold text-slate-700 uppercase"
                      >
                        Certeza mínima (%):
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="tm-min-confidence-input"
                          type="number"
                          min={30}
                          max={100}
                          step={1}
                          value={tmMinConfidenceInput}
                          onChange={(e) => setTmMinConfidenceInput(e.target.value)}
                          className="w-20 px-2.5 py-2 bg-slate-50 border border-slate-300 focus:border-emerald-600 rounded-xl font-mono text-base font-black text-slate-900 outline-none text-right"
                        />
                        <span className="text-sm font-bold text-slate-500 font-mono">%</span>
                      </div>
                      <span className="block text-[11px] text-slate-400">Padrão: 100%</span>
                    </div>

                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                      <label
                        htmlFor="tm-confirm-seconds-input"
                        className="block text-xs font-bold text-slate-700 uppercase"
                      >
                        Confirmação (seg):
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="tm-confirm-seconds-input"
                          type="text"
                          inputMode="decimal"
                          value={tmConfirmSecondsInput}
                          onChange={(e) => setTmConfirmSecondsInput(e.target.value)}
                          className="w-20 px-2.5 py-2 bg-slate-50 border border-slate-300 focus:border-emerald-600 rounded-xl font-mono text-base font-black text-slate-900 outline-none text-right"
                        />
                        <span className="text-sm font-bold text-slate-500 font-mono">s</span>
                      </div>
                      <span className="block text-[11px] text-slate-400">Padrão: 0,5s</span>
                    </div>

                    <div className="bg-white p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                      <label
                        htmlFor="tm-min-lead-input"
                        className="block text-xs font-bold text-slate-700 uppercase"
                      >
                        Diferença p/ 2º lugar:
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="tm-min-lead-input"
                          type="number"
                          min={0}
                          max={80}
                          step={1}
                          value={tmMinLeadMarginInput}
                          onChange={(e) => setTmMinLeadMarginInput(e.target.value)}
                          className="w-20 px-2.5 py-2 bg-slate-50 border border-slate-300 focus:border-emerald-600 rounded-xl font-mono text-base font-black text-slate-900 outline-none text-right"
                        />
                        <span className="text-sm font-bold text-slate-500 font-mono">pp</span>
                      </div>
                      <span className="block text-[11px] text-slate-400">Padrão: 15 pp</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSavingAiSettings}
                      onClick={async () => {
                        const normalized = normalizeModelBaseUrl(tmModelUrlInput);
                        const parsedConfRaw = parseFloat(tmMinConfidenceInput);
                        const parsedConf = Math.min(
                          100,
                          Math.max(30, Math.round(isNaN(parsedConfRaw) ? DEFAULT_TM_MIN_CONFIDENCE : parsedConfRaw))
                        );
                        const parsedSecRaw = parseFloat(tmConfirmSecondsInput.replace(',', '.'));
                        const parsedSec = Math.min(
                          5,
                          Math.max(0.2, isNaN(parsedSecRaw) ? DEFAULT_TM_CONFIRM_SECONDS : parsedSecRaw)
                        );
                        const parsedLeadRaw = parseFloat(tmMinLeadMarginInput);
                        const parsedLead = Math.min(
                          80,
                          Math.max(0, Math.round(isNaN(parsedLeadRaw) ? DEFAULT_TM_MIN_LEAD_MARGIN : parsedLeadRaw))
                        );

                        clearCachedModel(tmModelUrl);
                        clearCachedModel(normalized);
                        setTmModelUrlInput(normalized);
                        setTmMinConfidenceInput(String(parsedConf));
                        setTmConfirmSecondsInput(String(parsedSec).replace('.', ','));
                        setTmMinLeadMarginInput(String(parsedLead));

                        setIsSavingAiSettings(true);
                        try {
                          await onSaveSystemSettings({
                            tmModelUrl: normalized,
                            tmMinConfidence: parsedConf,
                            tmConfirmSeconds: parsedSec,
                            tmMinLeadMargin: parsedLead
                          });
                          onToast('Configurações de IA salvas no Firestore!', 'success');
                        } finally {
                          setIsSavingAiSettings(false);
                        }
                      }}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold text-xs md:text-sm rounded-xl shadow-sm cursor-pointer transition-colors flex items-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[18px]">save</span>
                      <span>{isSavingAiSettings ? 'Salvando...' : 'Salvar Configurações de IA'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isSavingAiSettings}
                      onClick={async () => {
                        clearCachedModel(tmModelUrl);
                        setTmModelUrlInput(DEFAULT_TM_MODEL_URL);
                        setTmMinConfidenceInput(String(DEFAULT_TM_MIN_CONFIDENCE));
                        setTmConfirmSecondsInput(String(DEFAULT_TM_CONFIRM_SECONDS).replace('.', ','));
                        setTmMinLeadMarginInput(String(DEFAULT_TM_MIN_LEAD_MARGIN));
                        setIsSavingAiSettings(true);
                        try {
                          await onSaveSystemSettings({
                            tmModelUrl: DEFAULT_TM_MODEL_URL,
                            tmMinConfidence: DEFAULT_TM_MIN_CONFIDENCE,
                            tmConfirmSeconds: DEFAULT_TM_CONFIRM_SECONDS,
                            tmMinLeadMargin: DEFAULT_TM_MIN_LEAD_MARGIN
                          });
                          onToast('Padrões de IA restaurados (100%, 0,5s e 15 pp).', 'info');
                        } finally {
                          setIsSavingAiSettings(false);
                        }
                      }}
                      className="px-4 py-2.5 bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-700 border border-slate-300 font-bold text-xs md:text-sm rounded-xl cursor-pointer transition-colors"
                    >
                      Restaurar Padrão
                    </button>
                  </div>

                  <div className="pt-2 border-t border-slate-200/80 text-[11px] text-slate-500 space-y-1">
                    <p>
                      <strong className="text-slate-700">Regras de disparo:</strong> o reconhecimento automático abre quando o 1º lugar atingir{' '}
                      <strong>{tmMinConfidence === 100 ? '100% (99,5%+)' : `${tmMinConfidence}%`}</strong> por{' '}
                      <strong>{String(tmConfirmSeconds).replace('.', ',')}s</strong> seguidos (com {tmMinLeadMargin} pp sobre o 2º lugar). Após confirmar ou cancelar, aguarda <span className="font-mono text-slate-700">Balança vazia</span> por 1s e nunca reabre sozinho o último item adicionado.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: TEST & SIMULATION MODE */}
            {settingsActiveTab === 'teste' && (
              <div className="space-y-4 pt-1">
                <div>
                  <h4 className="text-base font-black text-slate-900">Modo de Teste da Balança</h4>
                  <p className="text-xs text-slate-500">Simule pesos na balança para testar lançamentos no PDV sem cabo serial conectado.</p>
                </div>

                {/* Simulated Platter Weight Section */}
                <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 uppercase">
                      Peso Simulado na Balança:
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        step="0.005"
                        min="0.000"
                        value={simulatedScaleWeight}
                        onChange={(e) => setSimulatedScaleWeight(Math.max(0, parseFloat(e.target.value) || 0))}
                        className="w-24 text-right text-lg font-black font-mono text-slate-900 border border-slate-300 rounded-lg px-2 py-1 outline-none bg-white focus:border-emerald-600"
                      />
                      <span className="text-xs font-bold text-slate-500 font-mono">kg</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">Simular:</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSimulatedScaleWeight(0.000);
                        onToast('Peso definido para 0,000 kg (Vazia). Aperte F10 para testar o aviso!', 'info');
                      }}
                      className="px-2.5 py-1 bg-white hover:bg-slate-200 text-slate-700 text-xs font-mono font-bold rounded-lg border border-slate-300 cursor-pointer"
                    >
                      0,000 kg (Vazia)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimulatedScaleWeight(0.485)}
                      className="px-2.5 py-1 bg-white hover:bg-slate-200 text-slate-700 text-xs font-mono font-bold rounded-lg border border-slate-300 cursor-pointer"
                    >
                      0,485 kg
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimulatedScaleWeight(0.850)}
                      className="px-2.5 py-1 bg-white hover:bg-slate-200 text-slate-700 text-xs font-mono font-bold rounded-lg border border-slate-300 cursor-pointer"
                    >
                      0,850 kg
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimulatedScaleWeight(1.250)}
                      className="px-2.5 py-1 bg-white hover:bg-slate-200 text-slate-700 text-xs font-mono font-bold rounded-lg border border-slate-300 cursor-pointer"
                    >
                      1,250 kg
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: EXPORT / IMPORT BACKUP & FIRESTORE MIGRATION */}
            {settingsActiveTab === 'dados' && (
              <div className="space-y-4 pt-1">
                <div>
                  <h4 className="text-base font-black text-slate-900">
                    Backup e Migração de Dados (Firestore)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Exporte todos os produtos, clientes, vendas e configurações em um arquivo JSON ou importe um arquivo salvo anteriormente para o banco de dados na nuvem.
                  </p>
                </div>

                {hasLegacyLocalData && (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <span className="material-symbols-outlined text-amber-700 text-[22px] shrink-0 mt-0.5">
                        history
                      </span>
                      <div className="space-y-1">
                        <h5 className="text-xs font-black uppercase tracking-wide text-amber-950">
                          Dados antigos encontrados neste navegador
                        </h5>
                        <p className="text-xs text-amber-900 leading-relaxed">
                          Encontramos cadastros salvos localmente antes da migração para o Firestore. Você pode baixá-los ou enviá-los diretamente para o banco agora.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {onMigrateLegacyLocalData && (
                        <button
                          type="button"
                          disabled={isMigratingLegacy}
                          onClick={async () => {
                            setIsMigratingLegacy(true);
                            try {
                              await onMigrateLegacyLocalData();
                            } finally {
                              setIsMigratingLegacy(false);
                            }
                          }}
                          className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[16px]">cloud_upload</span>
                          <span>
                            {isMigratingLegacy
                              ? 'Migrando para o Firestore...'
                              : 'Migrar dados locais para o Firestore'}
                          </span>
                        </button>
                      )}
                      {onExportLegacyLocalData && (
                        <button
                          type="button"
                          onClick={onExportLegacyLocalData}
                          className="px-3.5 py-2 rounded-xl bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <span className="material-symbols-outlined text-[16px]">download</span>
                          <span>Baixar dados antigos</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-emerald-800">
                        <span className="material-symbols-outlined text-[20px]">download</span>
                        <h5 className="text-sm font-black">Exportar dados</h5>
                      </div>
                      <p className="text-xs text-slate-600">
                        Baixa um arquivo <code className="font-mono">.json</code> com todos os produtos, clientes, vendas, sessões de caixa e configurações atuais.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onExportData}
                      className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs md:text-sm rounded-xl shadow-sm cursor-pointer transition-colors flex items-center justify-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[18px]">file_download</span>
                      <span>Exportar dados</span>
                    </button>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-slate-800">
                        <span className="material-symbols-outlined text-[20px]">upload</span>
                        <h5 className="text-sm font-black">Importar dados</h5>
                      </div>
                      <p className="text-xs text-slate-600">
                        Carrega um arquivo de backup <code className="font-mono">.json</code> exportado do Sacolão PIMP diretamente para o Firestore.
                      </p>
                    </div>
                    <input
                      ref={importFileInputRef}
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        setIsImportingBackup(true);
                        try {
                          await onImportData(file);
                        } finally {
                          setIsImportingBackup(false);
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={isImportingBackup}
                      onClick={() => importFileInputRef.current?.click()}
                      className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-900 disabled:opacity-60 text-white font-bold text-xs md:text-sm rounded-xl shadow-sm cursor-pointer transition-colors flex items-center justify-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {isImportingBackup ? 'progress_activity' : 'file_upload'}
                      </span>
                      <span>{isImportingBackup ? 'Importando...' : 'Importar dados'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Modal Close Button */}
            <div className="border-t border-slate-200 pt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm cursor-pointer"
              >
                Fechar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: SELECIONAR CLIENTE PARA SALVAR A COMPRA                          */}
      {/* ========================================================================= */}
      {isCustomerPickerOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="p-4 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[22px]">group</span>
                <h3 className="text-lg font-black">Selecionar Cliente da Compra</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCustomerPickerOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-emerald-800 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 flex gap-2">
              <div className="relative flex-1">
                <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[20px]">
                  search
                </span>
                <input
                  type="text"
                  autoFocus
                  placeholder="Buscar por nome, telefone ou bairro..."
                  value={customerSearchQuery}
                  onChange={(e) => setCustomerSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-3 py-2.5 bg-slate-50 rounded-xl border border-slate-300 text-sm font-medium outline-none focus:border-emerald-600 focus:bg-white"
                />
              </div>
              <button
                type="button"
                onClick={() => setIsQuickAddCustomerOpen(true)}
                className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">person_add</span>
                <span>Novo Cliente</span>
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedCustomerId(null);
                  setIsCustomerPickerOpen(false);
                }}
                className={`w-full p-3 rounded-xl border text-left flex items-center justify-between cursor-pointer transition-colors ${
                  selectedCustomerId === null
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-bold'
                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                }`}
              >
                <span className="text-sm">Consumidor Final (Sem vínculo de cadastro)</span>
                {selectedCustomerId === null && (
                  <span className="material-symbols-outlined text-emerald-600 text-[20px]">check_circle</span>
                )}
              </button>

              {filteredCustomersForPicker.map(cust => (
                <button
                  key={cust.id}
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(cust.id);
                    setIsCustomerPickerOpen(false);
                  }}
                  className={`w-full p-3 rounded-xl border text-left flex items-center justify-between cursor-pointer transition-colors ${
                    selectedCustomerId === cust.id
                      ? 'border-emerald-600 bg-emerald-50'
                      : 'border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40'
                  }`}
                >
                  <div className="min-w-0 pr-3">
                    <span className="font-bold text-sm text-slate-900 block truncate">{cust.name}</span>
                    <span className="text-xs text-slate-500 block truncate">
                      {cust.phone} • {cust.address.street}, {cust.address.number} — {cust.address.neighborhood}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">
                      {cust.purchases.length} {cust.purchases.length === 1 ? 'compra' : 'compras'}
                    </span>
                    {selectedCustomerId === cust.id && (
                      <span className="material-symbols-outlined text-emerald-600 text-[20px]">check_circle</span>
                    )}
                  </div>
                </button>
              ))}

              {filteredCustomersForPicker.length === 0 && (
                <div className="py-8 text-center text-slate-400 text-sm">
                  Nenhum cliente encontrado. Clique em "Novo Cliente" para cadastrar!
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 7: CADASTRO RÁPIDO DE CLIENTE NO PDV                                */}
      {/* ========================================================================= */}
      {isQuickAddCustomerOpen && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="p-4 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[22px]">person_add</span>
                <h3 className="text-lg font-black">Cadastro Rápido de Cliente</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickAddCustomerOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-emerald-800 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <form onSubmit={handleQuickSaveCustomer} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nome Completo *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ex: Carlos Eduardo Lima"
                  value={quickCustName}
                  onChange={(e) => setQuickCustName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Telefone / WhatsApp *</label>
                <input
                  type="text"
                  required
                  placeholder="(11) 99999-9999"
                  value={quickCustPhone}
                  onChange={(e) => setQuickCustPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">Rua / Logradouro</label>
                  <input
                    type="text"
                    placeholder="Rua das Flores"
                    value={quickCustStreet}
                    onChange={(e) => setQuickCustStreet(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Número</label>
                  <input
                    type="text"
                    placeholder="123"
                    value={quickCustNumber}
                    onChange={(e) => setQuickCustNumber(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Bairro</label>
                  <input
                    type="text"
                    placeholder="Centro"
                    value={quickCustNeighborhood}
                    onChange={(e) => setQuickCustNeighborhood(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Cidade</label>
                  <input
                    type="text"
                    placeholder="São Paulo"
                    value={quickCustCity}
                    onChange={(e) => setQuickCustCity(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsQuickAddCustomerOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black cursor-pointer"
                >
                  Cadastrar e Selecionar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
