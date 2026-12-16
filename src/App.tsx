/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { onAuthStateChanged, signOut, User, EmailAuthProvider, reauthenticateWithCredential } from 'firebase/auth';
import {
  Product,
  CartItem,
  DashboardStats,
  Customer,
  CustomerPurchase,
  CompletedSale,
  CashRegisterSession,
  CashMovement,
  SystemSettings,
  SacolaoBackupPayload,
  Recebimento
} from './types';
import { auth } from './firebase';
import {
  DEFAULT_SYSTEM_SETTINGS,
  buildBackupPayload,
  clearSalesAndCashInFirestore,
  completeSaleInFirestore,
  createProductAtomic,
  deleteCustomerInFirestore,
  deleteProductInFirestore,
  deleteRecebimentoInFirestore,
  importBackupToFirestore,
  readLegacyBrowserBackup,
  saveCaixaSessaoInFirestore,
  saveCustomerInFirestore,
  saveRecebimentoInFirestore,
  saveSystemSettingsInFirestore,
  subscribeToCaixaSessoes,
  subscribeToClientes,
  subscribeToProdutos,
  subscribeToRecebimentos,
  subscribeToSystemSettings,
  subscribeToVendas,
  updateProductInFirestore
} from './services/firestoreStore';

import ErrorBoundary from './components/ErrorBoundary';
import LoginScreen from './components/LoginScreen';
import DashboardScreen from './components/DashboardScreen';
import PdvScreen from './components/PdvScreen';
import EstoqueScreen from './components/EstoqueScreen';
import ClientesScreen from './components/ClientesScreen';
import ContasReceberScreen from './components/ContasReceberScreen';

function downloadJsonFile(data: unknown, filename: string) {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SacolaoAppContent() {
  // Auth state (persisted locally via browserLocalPersistence)
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [user, setUser] = useState<User | null>(null);
  const [fatalFirestoreError, setFatalFirestoreError] = useState<Error | null>(null);

  // Network status for offline indicator
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingState, setPendingState] = useState<{
    produtos: boolean;
    clientes: boolean;
    vendas: boolean;
  }>({ produtos: false, clientes: false, vendas: false });

  // Navigation states
  const [activeTab, setActiveTab] = useState<string>('painel');
  const [clientesView, setClientesView] = useState<'lista' | 'receber'>('lista');
  const [isSidebarExpanded, setIsSidebarExpanded] = useState<boolean>(false);
  const [pdvCustomerId, setPdvCustomerId] = useState<string | null>(null);
  const [settingsTabTrigger, setSettingsTabTrigger] = useState<{
    tab: 'balanca' | 'teste' | 'ia' | 'dados';
    tick: number;
  } | null>(null);

  // Firestore-backed in-memory collections (real-time + offline persisted)
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<CompletedSale[]>([]);
  const [recebimentos, setRecebimentos] = useState<Recebimento[]>([]);
  const [recebimentosProblem, setRecebimentosProblem] = useState<boolean>(false);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [openCashSessions, setOpenCashSessions] = useState<CashRegisterSession[]>([]);
  // Cada computador escolhe qual caixa ele é (Caixa 01, Caixa 02...). Fica guardado neste computador.
  const [deviceRegister, setDeviceRegister] = useState<string>(() => {
    try {
      return localStorage.getItem('sacolao_caixa_dispositivo') || 'Caixa 01';
    } catch {
      return 'Caixa 01';
    }
  });
  const activeCashSession = useMemo(
    () => openCashSessions.find((s) => s.registerNumber === deviceRegister) || null,
    [openCashSessions, deviceRegister]
  );
  const handleChangeDeviceRegister = (name: string) => {
    setDeviceRegister(name);
    try {
      localStorage.setItem('sacolao_caixa_dispositivo', name);
    } catch {
      /* sem armazenamento local: vale só até fechar o sistema */
    }
  };
  const [closedCashSessions, setClosedCashSessions] = useState<CashRegisterSession[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);

  // Legacy browser backup detection
  const [legacyBackup, setLegacyBackup] = useState<Partial<SacolaoBackupPayload> | null>(() =>
    readLegacyBrowserBackup()
  );

  // Reset confirmation modal state
  const [isClearDataModalOpen, setIsClearDataModalOpen] = useState<boolean>(false);
  const [isClearingData, setIsClearingData] = useState<boolean>(false);
  const [clearPassword, setClearPassword] = useState<string>('');
  const [clearPasswordError, setClearPasswordError] = useState<string>('');

  // Global custom styled notification state
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info'; visible: boolean }>({
    message: '',
    type: 'success',
    visible: false
  });

  if (fatalFirestoreError) {
    throw fatalFirestoreError;
  }

  // Listen to browser online / offline events
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return () => unsubAuth();
  }, []);

  // Subscribe to Firestore collections in real time once authenticated
  useEffect(() => {
    if (!authReady || !user) {
      setProducts([]);
      setCustomers([]);
      setSales([]);
      setRecebimentos([]);
      setOpenCashSessions([]);
      setClosedCashSessions([]);
      setSystemSettings(DEFAULT_SYSTEM_SETTINGS);
      return;
    }

    const onSubError = (err: Error) => {
      setFatalFirestoreError(err);
    };

    const unsubProdutos = subscribeToProdutos((items, pending) => {
      setProducts(items);
      setPendingState((prev) => ({ ...prev, produtos: pending }));
    }, onSubError);

    const unsubClientes = subscribeToClientes((items, pending) => {
      setCustomers(items);
      setPendingState((prev) => ({ ...prev, clientes: pending }));
    }, onSubError);

    const unsubVendas = subscribeToVendas((items, pending) => {
      setSales(items);
      setPendingState((prev) => ({ ...prev, vendas: pending }));
    }, onSubError);

    // Recebimentos: se as regras do Firebase ainda não liberam a coleção, só avisa na própria aba
    const unsubRecebimentos = subscribeToRecebimentos(
      (items) => {
        setRecebimentos(items);
        setRecebimentosProblem(false);
      },
      () => setRecebimentosProblem(true)
    );

    const unsubSettings = subscribeToSystemSettings((nextSettings) => {
      setSystemSettings(nextSettings);
    }, onSubError);

    const unsubCaixa = subscribeToCaixaSessoes((_active, closed, openList) => {
      setOpenCashSessions(openList);
      setClosedCashSessions(closed);
    }, onSubError);

    return () => {
      unsubProdutos();
      unsubClientes();
      unsubVendas();
      unsubRecebimentos();
      unsubSettings();
      unsubCaixa();
    };
  }, [authReady, user]);

  // Trigger high-fidelity user toast feedback
  const triggerToast = (message: string, type: 'success' | 'info' = 'success') => {
    setToast({ message, type, visible: true });
    setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 4000);
  };

  // Compute dashboard statistics dynamically from Firestore sales
  const stats: DashboardStats = useMemo(() => {
    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];
    const localTodayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    const monthPrefix = localTodayIso.slice(0, 7);

    let soldToday = 0;
    let soldThisMonth = 0;

    for (const s of sales) {
      const amount = Number(s.total) || 0;
      if (s.date === todayIso || s.date === localTodayIso) {
        soldToday += amount;
      }
      if (s.date && s.date.startsWith(monthPrefix)) {
        soldThisMonth += amount;
      }
    }

    return {
      soldToday: parseFloat(soldToday.toFixed(2)),
      soldThisMonth: parseFloat(soldThisMonth.toFixed(2)),
      estimatedProfit: parseFloat((soldThisMonth * 0.35).toFixed(2))
    };
  }, [sales]);

  const hasPendingSync = pendingState.produtos || pendingState.clientes || pendingState.vendas;

  // =========================================================================
  // FIRESTORE CRUD HANDLERS
  // =========================================================================
  const handleSaveProduct = async (
    updatedProduct: Product,
    useAutoSequentialCode = false
  ): Promise<Product> => {
    const exists = products.some((p) => p.id === updatedProduct.id);
    if (exists) {
      await updateProductInFirestore(updatedProduct);
      return updatedProduct;
    }
    return createProductAtomic(updatedProduct, products, useAutoSequentialCode);
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      await deleteProductInFirestore(id);
    } catch (err) {
      setFatalFirestoreError(err as Error);
    }
  };

  const handleSaveCustomer = async (updatedCustomer: Customer) => {
    try {
      await saveCustomerInFirestore(updatedCustomer);
    } catch (err) {
      setFatalFirestoreError(err as Error);
    }
  };

  const handleDeleteCustomer = async (id: string) => {
    try {
      await deleteCustomerInFirestore(id);
    } catch (err) {
      setFatalFirestoreError(err as Error);
    }
  };

  const handleCompleteSale = async (
    sale: CompletedSale,
    customerId?: string | null,
    purchaseRecord?: CustomerPurchase
  ) => {
    const saleWithSession: CompletedSale = {
      ...sale,
      registerSessionId: activeCashSession?.status === 'aberto' ? activeCashSession.id : undefined,
      operatorName: activeCashSession?.operatorName || user?.email || sale.operatorName || 'Operador'
    };

    let updatedCashSession: CashRegisterSession | null = null;
    if (activeCashSession && activeCashSession.status === 'aberto') {
      const cashMovement: CashMovement = {
        id: `mov-${Date.now()}`,
        type: 'venda',
        timestamp: sale.timestamp,
        description: `Venda ${sale.saleId} • ${sale.customerName || 'Consumidor Final'}`,
        amount: sale.total,
        paymentMethod: sale.paymentMethod,
        saleId: sale.saleId,
        operatorName: saleWithSession.operatorName
      };
      updatedCashSession = {
        ...activeCashSession,
        movements: [...activeCashSession.movements, cashMovement]
      };
    }

    const linkedCustomer = customerId ? customers.find((c) => c.id === customerId) || null : null;

    try {
      await completeSaleInFirestore({
        sale: saleWithSession,
        cart,
        products,
        customer: linkedCustomer,
        purchaseRecord,
        updatedCashSession
      });
    } catch (err) {
      setFatalFirestoreError(err as Error);
    }
  };

  // Receber um pagamento de conta a receber
  const handleReceivePayment = async (input: {
    customerId: string;
    customerName: string;
    amount: number;
    method: Recebimento['method'];
    note: string;
  }): Promise<boolean> => {
    const now = new Date();
    const stamp = `${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })}`;
    const receipt: Recebimento = {
      id: `rec-${Date.now()}`,
      customerId: input.customerId,
      customerName: input.customerName,
      amount: input.amount,
      method: input.method,
      date: now.toISOString().split('T')[0],
      timestamp: stamp,
      ...(input.note.trim() ? { note: input.note.trim() } : {})
    };
    try {
      await saveRecebimentoInFirestore(receipt);
    } catch {
      triggerToast(
        'Não consegui salvar o recebimento. Confira se as regras do Firebase foram atualizadas e se há internet.',
        'info'
      );
      return false;
    }

    // Dinheiro recebido entra na gaveta do caixa aberto
    if (input.method === 'dinheiro' && activeCashSession && activeCashSession.status === 'aberto') {
      const movement: CashMovement = {
        id: `mov-${Date.now()}`,
        type: 'suprimento',
        timestamp: stamp,
        description: `Recebimento conta a receber • ${input.customerName}`,
        amount: input.amount,
        operatorName: activeCashSession.operatorName
      };
      try {
        await saveCaixaSessaoInFirestore({
          ...activeCashSession,
          movements: [...activeCashSession.movements, movement]
        });
      } catch (err) {
        setFatalFirestoreError(err as Error);
      }
    }

    triggerToast(
      `Recebido ${input.amount.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} de ${input.customerName}.`,
      'success'
    );
    return true;
  };

  const handleDeleteRecebimento = async (id: string) => {
    try {
      await deleteRecebimentoInFirestore(id);
      triggerToast('Pagamento apagado.', 'success');
    } catch {
      triggerToast('Não consegui apagar o pagamento.', 'info');
    }
  };

  // Duplicate a completed sale back into the PDV cart
  const handleDuplicateSale = (sale: CompletedSale, mode: 'replace' | 'append') => {
    const mappedItems: CartItem[] = sale.items.map((item, idx) => {
      const existingProduct = products.find((p) => p.id === item.productId);
      const productObj: Product = existingProduct || {
        id: item.productId,
        code: item.productCode || item.productId.replace(/\D/g, '').slice(-4) || String(900 + idx),
        name: item.productName,
        category: 'Hortifruti',
        sku: `REF-${item.productId.slice(-4).toUpperCase()}`,
        pricePerKg: item.unitPrice,
        averageUnitPrice: item.unitPrice,
        supplier: 'Sacolão PIMP',
        suggestedExpirationDate: new Date().toISOString().split('T')[0],
        observations: '',
        active: true,
        freshness: 90,
        quantity: 50,
        unitType: item.unitType,
        status: 'estavel'
      };

      return {
        id: `dup-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        product: productObj,
        quantity: item.quantity,
        total: item.total,
        customPrice: item.unitPrice
      };
    });

    if (mode === 'replace') {
      setCart(mappedItems);
      setPdvCustomerId(sale.customerId ?? null);
    } else {
      setCart((prev) => [...prev, ...mappedItems]);
      if (!pdvCustomerId && sale.customerId) {
        setPdvCustomerId(sale.customerId);
      }
    }

    setActiveTab('pdv');
    triggerToast(`Venda ${sale.saleId} duplicada no PDV! Confira os itens e finalize.`, 'success');
  };

  // Cash Register Actions (Abertura, Suprimento/Sangria, Fechamento)
  const handleOpenCashRegister = async (operatorName: string, openingBalance: number) => {
    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })}`;
    const newSession: CashRegisterSession = {
      id: `cx-${Date.now()}`,
      registerNumber: deviceRegister,
      operatorName,
      status: 'aberto',
      openedAt: formattedDate,
      openingBalance,
      movements: [
        {
          id: `mov-open-${Date.now()}`,
          type: 'abertura',
          timestamp: formattedDate,
          description: 'Abertura de caixa (Fundo de troco inicial)',
          amount: openingBalance,
          operatorName
        }
      ]
    };
    try {
      await saveCaixaSessaoInFirestore(newSession);
      triggerToast(
        `Caixa aberto com fundo inicial de R$ ${openingBalance.toFixed(2).replace('.', ',')}.`,
        'success'
      );
    } catch (err) {
      setFatalFirestoreError(err as Error);
    }
  };

  const handleRegisterCashMovement = async (
    type: 'suprimento' | 'sangria',
    amount: number,
    description: string
  ) => {
    if (!activeCashSession) return;
    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })}`;
    const newMov: CashMovement = {
      id: `mov-${Date.now()}`,
      type,
      timestamp: formattedDate,
      description,
      amount,
      operatorName: activeCashSession.operatorName
    };
    try {
      await saveCaixaSessaoInFirestore({
        ...activeCashSession,
        movements: [...activeCashSession.movements, newMov]
      });
      triggerToast(
        `${type === 'suprimento' ? 'Suprimento' : 'Sangria'} de R$ ${amount.toFixed(2).replace('.', ',')} registrado!`,
        'success'
      );
    } catch (err) {
      setFatalFirestoreError(err as Error);
    }
  };

  const handleCloseCashRegister = async (countedCash: number) => {
    if (!activeCashSession) return;
    const now = new Date();
    const formattedDate = `${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })}`;

    let cashSales = 0;
    let totalSuprimentos = 0;
    let totalSangrias = 0;
    activeCashSession.movements.forEach((m) => {
      if (m.type === 'venda' && m.paymentMethod === 'dinheiro') cashSales += m.amount;
      if (m.type === 'suprimento') totalSuprimentos += m.amount;
      if (m.type === 'sangria') totalSangrias += m.amount;
    });
    const expectedCash = parseFloat(
      (activeCashSession.openingBalance + cashSales + totalSuprimentos - totalSangrias).toFixed(2)
    );

    const closedSession: CashRegisterSession = {
      ...activeCashSession,
      status: 'fechado',
      closedAt: formattedDate,
      expectedClosingCash: expectedCash,
      countedClosingBalance: countedCash,
      movements: [
        ...activeCashSession.movements,
        {
          id: `mov-close-${Date.now()}`,
          type: 'fechamento',
          timestamp: formattedDate,
          description: `Fechamento de caixa • Contado: R$ ${countedCash.toFixed(2).replace('.', ',')}`,
          amount: countedCash,
          operatorName: activeCashSession.operatorName
        }
      ]
    };

    try {
      await saveCaixaSessaoInFirestore(closedSession);
      triggerToast('Caixa fechado e conferido com sucesso!', 'success');
    } catch (err) {
      setFatalFirestoreError(err as Error);
    }
  };

  // =========================================================================
  // EXPORT / IMPORT DATA & LEGACY BROWSER MIGRATION
  // =========================================================================
  const handleExportData = () => {
    const payload = buildBackupPayload({
      products,
      customers,
      sales,
      settings: systemSettings,
      activeCashSession,
      closedCashSessions
    });
    const dateStamp = new Date().toISOString().split('T')[0];
    downloadJsonFile(payload, `sacolao-pimp-backup-${dateStamp}.json`);
    triggerToast(
      `Backup exportado: ${products.length} produtos, ${customers.length} clientes e ${sales.length} vendas.`,
      'success'
    );
  };

  const handleImportData = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<SacolaoBackupPayload>;
      if (!parsed || typeof parsed !== 'object') {
        triggerToast('Arquivo de backup inválido.', 'info');
        return;
      }

      const existingSaleIds = new Set<string>(sales.map((s) => s.id));
      const existingClosedIds = new Set<string>(closedCashSessions.map((c) => c.id));
      const result = await importBackupToFirestore(parsed, existingSaleIds, existingClosedIds);
      triggerToast(
        `Importação concluída: ${result.productsCount} produtos, ${result.customersCount} clientes e ${result.salesCount} vendas novas enviados ao Firestore.`,
        'success'
      );
    } catch (error) {
      console.error('Erro ao importar backup:', error);
      triggerToast('Não foi possível importar o arquivo. Verifique se é um JSON válido.', 'info');
    }
  };

  const handleExportLegacyLocalData = () => {
    if (!legacyBackup) return;
    const dateStamp = new Date().toISOString().split('T')[0];
    downloadJsonFile(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        ...legacyBackup
      },
      `sacolao-pimp-dados-navegador-${dateStamp}.json`
    );
    triggerToast('Dados antigos deste navegador exportados com sucesso!', 'success');
  };

  const handleMigrateLegacyLocalData = async () => {
    if (!legacyBackup) return;
    try {
      const existingSaleIds = new Set<string>(sales.map((s) => s.id));
      const existingClosedIds = new Set<string>(closedCashSessions.map((c) => c.id));
      const result = await importBackupToFirestore(legacyBackup, existingSaleIds, existingClosedIds);
      [
        'freshlogix_products',
        'freshlogix_stats',
        'freshlogix_revenue',
        'freshlogix_customers',
        'freshlogix_sales',
        'freshlogix_cash_session',
        'freshlogix_closed_cash_sessions',
        'freshlogix_cart'
      ].forEach((key) => localStorage.removeItem(key));
      setLegacyBackup(null);
      triggerToast(
        `Migração concluída: ${result.productsCount} produtos, ${result.customersCount} clientes e ${result.salesCount} vendas salvos no Firestore!`,
        'success'
      );
    } catch (error) {
      console.error('Erro ao migrar dados locais:', error);
      triggerToast('Não foi possível migrar os dados locais. Tente novamente online.', 'info');
    }
  };

  // Adaptive Tab navigation
  const handleNavigate = (tab: string) => {
    setActiveTab(tab);
    setIsSidebarExpanded(false);
  };

  const handleOpenSettingsDados = () => {
    setActiveTab('pdv');
    setIsSidebarExpanded(false);
    setSettingsTabTrigger({ tab: 'dados', tick: Date.now() });
  };

  const handleConfirmClearSalesOnly = async () => {
    const current = auth.currentUser;
    if (!current || !current.email) {
      setClearPasswordError('Entre novamente no sistema e tente de novo.');
      return;
    }
    if (!clearPassword) {
      setClearPasswordError('Digite a senha para continuar.');
      return;
    }
    setIsClearingData(true);
    setClearPasswordError('');
    try {
      try {
        await reauthenticateWithCredential(current, EmailAuthProvider.credential(current.email, clearPassword));
      } catch {
        setClearPasswordError('Senha incorreta.');
        setIsClearingData(false);
        return;
      }
      setClearPassword('');
      await clearSalesAndCashInFirestore();
      setCart([]);
      setIsClearDataModalOpen(false);
      setIsSidebarExpanded(false);
      setActiveTab('painel');
      triggerToast('Vendas, caixa e contas a receber apagados. Produtos e clientes foram mantidos.', 'info');
    } catch (error) {
      console.error('Erro ao limpar vendas:', error);
      triggerToast('Não foi possível limpar as vendas. Verifique sua conexão.', 'info');
    } finally {
      setIsClearingData(false);
    }
  };


  const handleLogout = async () => {
    try {
      await signOut(auth);
      setCart([]);
      setPdvCustomerId(null);
      setIsSidebarExpanded(false);
    } catch {
      triggerToast('Erro ao encerrar sessão.', 'info');
    }
  };

  // =========================================================================
  // AUTH GATE
  // =========================================================================
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 gap-3">
        <div className="w-14 h-14 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-lg">
          <span className="material-symbols-outlined text-[30px] animate-spin">progress_activity</span>
        </div>
        <p className="text-sm font-bold text-slate-700">Carregando Sacolão PIMP...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen isOnline={isOnline} />;
  }

  return (
    <div className={activeTab === 'pdv' ? 'h-screen overflow-hidden bg-background flex flex-col' : 'min-h-screen bg-background flex flex-col'}>
      
      {/* FLOATING HAMBURGER ACTION BUTTON (Standalone at top-left) */}
      {!isSidebarExpanded && (
        <button
          type="button"
          onClick={() => setIsSidebarExpanded(true)}
          className="fixed top-4 left-4 z-50 w-12 h-12 bg-primary hover:bg-primary/90 text-white rounded-2xl shadow-lg shadow-primary/25 flex items-center justify-center transition-all active:scale-95 cursor-pointer border border-white/20 outline-none"
          title="Abrir menu"
          aria-label="Abrir menu de navegação"
        >
          <span className="material-symbols-outlined text-[24px]">menu</span>
        </button>
      )}

      {/* DISCREET ONLINE / OFFLINE TOP STATUS PILL ON NON-PDV TABS */}
      {activeTab !== 'pdv' && (!isOnline || hasPendingSync) && (
        <div className="fixed top-4 right-4 z-40">
          <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border shadow-sm backdrop-blur-sm ${
              isOnline
                ? 'bg-white/90 text-emerald-800 border-emerald-200'
                : 'bg-amber-50/95 text-amber-900 border-amber-300'
            }`}
            title={
              isOnline
                ? 'Conectado ao Firebase Firestore (sincronização automática ativa)'
                : 'Modo offline ativo: alterações salvas localmente e sincronizadas quando a internet voltar'
            }
          >
            <span
              className={`w-2 h-2 rounded-full ${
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
      )}

      {/* DRAWER BACKDROP */}
      {isSidebarExpanded && (
        <div
          onClick={() => setIsSidebarExpanded(false)}
          className="fixed inset-0 bg-slate-900/35 backdrop-blur-[2px] z-40 transition-opacity"
          aria-hidden="true"
        />
      )}

      {/* SLIDE-OVER NAVIGATION SIDEBAR DRAWER */}
      <aside className={`fixed left-0 top-0 h-full w-72 bg-white border-r border-outline-variant/30 shadow-2xl flex flex-col justify-between p-lg z-50 transition-transform duration-300 ease-in-out ${
        isSidebarExpanded ? 'translate-x-0' : '-translate-x-full pointer-events-none'
      }`}>
        <div className="space-y-lg">
          {/* Drawer Brand Header & Close Toggle */}
          <div className="flex items-center justify-between gap-3 px-1">
            <div className="flex items-center gap-3">
              <button 
                type="button"
                onClick={() => setIsSidebarExpanded(false)}
                className="w-10 h-10 bg-primary hover:bg-primary/90 text-white rounded-xl flex items-center justify-center shadow-md shadow-primary/20 transition-all cursor-pointer border-0 outline-none shrink-0"
                title="Fechar menu"
                aria-label="Fechar menu"
              >
                <span className="material-symbols-outlined text-[22px]">close</span>
              </button>
              <div className="flex flex-col">
                <span className="font-sans text-lg font-black tracking-tight text-primary whitespace-nowrap">Sacolão PIMP</span>
                <p className="text-[10px] font-sans font-bold text-on-surface-variant uppercase tracking-widest leading-none whitespace-nowrap">PDV E GESTÃO</p>
              </div>
            </div>
          </div>

          {/* Navigation Drawer Menu */}
          <nav className="flex flex-col gap-1 pt-4">
            <button 
              onClick={() => handleNavigate('painel')}
              className={`flex items-center gap-4 px-4 py-3.5 rounded-xl font-sans text-xs font-bold uppercase tracking-wider transition-all duration-200 cursor-pointer ${
                activeTab === 'painel' 
                  ? 'bg-primary/10 text-primary shadow-sm' 
                  : 'text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined shrink-0">account_balance_wallet</span>
              <span className="whitespace-nowrap">CAIXA</span>
            </button>

            <button 
              onClick={() => handleNavigate('pdv')}
              className={`flex items-center gap-4 px-4 py-3.5 rounded-xl font-sans text-xs font-bold uppercase tracking-wider transition-all duration-200 cursor-pointer ${
                activeTab === 'pdv' 
                  ? 'bg-primary/10 text-primary shadow-sm' 
                  : 'text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined shrink-0">point_of_sale</span>
              <span className="whitespace-nowrap">Ponto de Venda (PDV)</span>
            </button>

            <button 
              onClick={() => handleNavigate('estoque')}
              className={`flex items-center gap-4 px-4 py-3.5 rounded-xl font-sans text-xs font-bold uppercase tracking-wider transition-all duration-200 cursor-pointer ${
                activeTab === 'estoque'
                  ? 'bg-primary/10 text-primary shadow-sm' 
                  : 'text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined shrink-0">inventory_2</span>
              <span className="whitespace-nowrap">PRODUTOS</span>
            </button>

            <button 
              onClick={() => handleNavigate('clientes')}
              className={`flex items-center gap-4 px-4 py-3.5 rounded-xl font-sans text-xs font-bold uppercase tracking-wider transition-all duration-200 cursor-pointer ${
                activeTab === 'clientes'
                  ? 'bg-primary/10 text-primary shadow-sm' 
                  : 'text-on-surface-variant hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined shrink-0">group</span>
              <span className="whitespace-nowrap">Clientes</span>
            </button>


          </nav>
        </div>

        {/* Account, Backup & Data actions at bottom */}
        <div className="space-y-2 border-t border-outline-variant/20 pt-md">
          <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Operador conectado
            </span>
            <span className="block text-xs font-bold text-slate-700 truncate" title={user.email || ''}>
              {user.email || 'Usuário autenticado'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleOpenSettingsDados}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-lg font-sans text-xs font-semibold text-emerald-800 hover:bg-emerald-50 transition-all cursor-pointer"
          >
            <span className="material-symbols-outlined text-sm shrink-0">cloud_sync</span>
            <span className="whitespace-nowrap">Exportar / Importar Dados</span>
          </button>

          <button 
            type="button"
            onClick={() => setIsClearDataModalOpen(true)}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-lg font-sans text-xs font-semibold text-on-surface-variant hover:bg-zinc-100 hover:text-error transition-all cursor-pointer"
          >
            <span className="material-symbols-outlined text-sm shrink-0">delete_sweep</span>
            <span className="whitespace-nowrap">Limpar informações de vendas</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-lg font-sans text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-all cursor-pointer"
          >
            <span className="material-symbols-outlined text-sm shrink-0">logout</span>
            <span className="whitespace-nowrap">Sair da Conta</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTAINER CONTENT VIEWPORT */}
      <main className={`flex-1 min-h-0 transition-all ${
        activeTab === 'pdv' 
          ? 'max-w-full h-screen flex flex-col overflow-hidden pb-[62px] md:pb-0' 
          : 'pt-20 md:pt-7 pb-28 md:pb-12 pl-md pr-md md:pl-20 md:pr-lg w-full mx-auto max-w-[1360px]'
      }`}>
        {activeTab === 'painel' && (
          <DashboardScreen 
            sales={sales}
            activeCashSession={activeCashSession}
            closedCashSessions={closedCashSessions}
            onOpenCashRegister={handleOpenCashRegister}
            deviceRegister={deviceRegister}
            onChangeDeviceRegister={handleChangeDeviceRegister}
            openRegisterNames={openCashSessions.map((s) => s.registerNumber)}
            onRegisterCashMovement={handleRegisterCashMovement}
            onCloseCashRegister={handleCloseCashRegister}
            currentCartCount={cart.length}
            onDuplicateSale={handleDuplicateSale}
            onNavigate={handleNavigate}
            onToast={triggerToast}
          />
        )}

        {activeTab === 'pdv' && (
          <PdvScreen 
            products={products}
            cart={cart}
            customers={customers}
            systemSettings={systemSettings}
            onSaveSystemSettings={saveSystemSettingsInFirestore}
            isOnline={isOnline}
            hasPendingSync={hasPendingSync}
            onExportData={handleExportData}
            onImportData={handleImportData}
            hasLegacyLocalData={Boolean(legacyBackup)}
            onExportLegacyLocalData={handleExportLegacyLocalData}
            onMigrateLegacyLocalData={handleMigrateLegacyLocalData}
            externalSettingsTabTrigger={settingsTabTrigger}
            selectedCustomerId={pdvCustomerId}
            onSelectCustomerId={setPdvCustomerId}
            onSaveCustomer={handleSaveCustomer}
            onUpdateCart={setCart}
            onCompleteSale={handleCompleteSale}
            onToast={triggerToast}
            onNavigate={handleNavigate}
            isSidebarExpanded={isSidebarExpanded}
            onToggleSidebar={() => setIsSidebarExpanded(!isSidebarExpanded)}
          />
        )}

        {activeTab === 'estoque' && (
          <EstoqueScreen 
            products={products}
            onSaveProduct={handleSaveProduct}
            onDeleteProduct={handleDeleteProduct}
            onToast={triggerToast}
          />
        )}

        {activeTab === 'clientes' && (
          <>
            <div className="flex gap-2 px-4 md:px-6 pt-4">
              {([
                { id: 'lista', label: 'Clientes' },
                { id: 'receber', label: 'Contas a receber' }
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setClientesView(opt.id)}
                  className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer transition-colors ${
                    clientesView === opt.id
                      ? 'bg-primary text-white shadow-sm'
                      : 'bg-white text-on-surface-variant border border-outline-variant/40 hover:bg-surface-container-high'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {clientesView === 'lista' ? (
              <ClientesScreen
                customers={customers}
                onSaveCustomer={handleSaveCustomer}
                onDeleteCustomer={handleDeleteCustomer}
                onToast={triggerToast}
              />
            ) : (
              <ContasReceberScreen
                sales={sales}
                customers={customers}
                recebimentos={recebimentos}
                rulesProblem={recebimentosProblem}
                onReceive={handleReceivePayment}
                onDeleteRecebimento={handleDeleteRecebimento}
                onToast={triggerToast}
              />
            )}
          </>
        )}
      </main>

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav className="md:hidden fixed bottom-0 left-0 w-full bg-white border-t border-outline-variant/30 flex justify-around items-center py-2.5 px-1 z-50 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] rounded-t-xl">
        <button 
          onClick={() => handleNavigate('painel')}
          className={`flex flex-col items-center justify-center p-1.5 rounded-lg transition-transform active:scale-95 cursor-pointer ${
            activeTab === 'painel' ? 'text-primary' : 'text-on-surface-variant'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]" style={activeTab === 'painel' ? { fontVariationSettings: "'FILL' 1" } : undefined}>account_balance_wallet</span>
          <span className="text-[10px] font-sans font-bold uppercase mt-0.5">CAIXA</span>
        </button>

        <button 
          onClick={() => handleNavigate('pdv')}
          className={`flex flex-col items-center justify-center p-1.5 rounded-lg transition-transform active:scale-95 cursor-pointer ${
            activeTab === 'pdv' ? 'text-primary' : 'text-on-surface-variant'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]" style={activeTab === 'pdv' ? { fontVariationSettings: "'FILL' 1" } : undefined}>point_of_sale</span>
          <span className="text-[10px] font-sans font-bold uppercase mt-0.5">PDV</span>
        </button>

        <button 
          onClick={() => handleNavigate('estoque')}
          className={`flex flex-col items-center justify-center p-1.5 rounded-lg transition-transform active:scale-95 cursor-pointer ${
            activeTab === 'estoque' ? 'text-primary' : 'text-on-surface-variant'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]" style={activeTab === 'estoque' ? { fontVariationSettings: "'FILL' 1" } : undefined}>inventory_2</span>
          <span className="text-[10px] font-sans font-bold uppercase mt-0.5">PRODUTOS</span>
        </button>

        <button 
          onClick={() => handleNavigate('clientes')}
          className={`flex flex-col items-center justify-center p-1.5 rounded-lg transition-transform active:scale-95 cursor-pointer ${
            activeTab === 'clientes' ? 'text-primary' : 'text-on-surface-variant'
          }`}
        >
          <span className="material-symbols-outlined text-[20px]" style={activeTab === 'clientes' ? { fontVariationSettings: "'FILL' 1" } : undefined}>group</span>
          <span className="text-[10px] font-sans font-bold uppercase mt-0.5">Clientes</span>
        </button>


      </nav>

      {/* CLEAR ALL DATA CONFIRMATION MODAL */}
      {isClearDataModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[90] p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleConfirmClearSalesOnly();
            }}
            className="bg-white rounded-2xl shadow-2xl border border-rose-200 max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center gap-3 text-rose-700">
              <span className="material-symbols-outlined text-[28px]">warning</span>
              <h3 className="text-lg font-black text-slate-900">Limpar informações de vendas?</h3>
            </div>
            <p className="text-sm text-slate-600 leading-relaxed">
              Isso apaga as vendas, os caixas e as contas a receber, e zera o histórico de compras dos clientes. Seus <strong>produtos e clientes continuam salvos</strong>. Faça um backup em <strong>Exportar dados</strong> antes.
            </p>
            <div className="space-y-1">
              <label htmlFor="clear-password" className="block text-xs font-bold text-slate-600 uppercase tracking-wider">
                Senha de acesso
              </label>
              <input
                id="clear-password"
                type="password"
                autoComplete="current-password"
                autoFocus
                value={clearPassword}
                onChange={(e) => {
                  setClearPassword(e.target.value);
                  setClearPasswordError('');
                }}
                className="w-full bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 text-sm outline-none focus:border-rose-500 focus:ring-2 focus:ring-rose-500/15"
              />
              {clearPasswordError && (
                <p className="text-xs font-bold text-rose-700">{clearPasswordError}</p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isClearingData}
                onClick={() => {
                  setIsClearDataModalOpen(false);
                  setClearPassword('');
                  setClearPasswordError('');
                }}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isClearingData || !clearPassword}
                className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-black text-sm cursor-pointer"
              >
                {isClearingData ? 'Limpando...' : 'Limpar vendas e caixa'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* OVERLAY GLOBAL TOAST */}
      <div className={`fixed top-4 right-4 z-[100] p-4 rounded-xl shadow-xl flex items-center gap-3 transition-all duration-300 transform border ${
        toast.visible ? 'opacity-100 translate-x-0 scale-100' : 'opacity-0 translate-x-4 scale-95 pointer-events-none'
      } ${
        toast.type === 'success' 
          ? 'bg-primary text-on-primary border-primary-container/20' 
          : 'bg-zinc-850 text-white border-zinc-700'
      }`}>
        <span className="material-symbols-outlined text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>
          {toast.type === 'success' ? 'check_circle' : 'info'}
        </span>
        <span className="font-sans text-xs md:text-sm font-semibold pr-2">{toast.message}</span>
        <button 
          onClick={() => setToast(prev => ({ ...prev, visible: false }))}
          className="text-white/60 hover:text-white cursor-pointer ml-auto"
        >
          <span className="material-symbols-outlined text-sm">close</span>
        </button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SacolaoAppContent />
    </ErrorBoundary>
  );
}
