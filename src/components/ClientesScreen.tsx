/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { Customer, CustomerPurchase } from '../types';

interface ClientesScreenProps {
  customers: Customer[];
  onSaveCustomer: (customer: Customer) => void;
  onDeleteCustomer: (id: string) => void;
  onToast: (msg: string, type: 'success' | 'info') => void;
}

interface CustomerFormState {
  id?: string;
  name: string;
  phone: string;
  email: string;
  cpfCnpj: string;
  zipCode: string;
  street: string;
  number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  notes: string;
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  phone: '',
  email: '',
  cpfCnpj: '',
  zipCode: '',
  street: '',
  number: '',
  complement: '',
  neighborhood: '',
  city: 'São Paulo',
  state: 'SP',
  notes: ''
};

const PAYMENT_LABELS: Record<CustomerPurchase['paymentMethod'], string> = {
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Cartão Débito',
  credito: 'Cartão Crédito',
  conta_receber: 'Conta a receber'
};

export default function ClientesScreen({
  customers,
  onSaveCustomer,
  onDeleteCustomer,
  onToast
}: ClientesScreenProps) {
  const [search, setSearch] = useState<string>('');
  const [isFormModalOpen, setIsFormModalOpen] = useState<boolean>(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [formState, setFormState] = useState<CustomerFormState>(EMPTY_FORM);

  const [historyCustomerId, setHistoryCustomerId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);

  const historyCustomer = useMemo(
    () => customers.find(c => c.id === historyCustomerId) || null,
    [customers, historyCustomerId]
  );

  // Filtered list of customers
  const filteredCustomers = useMemo(() => {
    if (!search.trim()) return customers;
    const q = search.toLowerCase();
    return customers.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      (c.cpfCnpj && c.cpfCnpj.toLowerCase().includes(q)) ||
      (c.email && c.email.toLowerCase().includes(q)) ||
      c.address.street.toLowerCase().includes(q) ||
      c.address.neighborhood.toLowerCase().includes(q) ||
      c.address.city.toLowerCase().includes(q)
    );
  }, [customers, search]);

  // Global stats
  const totalCustomers = customers.length;
  const totalPurchasesCount = useMemo(
    () => customers.reduce((acc, c) => acc + c.purchases.length, 0),
    [customers]
  );
  const totalRevenueFromCustomers = useMemo(
    () => customers.reduce((acc, c) => acc + c.purchases.reduce((s, p) => s + p.total, 0), 0),
    [customers]
  );

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormState(EMPTY_FORM);
    setIsFormModalOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormState({
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      email: customer.email || '',
      cpfCnpj: customer.cpfCnpj || '',
      zipCode: customer.address.zipCode || '',
      street: customer.address.street,
      number: customer.address.number,
      complement: customer.address.complement || '',
      neighborhood: customer.address.neighborhood,
      city: customer.address.city,
      state: customer.address.state,
      notes: customer.notes || ''
    });
    setIsFormModalOpen(true);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) {
      onToast('Informe o nome completo do cliente.', 'info');
      return;
    }
    if (!formState.phone.trim()) {
      onToast('Informe o telefone ou WhatsApp do cliente.', 'info');
      return;
    }

    const nowDate = new Date().toISOString().split('T')[0];

    const customerToSave: Customer = {
      id: editingCustomer ? editingCustomer.id : `cust-${Date.now()}`,
      name: formState.name.trim(),
      phone: formState.phone.trim(),
      email: formState.email.trim() || undefined,
      cpfCnpj: formState.cpfCnpj.trim() || undefined,
      address: {
        zipCode: formState.zipCode.trim() || undefined,
        street: formState.street.trim() || 'Não informado',
        number: formState.number.trim() || 'S/N',
        complement: formState.complement.trim() || undefined,
        neighborhood: formState.neighborhood.trim() || 'Não informado',
        city: formState.city.trim() || 'Não informada',
        state: formState.state.trim().toUpperCase() || 'SP'
      },
      notes: formState.notes.trim() || undefined,
      createdAt: editingCustomer ? editingCustomer.createdAt : nowDate,
      purchases: editingCustomer ? editingCustomer.purchases : []
    };

    onSaveCustomer(customerToSave);
    setIsFormModalOpen(false);
    setEditingCustomer(null);
    onToast(
      editingCustomer
        ? `Dados de "${customerToSave.name}" atualizados com sucesso!`
        : `Cliente "${customerToSave.name}" cadastrado com sucesso!`,
      'success'
    );
  };

  const formatAddress = (c: Customer) => {
    const parts = [
      `${c.address.street}${c.address.number ? `, ${c.address.number}` : ''}`,
      c.address.complement,
      c.address.neighborhood,
      `${c.address.city} - ${c.address.state}`,
      c.address.zipCode ? `CEP ${c.address.zipCode}` : null
    ].filter(Boolean);
    return parts.join(' • ');
  };

  return (
    <div className="space-y-6 md:space-y-8 p-4 md:p-6 animate-fade-in">
      {/* Top Action Bar & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 group">
          <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant group-focus-within:text-primary transition-colors">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-12 pr-10 h-14 bg-white rounded-xl border border-outline-variant/50 focus:border-primary focus:ring-4 focus:ring-primary/15 transition-all text-sm outline-none shadow-sm font-sans"
            placeholder="Buscar cliente por nome, telefone, CPF/CNPJ, bairro ou endereço..."
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 hover:bg-surface-container-high p-1.5 rounded-full text-on-surface-variant cursor-pointer"
            >
              <span className="material-symbols-outlined text-sm">close</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="h-14 px-6 bg-primary hover:bg-primary-container text-white rounded-xl font-sans font-bold text-sm flex items-center justify-center gap-2 shadow-md shadow-primary/20 transition-all cursor-pointer shrink-0 active:scale-[0.99]"
        >
          <span className="material-symbols-outlined text-[22px]">person_add</span>
          <span>Adicionar Cliente</span>
        </button>
      </div>

      {/* Stats Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-outline-variant/30 p-4 flex items-center gap-4 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
            <span className="material-symbols-outlined text-[26px]">groups</span>
          </div>
          <div>
            <p className="text-[11px] font-sans text-on-surface-variant font-bold uppercase tracking-wider">Clientes Cadastrados</p>
            <p className="text-2xl font-sans font-black text-on-surface">{totalCustomers}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-outline-variant/30 p-4 flex items-center gap-4 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center text-emerald-700 shrink-0">
            <span className="material-symbols-outlined text-[26px]">shopping_bag</span>
          </div>
          <div>
            <p className="text-[11px] font-sans text-on-surface-variant font-bold uppercase tracking-wider">Compras Registradas</p>
            <p className="text-2xl font-sans font-black text-on-surface">{totalPurchasesCount}</p>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-outline-variant/30 p-4 flex items-center gap-4 shadow-sm">
          <div className="w-12 h-12 rounded-xl bg-amber-100 flex items-center justify-center text-amber-800 shrink-0">
            <span className="material-symbols-outlined text-[26px]">payments</span>
          </div>
          <div>
            <p className="text-[11px] font-sans text-on-surface-variant font-bold uppercase tracking-wider">Total em Compras</p>
            <p className="text-2xl font-sans font-black font-mono text-emerald-800">
              R$ {totalRevenueFromCustomers.toFixed(2).replace('.', ',')}
            </p>
          </div>
        </div>
      </div>

      {/* Customers List */}
      {filteredCustomers.length === 0 ? (
        <div className="bg-white rounded-2xl border border-outline-variant/30 p-12 text-center shadow-sm">
          <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mx-auto mb-4">
            <span className="material-symbols-outlined text-[36px]">person_search</span>
          </div>
          <h3 className="text-lg font-bold text-slate-800 mb-1">
            {customers.length === 0 ? 'Nenhum cliente cadastrado ainda' : 'Nenhum cliente encontrado na busca'}
          </h3>
          <p className="text-sm text-slate-500 mb-5">
            {customers.length === 0
              ? 'Clique em "Adicionar Cliente" para cadastrar endereço, contato e salvar o histórico de compras.'
              : 'Tente buscar por outro nome, telefone ou endereço.'}
          </p>
          {customers.length === 0 && (
            <button
              type="button"
              onClick={openAddModal}
              className="px-5 py-2.5 bg-primary hover:bg-primary-container text-white rounded-xl font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">person_add</span>
              <span>Cadastrar Primeiro Cliente</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredCustomers.map(customer => {
            const totalSpent = customer.purchases.reduce((sum, p) => sum + p.total, 0);
            const lastPurchase = customer.purchases[0];
            const initials = customer.name
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map(n => n[0].toUpperCase())
              .join('');

            return (
              <div
                key={customer.id}
                className="bg-white rounded-2xl border border-outline-variant/30 p-5 shadow-sm hover:shadow-md hover:border-emerald-300 transition-all flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-12 h-12 rounded-xl bg-emerald-100 text-emerald-800 font-black text-base flex items-center justify-center shrink-0">
                        {initials || 'CL'}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-lg font-black text-slate-900 truncate">{customer.name}</h3>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 mt-0.5">
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <span className="material-symbols-outlined text-[15px] text-emerald-600">call</span>
                            {customer.phone}
                          </span>
                          {customer.cpfCnpj && (
                            <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                              <span className="material-symbols-outlined text-[15px]">badge</span>
                              {customer.cpfCnpj}
                            </span>
                          )}
                          {customer.email && (
                            <span className="inline-flex items-center gap-1 text-slate-500 truncate">
                              <span className="material-symbols-outlined text-[15px]">mail</span>
                              {customer.email}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Gasto</span>
                      <span className="text-lg font-black font-mono text-emerald-700">
                        R$ {totalSpent.toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                  </div>

                  {/* Full Address Box */}
                  <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80 text-xs text-slate-700 flex items-start gap-2">
                    <span className="material-symbols-outlined text-[18px] text-emerald-700 shrink-0 mt-0.5">location_on</span>
                    <div className="leading-relaxed">
                      <span className="font-bold text-slate-800 block text-[11px] uppercase tracking-wider mb-0.5">Endereço</span>
                      <span>{formatAddress(customer)}</span>
                    </div>
                  </div>

                  {/* Notes if available */}
                  {customer.notes && (
                    <div className="text-xs text-slate-600 bg-amber-50/70 border border-amber-200/70 rounded-lg px-3 py-2 flex items-start gap-2">
                      <span className="material-symbols-outlined text-[16px] text-amber-700 shrink-0 mt-0.5">sticky_note_2</span>
                      <span>{customer.notes}</span>
                    </div>
                  )}
                </div>

                {/* Card Footer: Purchase stats & action buttons */}
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold px-2.5 py-1 rounded-lg">
                      {customer.purchases.length} {customer.purchases.length === 1 ? 'compra' : 'compras'}
                    </span>
                    {lastPurchase && (
                      <span className="text-slate-500">
                        Última: <strong className="text-slate-700">{lastPurchase.timestamp.split(' ')[0]}</strong>
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setHistoryCustomerId(customer.id)}
                      className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                    >
                      <span className="material-symbols-outlined text-[16px]">receipt_long</span>
                      <span>Ver Compras</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(customer)}
                      className="px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      title="Editar informações do cliente"
                    >
                      <span className="material-symbols-outlined text-[16px]">edit</span>
                      <span>Editar</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(customer)}
                      className="p-2 rounded-lg bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 cursor-pointer transition-colors"
                      title="Excluir cliente"
                    >
                      <span className="material-symbols-outlined text-[18px]">delete</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: ADICIONAR / EDITAR CLIENTE                                       */}
      {/* ========================================================================= */}
      {isFormModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="p-5 bg-emerald-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[24px]">
                  {editingCustomer ? 'edit_note' : 'person_add'}
                </span>
                <h3 className="text-xl font-black">
                  {editingCustomer ? 'Editar Cliente' : 'Adicionar Novo Cliente'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFormModalOpen(false)}
                className="w-9 h-9 rounded-lg hover:bg-emerald-800 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleSubmitForm} className="p-6 overflow-y-auto space-y-5">
              {/* Section 1: Personal Data */}
              <div className="space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-emerald-800 border-b border-emerald-100 pb-1.5 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">person</span>
                  Dados Principais
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Nome Completo / Razão Social *
                    </label>
                    <input
                      type="text"
                      required
                      autoFocus
                      placeholder="Ex: Ana Paula Ferreira"
                      value={formState.name}
                      onChange={(e) => setFormState(prev => ({ ...prev, name: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Telefone / WhatsApp *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="(11) 99999-9999"
                      value={formState.phone}
                      onChange={(e) => setFormState(prev => ({ ...prev, phone: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      CPF ou CNPJ
                    </label>
                    <input
                      type="text"
                      placeholder="000.000.000-00"
                      value={formState.cpfCnpj}
                      onChange={(e) => setFormState(prev => ({ ...prev, cpfCnpj: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      E-mail
                    </label>
                    <input
                      type="email"
                      placeholder="cliente@email.com"
                      value={formState.email}
                      onChange={(e) => setFormState(prev => ({ ...prev, email: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Full Address */}
              <div className="space-y-3">
                <h4 className="text-xs font-black uppercase tracking-wider text-emerald-800 border-b border-emerald-100 pb-1.5 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">location_on</span>
                  Endereço Completo
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-6 gap-3.5">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">CEP</label>
                    <input
                      type="text"
                      placeholder="00000-000"
                      value={formState.zipCode}
                      onChange={(e) => setFormState(prev => ({ ...prev, zipCode: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Rua / Avenida</label>
                    <input
                      type="text"
                      placeholder="Ex: Rua das Laranjeiras"
                      value={formState.street}
                      onChange={(e) => setFormState(prev => ({ ...prev, street: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Número</label>
                    <input
                      type="text"
                      placeholder="123"
                      value={formState.number}
                      onChange={(e) => setFormState(prev => ({ ...prev, number: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div className="md:col-span-4">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Complemento</label>
                    <input
                      type="text"
                      placeholder="Apto, Bloco, Casa, Ponto de referência"
                      value={formState.complement}
                      onChange={(e) => setFormState(prev => ({ ...prev, complement: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Bairro</label>
                    <input
                      type="text"
                      placeholder="Centro"
                      value={formState.neighborhood}
                      onChange={(e) => setFormState(prev => ({ ...prev, neighborhood: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div className="md:col-span-3">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Cidade</label>
                    <input
                      type="text"
                      placeholder="São Paulo"
                      value={formState.city}
                      onChange={(e) => setFormState(prev => ({ ...prev, city: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>

                  <div className="md:col-span-1">
                    <label className="block text-xs font-bold text-slate-700 mb-1">UF</label>
                    <input
                      type="text"
                      maxLength={2}
                      placeholder="SP"
                      value={formState.state}
                      onChange={(e) => setFormState(prev => ({ ...prev, state: e.target.value.toUpperCase() }))}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-bold uppercase text-center focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Notes */}
              <div className="space-y-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-emerald-800 border-b border-emerald-100 pb-1.5 flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px]">notes</span>
                  Outras Informações / Observações
                </h4>
                <textarea
                  rows={2}
                  placeholder="Preferências do cliente, horários de entrega, observações de atendimento..."
                  value={formState.notes}
                  onChange={(e) => setFormState(prev => ({ ...prev, notes: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-medium focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 outline-none resize-none"
                />
              </div>

              {/* Modal Footer Buttons */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm shadow-md cursor-pointer flex items-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[18px]">save</span>
                  <span>{editingCustomer ? 'Salvar Alterações' : 'Salvar Cliente'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: HISTÓRICO DE COMPRAS DO CLIENTE                                  */}
      {/* ========================================================================= */}
      {historyCustomer && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="p-5 bg-emerald-700 text-white flex items-center justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[24px]">receipt_long</span>
                  <h3 className="text-xl font-black truncate">Histórico de Compras — {historyCustomer.name}</h3>
                </div>
                <p className="text-xs text-emerald-100 mt-0.5 truncate">
                  {historyCustomer.phone} • {formatAddress(historyCustomer)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryCustomerId(null)}
                className="w-9 h-9 rounded-lg hover:bg-emerald-800 text-white/80 hover:text-white flex items-center justify-center cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1 bg-slate-50">
              {/* Customer KPI Summary */}
              {(() => {
                const total = historyCustomer.purchases.reduce((s, p) => s + p.total, 0);
                const count = historyCustomer.purchases.length;
                const avg = count > 0 ? total / count : 0;
                return (
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Compras Feitas</span>
                      <span className="text-xl font-black text-slate-900">{count}</span>
                    </div>
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Acumulado</span>
                      <span className="text-xl font-black font-mono text-emerald-700">
                        R$ {total.toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Ticket Médio</span>
                      <span className="text-xl font-black font-mono text-slate-800">
                        R$ {avg.toFixed(2).replace('.', ',')}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Purchases List */}
              {historyCustomer.purchases.length === 0 ? (
                <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
                  <span className="material-symbols-outlined text-[42px] text-slate-300 mb-2">shopping_basket</span>
                  <p className="text-base font-bold text-slate-700">Este cliente ainda não possui compras salvas.</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Ao finalizar uma venda no PDV e selecionar este cliente, a compra aparecerá aqui automaticamente.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {historyCustomer.purchases.map(purchase => (
                    <div key={purchase.id} className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                      <div className="px-4 py-3 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono font-black text-xs bg-emerald-700 text-white px-2.5 py-1 rounded-md">
                            {purchase.saleId}
                          </span>
                          <span className="text-xs font-bold text-slate-700">{purchase.timestamp}</span>
                          <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-white border border-slate-300 text-slate-600">
                            {PAYMENT_LABELS[purchase.paymentMethod]}
                          </span>
                        </div>
                        <span className="text-lg font-black font-mono text-emerald-700">
                          R$ {purchase.total.toFixed(2).replace('.', ',')}
                        </span>
                      </div>

                      <div className="p-3.5 divide-y divide-slate-100">
                        {purchase.items.map((item, idx) => (
                          <div key={`${purchase.id}-item-${idx}`} className="py-1.5 flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-slate-800">{item.productName}</span>
                              <span className="text-slate-500 font-mono">
                                ({item.quantity} {item.unitType} × R$ {item.unitPrice.toFixed(2).replace('.', ',')})
                              </span>
                            </div>
                            <span className="font-mono font-bold text-slate-800">
                              R$ {item.total.toFixed(2).replace('.', ',')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 bg-white border-t border-slate-200 flex justify-between items-center">
              <button
                type="button"
                onClick={() => {
                  const target = historyCustomer;
                  setHistoryCustomerId(null);
                  openEditModal(target);
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <span className="material-symbols-outlined text-[16px]">edit</span>
                <span>Editar Dados do Cliente</span>
              </button>

              <button
                type="button"
                onClick={() => setHistoryCustomerId(null)}
                className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: CONFIRMAÇÃO DE EXCLUSÃO                                          */}
      {/* ========================================================================= */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
              <span className="material-symbols-outlined text-[32px]">delete_forever</span>
            </div>
            <div>
              <h3 className="text-xl font-black text-slate-900">Excluir cliente?</h3>
              <p className="text-sm text-slate-600 mt-1">
                Tem certeza que deseja remover <strong>{deleteTarget.name}</strong>? O histórico de compras deste cliente também será removido.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="py-2.5 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-sm cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteCustomer(deleteTarget.id);
                  onToast(`Cliente "${deleteTarget.name}" excluído.`, 'info');
                  setDeleteTarget(null);
                }}
                className="py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-sm cursor-pointer"
              >
                Sim, Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
