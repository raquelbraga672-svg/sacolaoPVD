import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  writeBatch
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  CartItem,
  CashRegisterSession,
  CompletedSale,
  Customer,
  CustomerPurchase,
  Product,
  Recebimento,
  SacolaoBackupPayload,
  SystemSettings
} from '../types';
import {
  DEFAULT_TM_CONFIRM_SECONDS,
  DEFAULT_TM_MIN_CONFIDENCE,
  DEFAULT_TM_MIN_LEAD_MARGIN,
  DEFAULT_TM_MODEL_URL,
  STORAGE_TM_CONFIRM_SECONDS_KEY,
  STORAGE_TM_MIN_CONFIDENCE_KEY,
  STORAGE_TM_MIN_LEAD_MARGIN_KEY,
  STORAGE_TM_MODEL_URL_KEY,
  normalizeModelBaseUrl
} from '../utils/teachableMachine';

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  tmModelUrl: DEFAULT_TM_MODEL_URL,
  tmMinConfidence: DEFAULT_TM_MIN_CONFIDENCE,
  tmConfirmSeconds: DEFAULT_TM_CONFIRM_SECONDS,
  tmMinLeadMargin: DEFAULT_TM_MIN_LEAD_MARGIN
};

function isNetworkUnavailable(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Firestore write Promises only resolve after server ack, even though persistentLocalCache
 * writes immediately to IndexedDB when offline. Racing against a brief timeout when offline
 * prevents the POS UI from freezing while still surfacing fast online permission errors.
 */
async function awaitOfflineSafeWrite(
  writePromise: Promise<unknown>,
  operationType: OperationType,
  path: string
): Promise<void> {
  let caughtSyncError: unknown = null;
  let settled = false;

  const monitored = writePromise
    .then(() => {
      settled = true;
    })
    .catch((err) => {
      settled = true;
      caughtSyncError = err;
    });

  const maxWaitMs = isNetworkUnavailable() ? 80 : 2500;
  await Promise.race([
    monitored,
    new Promise<void>((resolve) => setTimeout(resolve, maxWaitMs))
  ]);

  if (settled && caughtSyncError) {
    handleFirestoreError(caughtSyncError, operationType, path);
  }

  // If still pending (offline persistence queued it in IndexedDB), attach background error log
  if (!settled) {
    void monitored.then(() => {
      if (caughtSyncError) {
        console.error('Firestore delayed sync error:', path, caughtSyncError);
      }
    });
  }
}

export function sanitizeDocId(rawId: string | undefined | null, prefix: string): string {
  const cleaned = (rawId || '').trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  if (cleaned) return cleaned;
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function formatSequentialCode(num: number): string {
  const safe = Math.max(1, Math.floor(num));
  return safe < 1000 ? String(safe).padStart(3, '0') : String(safe);
}

function getMaxNumericCode(products: Product[]): number {
  let max = 0;
  for (const p of products) {
    const trimmed = (p.code || '').trim();
    if (/^\d+$/.test(trimmed)) {
      const n = parseInt(trimmed, 10);
      if (!isNaN(n) && n > max) {
        max = n;
      }
    }
  }
  return max;
}

function cleanPurchase(p: CustomerPurchase): CustomerPurchase {
  return {
    id: String(p.id || `pur-${Date.now()}`).slice(0, 128),
    saleId: String(p.saleId || 'PIMP-000000').slice(0, 40),
    date: String(p.date || new Date().toISOString().split('T')[0]).slice(0, 20),
    timestamp: String(p.timestamp || new Date().toLocaleString('pt-BR')).slice(0, 40),
    items: (Array.isArray(p.items) ? p.items : []).slice(0, 500).map((item) => ({
      productId: String(item.productId || 'prod').slice(0, 128),
      ...(item.productCode ? { productCode: String(item.productCode).slice(0, 32) } : {}),
      productName: String(item.productName || 'Produto').slice(0, 160),
      quantity: Math.max(0, Number(item.quantity) || 0),
      unitType: item.unitType === 'un' ? 'un' : 'kg',
      unitPrice: Math.max(0, Number(item.unitPrice) || 0),
      total: Math.max(0, Number(item.total) || 0)
    })),
    subtotal: Math.max(0, Number(p.subtotal) || 0),
    discount: Math.max(0, Number(p.discount) || 0),
    total: Math.max(0, Number(p.total) || 0),
    paymentMethod:
      p.paymentMethod === 'pix' ||
      p.paymentMethod === 'debito' ||
      p.paymentMethod === 'credito' ||
      p.paymentMethod === 'conta_receber'
        ? p.paymentMethod
        : 'dinheiro'
  };
}

export function serializeProdutoForFirestore(prod: Product): Record<string, unknown> {
  const id = sanitizeDocId(prod.id, 'prod');
  const code = String(prod.code || '001').trim().slice(0, 32) || '001';
  const unitType = prod.unitType === 'un' ? 'un' : 'kg';
  const pricePerKg = Math.max(0, Number(prod.pricePerKg) || 0);
  const averageUnitPrice = Math.max(0, Number(prod.averageUnitPrice) || 0);
  const activePrice = unitType === 'un' ? averageUnitPrice : pricePerKg;
  const status =
    prod.status === 'critico' || prod.status === 'baixo' ? prod.status : 'estavel';

  const docData: Record<string, unknown> = {
    id,
    code,
    name: String(prod.name || 'Produto sem nome').trim().slice(0, 160) || 'Produto',
    category: String(prod.category || 'Hortifruti').trim().slice(0, 60) || 'Hortifruti',
    sku: String(prod.sku || `SKU-${code}`).trim().slice(0, 64) || `SKU-${code}`,
    unitType,
    pricePerKg,
    averageUnitPrice,
    price: activePrice,
    supplier: String(prod.supplier || '').trim().slice(0, 120),
    suggestedExpirationDate: String(prod.suggestedExpirationDate || '').trim().slice(0, 32),
    observations: String(prod.observations || '').trim().slice(0, 500),
    active: Boolean(prod.active),
    freshness: Math.min(100, Math.max(0, Number(prod.freshness ?? 95) || 0)),
    quantity: Math.max(0, Number(prod.quantity) || 0),
    status,
    updatedAt: new Date().toISOString()
  };

  const barcode = (prod.barcode || '').trim().slice(0, 64);
  if (barcode) docData.barcode = barcode;

  const aiClassName = (prod.aiClassName || '').trim().slice(0, 120);
  if (aiClassName) docData.aiClassName = aiClassName;

  return docData;
}

export function serializeClienteForFirestore(cust: Customer): Record<string, unknown> {
  const id = sanitizeDocId(cust.id, 'cust');
  const neighborhood = String(cust.address?.neighborhood || 'Não informado').trim().slice(0, 120);
  const addr: Record<string, unknown> = {
    street: String(cust.address?.street || 'Não informado').trim().slice(0, 160),
    number: String(cust.address?.number || 'S/N').trim().slice(0, 32),
    neighborhood,
    city: String(cust.address?.city || 'São Paulo').trim().slice(0, 120),
    state: String(cust.address?.state || 'SP').trim().slice(0, 10)
  };
  const complement = cust.address?.complement?.trim().slice(0, 120);
  if (complement) addr.complement = complement;
  const zipCode = cust.address?.zipCode?.trim().slice(0, 20);
  if (zipCode) addr.zipCode = zipCode;

  const docData: Record<string, unknown> = {
    id,
    name: String(cust.name || 'Cliente').trim().slice(0, 160) || 'Cliente',
    phone: String(cust.phone || 'Não informado').trim().slice(0, 40) || 'Não informado',
    neighborhood,
    address: addr,
    createdAt: String(cust.createdAt || new Date().toISOString().split('T')[0]).slice(0, 40),
    purchases: (Array.isArray(cust.purchases) ? cust.purchases : [])
      .slice(0, 500)
      .map(cleanPurchase),
    updatedAt: new Date().toISOString()
  };

  const email = cust.email?.trim().slice(0, 160);
  if (email) docData.email = email;
  const cpfCnpj = cust.cpfCnpj?.trim().slice(0, 32);
  if (cpfCnpj) docData.cpfCnpj = cpfCnpj;
  const notes = cust.notes?.trim().slice(0, 500);
  if (notes) docData.notes = notes;

  return docData;
}

export function serializeVendaForFirestore(sale: CompletedSale): Record<string, unknown> {
  const id = sanitizeDocId(sale.id, 'sale');
  const cleanItems = (Array.isArray(sale.items) ? sale.items : []).slice(0, 500).map((item) => ({
    productId: String(item.productId || 'prod').slice(0, 128),
    ...(item.productCode ? { productCode: String(item.productCode).slice(0, 32) } : {}),
    productName: String(item.productName || 'Produto').slice(0, 160),
    quantity: Math.max(0, Number(item.quantity) || 0),
    unitType: item.unitType === 'un' ? 'un' : 'kg',
    unitPrice: Math.max(0, Number(item.unitPrice) || 0),
    total: Math.max(0, Number(item.total) || 0)
  }));

  const docData: Record<string, unknown> = {
    id,
    saleId: String(sale.saleId || `PIMP-${Date.now()}`).slice(0, 40),
    date: String(sale.date || new Date().toISOString().split('T')[0]).slice(0, 20),
    timestamp: String(sale.timestamp || new Date().toLocaleString('pt-BR')).slice(0, 40),
    items:
      cleanItems.length > 0
        ? cleanItems
        : [
            {
              productId: 'item-1',
              productName: 'Item',
              quantity: 1,
              unitType: 'un',
              unitPrice: Math.max(0, Number(sale.total) || 0),
              total: Math.max(0, Number(sale.total) || 0)
            }
          ],
    subtotal: Math.max(0, Number(sale.subtotal) || 0),
    discount: Math.max(0, Number(sale.discount) || 0),
    total: Math.max(0, Number(sale.total) || 0),
    paymentMethod:
      sale.paymentMethod === 'pix' ||
      sale.paymentMethod === 'debito' ||
      sale.paymentMethod === 'credito' ||
      sale.paymentMethod === 'conta_receber'
        ? sale.paymentMethod
        : 'dinheiro',
    operatorName: String(sale.operatorName || 'Operador').trim().slice(0, 120) || 'Operador',
    status: 'concluida',
    createdAtIso: new Date().toISOString()
  };

  if (typeof sale.cashReceived === 'number' && !isNaN(sale.cashReceived) && sale.cashReceived >= 0) {
    docData.cashReceived = sale.cashReceived;
  }
  if (typeof sale.change === 'number' && !isNaN(sale.change) && sale.change >= 0) {
    docData.change = sale.change;
  }
  if (sale.customerId) {
    docData.customerId = String(sale.customerId).slice(0, 128);
  }
  if (sale.customerName) {
    docData.customerName = String(sale.customerName).slice(0, 160);
  }
  if (sale.customerAddress) {
    docData.customerAddress = String(sale.customerAddress).slice(0, 300);
  }
  if (sale.registerSessionId) {
    docData.registerSessionId = String(sale.registerSessionId).slice(0, 128);
  }
  if (auth.currentUser?.uid) {
    docData.createdByUid = auth.currentUser.uid;
  }

  return docData;
}

export function serializeCaixaSessaoForFirestore(session: CashRegisterSession): Record<string, unknown> {
  const id = sanitizeDocId(session.id, 'cx');
  const docData: Record<string, unknown> = {
    id,
    registerNumber: String(session.registerNumber || 'Caixa 01').slice(0, 60),
    operatorName: String(session.operatorName || 'Operador').slice(0, 120),
    status: session.status === 'fechado' ? 'fechado' : 'aberto',
    openedAt: String(session.openedAt || '').slice(0, 40),
    openingBalance: Math.max(0, Number(session.openingBalance) || 0),
    movements: (Array.isArray(session.movements) ? session.movements : [])
      .slice(0, 2000)
      .map((m) => ({
        id: String(m.id || `mov-${Date.now()}`).slice(0, 128),
        type: m.type,
        timestamp: String(m.timestamp || '').slice(0, 40),
        description: String(m.description || '').slice(0, 200),
        amount: Math.max(0, Number(m.amount) || 0),
        operatorName: String(m.operatorName || 'Operador').slice(0, 120),
        ...(m.paymentMethod ? { paymentMethod: m.paymentMethod } : {}),
        ...(m.saleId ? { saleId: String(m.saleId).slice(0, 40) } : {})
      })),
    updatedAt: new Date().toISOString()
  };

  if (session.closedAt) docData.closedAt = String(session.closedAt).slice(0, 40);
  if (typeof session.countedClosingBalance === 'number' && session.countedClosingBalance >= 0) {
    docData.countedClosingBalance = session.countedClosingBalance;
  }
  if (typeof session.expectedClosingCash === 'number' && session.expectedClosingCash >= 0) {
    docData.expectedClosingCash = session.expectedClosingCash;
  }

  return docData;
}

// =========================================================================
// REAL-TIME FIRESTORE SUBSCRIPTIONS (CACHED IN MEMORY & OFFLINE-PERSISTED)
// =========================================================================
export function subscribeToProdutos(
  onData: (items: Product[], hasPendingWrites: boolean) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'produtos';
  const q = query(collection(db, path), limit(1000));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Product)
        .sort((a, b) => {
          const na = parseInt(a.code || '', 10);
          const nb = parseInt(b.code || '', 10);
          if (!isNaN(na) && !isNaN(nb)) return na - nb;
          return (a.code || '').localeCompare(b.code || '', 'pt-BR');
        });
      onData(items, snap.metadata.hasPendingWrites);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

export function subscribeToClientes(
  onData: (items: Customer[], hasPendingWrites: boolean) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'clientes';
  const q = query(collection(db, path), limit(1000));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Customer)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
      onData(items, snap.metadata.hasPendingWrites);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

export function subscribeToVendas(
  onData: (items: CompletedSale[], hasPendingWrites: boolean) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'vendas';
  const q = query(collection(db, path), limit(1000));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as CompletedSale)
        .sort((a, b) => {
          const ta = (a as unknown as { createdAtIso?: string }).createdAtIso || a.date || '';
          const tb = (b as unknown as { createdAtIso?: string }).createdAtIso || b.date || '';
          return tb.localeCompare(ta);
        });
      onData(items, snap.metadata.hasPendingWrites);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

// =========================================================================
// RECEBIMENTOS (pagamentos de contas a receber)
// =========================================================================
export function serializeRecebimentoForFirestore(rec: Recebimento): Record<string, unknown> {
  const method =
    rec.method === 'pix' || rec.method === 'debito' || rec.method === 'credito' ? rec.method : 'dinheiro';
  const docData: Record<string, unknown> = {
    id: sanitizeDocId(rec.id, 'rec'),
    customerId: String(rec.customerId || '').slice(0, 128),
    customerName: String(rec.customerName || 'Cliente').slice(0, 160),
    amount: Math.round(Math.max(0, Number(rec.amount) || 0) * 100) / 100,
    method,
    date: String(rec.date || new Date().toISOString().split('T')[0]).slice(0, 20),
    timestamp: String(rec.timestamp || new Date().toLocaleString('pt-BR')).slice(0, 40),
    createdAtIso: new Date().toISOString()
  };
  if (rec.note && rec.note.trim()) {
    docData.note = rec.note.trim().slice(0, 200);
  }
  if (auth.currentUser?.uid) {
    docData.createdByUid = auth.currentUser.uid;
  }
  return docData;
}

export function subscribeToRecebimentos(
  onData: (items: Recebimento[]) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'recebimentos';
  const q = query(collection(db, path), limit(2000));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Recebimento)
        .sort((a, b) => (b.createdAtIso || b.date || '').localeCompare(a.createdAtIso || a.date || ''));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

export async function saveRecebimentoInFirestore(rec: Recebimento): Promise<void> {
  const id = sanitizeDocId(rec.id, 'rec');
  await awaitOfflineSafeWrite(
    setDoc(doc(db, 'recebimentos', id), serializeRecebimentoForFirestore({ ...rec, id })),
    OperationType.WRITE,
    `recebimentos/${id}`
  );
}

export async function deleteRecebimentoInFirestore(id: string): Promise<void> {
  const cleanId = sanitizeDocId(id, 'rec');
  await awaitOfflineSafeWrite(
    deleteDoc(doc(db, 'recebimentos', cleanId)),
    OperationType.DELETE,
    `recebimentos/${cleanId}`
  );
}

export function subscribeToSystemSettings(
  onData: (settings: SystemSettings) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'configuracoes/sistema';
  return onSnapshot(
    doc(db, 'configuracoes', 'sistema'),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.exists()) {
        const data = snap.data() as Partial<SystemSettings>;
        onData({
          tmModelUrl: normalizeModelBaseUrl(data.tmModelUrl || DEFAULT_TM_MODEL_URL),
          tmMinConfidence:
            typeof data.tmMinConfidence === 'number'
              ? data.tmMinConfidence
              : DEFAULT_TM_MIN_CONFIDENCE,
          tmConfirmSeconds:
            typeof data.tmConfirmSeconds === 'number'
              ? data.tmConfirmSeconds
              : DEFAULT_TM_CONFIRM_SECONDS,
          tmMinLeadMargin:
            typeof data.tmMinLeadMargin === 'number'
              ? data.tmMinLeadMargin
              : DEFAULT_TM_MIN_LEAD_MARGIN,
          updatedAt: data.updatedAt
        });
      } else {
        onData(DEFAULT_SYSTEM_SETTINGS);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

export function subscribeToCaixaSessoes(
  onData: (
    active: CashRegisterSession | null,
    closed: CashRegisterSession[],
    openSessions: CashRegisterSession[]
  ) => void,
  onError?: (err: Error) => void
): () => void {
  const path = 'caixa_sessoes';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      const all = snap.docs.map((d) => d.data() as CashRegisterSession);
      const openSessions = all.filter((s) => s.status === 'aberto');
      const closedSessions = all
        .filter((s) => s.status === 'fechado')
        .sort((a, b) => (b.id || '').localeCompare(a.id || ''));
      onData(openSessions[0] || null, closedSessions, openSessions);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError) onError(wrapped as Error);
      }
    }
  );
}

// =========================================================================
// ATOMIC SEQUENTIAL CODE PRODUCT CREATION & CRUD
// =========================================================================
export async function createProductAtomic(
  draftProduct: Product,
  existingProducts: Product[],
  useAutoSequentialCode: boolean
): Promise<Product> {
  const newId = sanitizeDocId(draftProduct.id, 'prod');
  const productRef = doc(db, 'produtos', newId);
  const counterRef = doc(db, 'configuracoes', 'contadores');
  const maxExisting = getMaxNumericCode(existingProducts);

  if (!useAutoSequentialCode && draftProduct.code.trim()) {
    const cleanProd: Product = { ...draftProduct, id: newId };
    const payload = serializeProdutoForFirestore(cleanProd);
    await awaitOfflineSafeWrite(setDoc(productRef, payload), OperationType.CREATE, `produtos/${newId}`);
    const parsedManual = parseInt(cleanProd.code.trim(), 10);
    if (!isNaN(parsedManual) && parsedManual > maxExisting) {
      await awaitOfflineSafeWrite(
        setDoc(
          counterRef,
          { ultimoCodigoProduto: parsedManual, updatedAt: new Date().toISOString() },
          { merge: true }
        ),
        OperationType.WRITE,
        'configuracoes/contadores'
      );
    }
    return cleanProd;
  }

  // When offline, skip waiting for online transaction retries and persist directly to local cache
  if (isNetworkUnavailable()) {
    const fallbackNum = maxExisting + 1;
    const formattedCode = formatSequentialCode(fallbackNum);
    const offlineProduct: Product = { ...draftProduct, id: newId, code: formattedCode };
    await awaitOfflineSafeWrite(
      setDoc(productRef, serializeProdutoForFirestore(offlineProduct)),
      OperationType.CREATE,
      `produtos/${newId}`
    );
    await awaitOfflineSafeWrite(
      setDoc(
        counterRef,
        { ultimoCodigoProduto: increment(1), updatedAt: new Date().toISOString() },
        { merge: true }
      ),
      OperationType.WRITE,
      'configuracoes/contadores'
    );
    return offlineProduct;
  }

  // Atomic transaction guarantees unique sequential codes (001, 002...) even across 2 PCs at once
  try {
    const assignedCode = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const currentCounter = counterSnap.exists()
        ? Number(counterSnap.data().ultimoCodigoProduto) || 0
        : 0;
      const nextNum = Math.max(currentCounter, maxExisting) + 1;
      const formattedCode = formatSequentialCode(nextNum);

      const finalProduct: Product = {
        ...draftProduct,
        id: newId,
        code: formattedCode
      };

      tx.set(
        counterRef,
        { ultimoCodigoProduto: nextNum, updatedAt: new Date().toISOString() },
        { merge: true }
      );
      tx.set(productRef, serializeProdutoForFirestore(finalProduct));
      return formattedCode;
    });

    return { ...draftProduct, id: newId, code: assignedCode };
  } catch (error: unknown) {
    const codeStr = (error as { code?: string })?.code || '';
    const msgStr = (error as { message?: string })?.message || '';
    const isOfflineErr =
      isNetworkUnavailable() ||
      codeStr === 'unavailable' ||
      codeStr === 'failed-precondition' ||
      msgStr.toLowerCase().includes('offline');

    if (isOfflineErr) {
      const fallbackNum = maxExisting + 1;
      const formattedCode = formatSequentialCode(fallbackNum);
      const offlineProduct: Product = { ...draftProduct, id: newId, code: formattedCode };
      await awaitOfflineSafeWrite(
        setDoc(productRef, serializeProdutoForFirestore(offlineProduct)),
        OperationType.CREATE,
        `produtos/${newId}`
      );
      await awaitOfflineSafeWrite(
        setDoc(
          counterRef,
          { ultimoCodigoProduto: increment(1), updatedAt: new Date().toISOString() },
          { merge: true }
        ),
        OperationType.WRITE,
        'configuracoes/contadores'
      );
      return offlineProduct;
    }

    handleFirestoreError(error, OperationType.WRITE, `produtos/${newId}`);
  }
}

export async function updateProductInFirestore(product: Product): Promise<void> {
  const id = sanitizeDocId(product.id, 'prod');
  const path = `produtos/${id}`;
  await awaitOfflineSafeWrite(
    setDoc(doc(db, 'produtos', id), serializeProdutoForFirestore({ ...product, id }), {
      merge: true
    }),
    OperationType.UPDATE,
    path
  );
}

export async function deleteProductInFirestore(id: string): Promise<void> {
  const cleanId = sanitizeDocId(id, 'prod');
  const path = `produtos/${cleanId}`;
  await awaitOfflineSafeWrite(deleteDoc(doc(db, 'produtos', cleanId)), OperationType.DELETE, path);
}

// =========================================================================
// CUSTOMERS CRUD
// =========================================================================
export async function saveCustomerInFirestore(customer: Customer): Promise<void> {
  const id = sanitizeDocId(customer.id, 'cust');
  const path = `clientes/${id}`;
  await awaitOfflineSafeWrite(
    setDoc(doc(db, 'clientes', id), serializeClienteForFirestore({ ...customer, id }), {
      merge: true
    }),
    OperationType.WRITE,
    path
  );
}

export async function deleteCustomerInFirestore(id: string): Promise<void> {
  const cleanId = sanitizeDocId(id, 'cust');
  const path = `clientes/${cleanId}`;
  await awaitOfflineSafeWrite(deleteDoc(doc(db, 'clientes', cleanId)), OperationType.DELETE, path);
}

// =========================================================================
// COMPLETE SALE (BATCHED WRITE: SALE + STOCK + CUSTOMER + CASH REGISTER)
// =========================================================================
export async function completeSaleInFirestore(params: {
  sale: CompletedSale;
  cart: CartItem[];
  products: Product[];
  customer?: Customer | null;
  purchaseRecord?: CustomerPurchase;
  updatedCashSession?: CashRegisterSession | null;
}): Promise<void> {
  const { sale, cart, products, customer, purchaseRecord, updatedCashSession } = params;
  const batch = writeBatch(db);

  // 1. Sale record (each line item preserved individually)
  const saleDocId = sanitizeDocId(sale.id, 'sale');
  batch.set(
    doc(db, 'vendas', saleDocId),
    serializeVendaForFirestore({ ...sale, id: saleDocId })
  );

  // 2. Aggregate quantity deduction per product ID (handles repeated product lines accurately)
  const qtyByProductId = new Map<string, number>();
  for (const item of cart) {
    qtyByProductId.set(
      item.product.id,
      (qtyByProductId.get(item.product.id) || 0) + item.quantity
    );
  }

  for (const [prodId, soldQty] of qtyByProductId.entries()) {
    const currentProd = products.find((p) => p.id === prodId);
    if (!currentProd) continue;
    const newQty = Math.max(0, parseFloat((currentProd.quantity - soldQty).toFixed(3)));
    let computedStatus: 'critico' | 'baixo' | 'estavel' = 'estavel';
    if (newQty <= (currentProd.unitType === 'un' ? 10 : 5)) {
      computedStatus = 'critico';
    } else if (newQty <= (currentProd.unitType === 'un' ? 30 : 15)) {
      computedStatus = 'baixo';
    }

    const updatedProd: Product = {
      ...currentProd,
      quantity: newQty,
      status: computedStatus
    };
    batch.set(
      doc(db, 'produtos', sanitizeDocId(prodId, 'prod')),
      serializeProdutoForFirestore(updatedProd),
      { merge: true }
    );
  }

  // 3. Linked customer purchase history
  if (customer && purchaseRecord) {
    const updatedCustomer: Customer = {
      ...customer,
      purchases: [purchaseRecord, ...(customer.purchases || [])].slice(0, 500)
    };
    batch.set(
      doc(db, 'clientes', sanitizeDocId(customer.id, 'cust')),
      serializeClienteForFirestore(updatedCustomer),
      { merge: true }
    );
  }

  // 4. Open Cash Register session movement
  if (updatedCashSession) {
    const sessionId = sanitizeDocId(updatedCashSession.id, 'cx');
    batch.set(
      doc(db, 'caixa_sessoes', sessionId),
      serializeCaixaSessaoForFirestore({ ...updatedCashSession, id: sessionId }),
      { merge: true }
    );
  }

  await awaitOfflineSafeWrite(batch.commit(), OperationType.WRITE, `vendas/${saleDocId}`);
}

// =========================================================================
// SYSTEM SETTINGS & CASH REGISTER
// =========================================================================
export async function saveSystemSettingsInFirestore(settings: SystemSettings): Promise<void> {
  const path = 'configuracoes/sistema';
  await awaitOfflineSafeWrite(
    setDoc(
      doc(db, 'configuracoes', 'sistema'),
      {
        tmModelUrl: normalizeModelBaseUrl(settings.tmModelUrl),
        tmMinConfidence: Math.min(100, Math.max(30, Math.round(settings.tmMinConfidence))),
        tmConfirmSeconds: Math.min(5, Math.max(0.2, Number(settings.tmConfirmSeconds) || 0.5)),
        tmMinLeadMargin: Math.min(80, Math.max(0, Math.round(settings.tmMinLeadMargin))),
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    ),
    OperationType.WRITE,
    path
  );
}

export async function saveCaixaSessaoInFirestore(session: CashRegisterSession): Promise<void> {
  const id = sanitizeDocId(session.id, 'cx');
  const path = `caixa_sessoes/${id}`;
  await awaitOfflineSafeWrite(
    setDoc(
      doc(db, 'caixa_sessoes', id),
      serializeCaixaSessaoForFirestore({ ...session, id }),
      { merge: true }
    ),
    OperationType.WRITE,
    path
  );
}

// =========================================================================
// CLEAR ALL FIRESTORE DATA (USER RESET ACTION)
// =========================================================================
export async function clearAllFirestoreData(): Promise<void> {
  const collections = ['produtos', 'clientes', 'vendas', 'caixa_sessoes'] as const;
  try {
    for (const colName of collections) {
      const snap = await getDocs(collection(db, colName));
      const docs = snap.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await setDoc(doc(db, 'configuracoes', 'contadores'), {
      ultimoCodigoProduto: 0,
      updatedAt: new Date().toISOString()
    });
    // Recebimentos: se as regras ainda não liberam essa coleção, ignora o erro
    try {
      const recSnap = await getDocs(collection(db, 'recebimentos'));
      for (let i = 0; i < recSnap.docs.length; i += 400) {
        const batch = writeBatch(db);
        recSnap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (recError) {
      console.warn('Recebimentos não foram apagados:', recError);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'all');
  }
}

// Zera vendas, caixas e contas a receber, mantendo produtos e clientes
export async function clearSalesAndCashInFirestore(): Promise<void> {
  try {
    for (const colName of ['vendas', 'caixa_sessoes'] as const) {
      const snap = await getDocs(collection(db, colName));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    try {
      const recSnap = await getDocs(collection(db, 'recebimentos'));
      for (let i = 0; i < recSnap.docs.length; i += 400) {
        const batch = writeBatch(db);
        recSnap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    } catch (recError) {
      console.warn('Recebimentos não foram apagados:', recError);
    }
    // Histórico de compras guardado dentro de cada cliente
    const clientes = await getDocs(collection(db, 'clientes'));
    for (let i = 0; i < clientes.docs.length; i += 400) {
      const batch = writeBatch(db);
      clientes.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, { purchases: [] }));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'vendas');
  }
}

// =========================================================================
// EXPORT / IMPORT BACKUP & LEGACY BROWSER DATA MIGRATION
// =========================================================================
export function readLegacyBrowserBackup(): Partial<SacolaoBackupPayload> | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawProds = localStorage.getItem('freshlogix_products');
    const rawCusts = localStorage.getItem('freshlogix_customers');
    const rawSales = localStorage.getItem('freshlogix_sales');
    const rawActiveCx = localStorage.getItem('freshlogix_cash_session');
    const rawClosedCx = localStorage.getItem('freshlogix_closed_cash_sessions');
    const rawModelUrl = localStorage.getItem(STORAGE_TM_MODEL_URL_KEY);
    const rawMinConf = localStorage.getItem(STORAGE_TM_MIN_CONFIDENCE_KEY);
    const rawConfSec = localStorage.getItem(STORAGE_TM_CONFIRM_SECONDS_KEY);
    const rawLead = localStorage.getItem(STORAGE_TM_MIN_LEAD_MARGIN_KEY);

    const products: Product[] = rawProds ? JSON.parse(rawProds) : [];
    const customers: Customer[] = rawCusts ? JSON.parse(rawCusts) : [];
    const sales: CompletedSale[] = rawSales ? JSON.parse(rawSales) : [];
    const active: CashRegisterSession | null =
      rawActiveCx && rawActiveCx !== 'null' ? JSON.parse(rawActiveCx) : null;
    const closed: CashRegisterSession[] = rawClosedCx ? JSON.parse(rawClosedCx) : [];

    const hasAnyData =
      products.length > 0 ||
      customers.length > 0 ||
      sales.length > 0 ||
      Boolean(active) ||
      closed.length > 0 ||
      Boolean(rawModelUrl);

    if (!hasAnyData) return null;

    return {
      products,
      customers,
      sales,
      settings: {
        tmModelUrl: rawModelUrl ? normalizeModelBaseUrl(rawModelUrl) : DEFAULT_TM_MODEL_URL,
        tmMinConfidence: rawMinConf ? parseFloat(rawMinConf) || DEFAULT_TM_MIN_CONFIDENCE : DEFAULT_TM_MIN_CONFIDENCE,
        tmConfirmSeconds: rawConfSec ? parseFloat(rawConfSec) || DEFAULT_TM_CONFIRM_SECONDS : DEFAULT_TM_CONFIRM_SECONDS,
        tmMinLeadMargin: rawLead ? parseFloat(rawLead) || DEFAULT_TM_MIN_LEAD_MARGIN : DEFAULT_TM_MIN_LEAD_MARGIN
      },
      cashSessions: { active, closed }
    };
  } catch {
    return null;
  }
}

export function buildBackupPayload(params: {
  products: Product[];
  customers: Customer[];
  sales: CompletedSale[];
  settings: SystemSettings;
  activeCashSession: CashRegisterSession | null;
  closedCashSessions: CashRegisterSession[];
}): SacolaoBackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    products: params.products,
    customers: params.customers,
    sales: params.sales,
    settings: params.settings,
    cashSessions: {
      active: params.activeCashSession,
      closed: params.closedCashSessions
    }
  };
}

export async function importBackupToFirestore(
  payload: Partial<SacolaoBackupPayload>,
  existingSaleIds: Set<string>,
  existingClosedSessionIds: Set<string> = new Set()
): Promise<{ productsCount: number; customersCount: number; salesCount: number }> {
  const products = Array.isArray(payload.products) ? payload.products : [];
  const customers = Array.isArray(payload.customers) ? payload.customers : [];
  const sales = Array.isArray(payload.sales) ? payload.sales : [];

  const allMutations: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];

  let maxCode = 0;
  for (let i = 0; i < products.length; i++) {
    const p = products[i];
    const cleanId = sanitizeDocId(p.id, `prod-imp-${i}`);
    const serialized = serializeProdutoForFirestore({ ...p, id: cleanId });
    const codeStr = String(serialized.code || '');
    if (/^\d+$/.test(codeStr)) {
      const n = parseInt(codeStr, 10);
      if (!isNaN(n) && n > maxCode) maxCode = n;
    }
    allMutations.push({ col: 'produtos', id: cleanId, data: serialized });
  }

  for (let i = 0; i < customers.length; i++) {
    const c = customers[i];
    const cleanId = sanitizeDocId(c.id, `cust-imp-${i}`);
    allMutations.push({
      col: 'clientes',
      id: cleanId,
      data: serializeClienteForFirestore({ ...c, id: cleanId })
    });
  }

  let importedSalesCount = 0;
  for (let i = 0; i < sales.length; i++) {
    const s = sales[i];
    const cleanId = sanitizeDocId(s.id, `sale-imp-${i}`);
    // Vendas are immutable once created; skip duplicates already in Firestore
    if (existingSaleIds.has(cleanId)) continue;
    importedSalesCount += 1;
    allMutations.push({
      col: 'vendas',
      id: cleanId,
      data: serializeVendaForFirestore({ ...s, id: cleanId })
    });
  }

  if (payload.cashSessions?.active) {
    const cx = payload.cashSessions.active;
    const cleanId = sanitizeDocId(cx.id, 'cx-active');
    if (!existingClosedSessionIds.has(cleanId)) {
      allMutations.push({
        col: 'caixa_sessoes',
        id: cleanId,
        data: serializeCaixaSessaoForFirestore({ ...cx, id: cleanId })
      });
    }
  }

  if (Array.isArray(payload.cashSessions?.closed)) {
    for (let i = 0; i < payload.cashSessions.closed.length; i++) {
      const cx = payload.cashSessions.closed[i];
      const cleanId = sanitizeDocId(cx.id, `cx-closed-${i}`);
      if (existingClosedSessionIds.has(cleanId)) continue;
      allMutations.push({
        col: 'caixa_sessoes',
        id: cleanId,
        data: serializeCaixaSessaoForFirestore({ ...cx, id: cleanId })
      });
    }
  }

  for (let i = 0; i < allMutations.length; i += 400) {
    const slice = allMutations.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const item of slice) {
      batch.set(doc(db, item.col, item.id), item.data);
    }
    await awaitOfflineSafeWrite(batch.commit(), OperationType.WRITE, 'importBackup');
  }

  if (payload.settings) {
    await saveSystemSettingsInFirestore(payload.settings);
  }

  const counterRef = doc(db, 'configuracoes', 'contadores');
  let existingCounter = 0;
  try {
    if (!isNetworkUnavailable()) {
      const counterSnap = await Promise.race([
        getDoc(counterRef),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500))
      ]);
      if (counterSnap && counterSnap.exists()) {
        existingCounter = Number(counterSnap.data().ultimoCodigoProduto) || 0;
      }
    }
  } catch {
    existingCounter = 0;
  }
  const nextCounter = Math.max(existingCounter, maxCode);
  await awaitOfflineSafeWrite(
    setDoc(
      counterRef,
      { ultimoCodigoProduto: nextCounter, updatedAt: new Date().toISOString() },
      { merge: true }
    ),
    OperationType.WRITE,
    'configuracoes/contadores'
  );

  return {
    productsCount: products.length,
    customersCount: customers.length,
    salesCount: importedSalesCount
  };
}
