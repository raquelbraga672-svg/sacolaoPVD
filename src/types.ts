/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Product {
  id: string;
  code: string;
  name: string;
  category: string;
  sku: string;
  barcode?: string;
  aiClassName?: string;
  pricePerKg: number;
  averageUnitPrice: number;
  supplier: string;
  suggestedExpirationDate: string;
  observations: string;
  active: boolean;
  freshness: number; // percentage (e.g., 85)
  quantity: number; // e.g., 4.5
  unitType: 'kg' | 'un';
  image?: string;
  status: 'critico' | 'baixo' | 'estavel';
}

export interface CartItem {
  id: string;
  product: Product;
  quantity: number; // weight or count
  total: number;
  customPrice?: number;
}

export interface DailyRevenue {
  day: string;
  amount: number;
}

export interface DashboardStats {
  soldToday: number;
  soldThisMonth: number;
  estimatedProfit: number;
}

export type PaymentMethodType = 'dinheiro' | 'pix' | 'debito' | 'credito' | 'conta_receber';

export interface CustomerPurchaseItem {
  productId: string;
  productCode?: string;
  productName: string;
  quantity: number;
  unitType: 'kg' | 'un';
  unitPrice: number;
  total: number;
  productImage?: string;
}

export type SaleItem = CustomerPurchaseItem;

export interface SystemSettings {
  tmModelUrl: string;
  tmMinConfidence: number;
  tmConfirmSeconds: number;
  tmMinLeadMargin: number;
  updatedAt?: string;
}

export interface CustomerPurchase {
  id: string;
  saleId: string;
  date: string;
  timestamp: string;
  items: CustomerPurchaseItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethodType;
}

export interface CompletedSale {
  id: string;
  saleId: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // DD/MM/YYYY HH:mm:ss
  items: SaleItem[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod: PaymentMethodType;
  cashReceived?: number;
  change?: number;
  customerId?: string | null;
  customerName?: string;
  customerAddress?: string;
  operatorName: string;
  registerSessionId?: string;
  status: 'concluida';
}

export interface CashMovement {
  id: string;
  type: 'abertura' | 'venda' | 'suprimento' | 'sangria' | 'fechamento';
  timestamp: string;
  description: string;
  amount: number;
  paymentMethod?: PaymentMethodType;
  saleId?: string;
  operatorName: string;
}

export interface CashRegisterSession {
  id: string;
  registerNumber: string;
  operatorName: string;
  status: 'aberto' | 'fechado';
  openedAt: string;
  closedAt?: string;
  openingBalance: number;
  countedClosingBalance?: number;
  expectedClosingCash?: number;
  movements: CashMovement[];
}

export interface CustomerAddress {
  street: string;
  number: string;
  complement?: string;
  neighborhood: string;
  city: string;
  state: string;
  zipCode?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  cpfCnpj?: string;
  address: CustomerAddress;
  notes?: string;
  createdAt: string;
  purchases: CustomerPurchase[];
}

export interface SacolaoBackupPayload {
  version: number;
  exportedAt: string;
  products: Product[];
  customers: Customer[];
  sales: CompletedSale[];
  settings: SystemSettings;
  cashSessions?: {
    active: CashRegisterSession | null;
    closed: CashRegisterSession[];
  };
}

// Pagamento recebido de uma cliente que comprou em "conta a receber"
export interface Recebimento {
  id: string;
  customerId: string;
  customerName: string;
  amount: number;
  method: 'dinheiro' | 'pix' | 'debito' | 'credito';
  date: string;
  timestamp: string;
  note?: string;
  createdByUid?: string;
  createdAtIso?: string;
}
