/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { Product } from '../types';

interface EstoqueScreenProps {
  products: Product[];
  onSaveProduct: (updated: Product, useAutoSequentialCode?: boolean) => Promise<Product | void> | void;
  onDeleteProduct: (id: string) => Promise<void> | void;
  onToast: (msg: string, type: 'success' | 'info') => void;
}

interface ProductFormState {
  code: string;
  autoSequentialCode: boolean;
  name: string;
  category: string;
  sku: string;
  barcode: string;
  aiClassName: string;
  unitType: 'kg' | 'un';
  pricePerKg: string;
  averageUnitPrice: string;
  supplier: string;
  expiration: string;
  active: boolean;
}

const DEFAULT_CATEGORIES = ['Frutas', 'Verduras', 'Legumes', 'Laticínios', 'Hortifruti'];
const NEW_CATEGORY_VALUE = '__nova_categoria__';

export default function EstoqueScreen({
  products,
  onSaveProduct,
  onDeleteProduct,
  onToast
}: EstoqueScreenProps) {
  const [search, setSearch] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todos');
  const [newCategoryText, setNewCategoryText] = useState<string>('');

  // Categorias: as padrão + todas que já existem nos produtos (inclui as criadas por você)
  const FORM_CATEGORIES = useMemo(() => {
    const extras = Array.from(
      new Set(products.map((p) => (p.category || '').trim()).filter((c) => c && !DEFAULT_CATEGORIES.includes(c)))
    ).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return [...DEFAULT_CATEGORIES, ...extras];
  }, [products]);
  const CATEGORIES = useMemo(() => ['Todos', ...FORM_CATEGORIES], [FORM_CATEGORIES]);

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [expiryOpen, setExpiryOpen] = useState<boolean>(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [formState, setFormState] = useState<ProductFormState>({
    code: '',
    autoSequentialCode: true,
    name: '',
    category: 'Frutas',
    sku: '',
    barcode: '',
    aiClassName: '',
    unitType: 'kg',
    pricePerKg: '10.00',
    averageUnitPrice: '1.50',
    supplier: 'Parceiro Agrícola Local',
    expiration: '',
    active: true
  });

  // Close modals on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deleteTarget) setDeleteTarget(null);
        else if (isModalOpen) setIsModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isModalOpen, deleteTarget]);

  // Avisos de validade: vencidos, até 24 h e até 30 dias (só produtos com data preenchida)
  const [showExpiryList, setShowExpiryList] = useState<boolean>(false);
  const expiry = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const vencidos: { prod: Product; days: number }[] = [];
    const ate24h: { prod: Product; days: number }[] = [];
    const ate30: { prod: Product; days: number }[] = [];
    products.forEach((prod) => {
      if (!prod.active || !prod.suggestedExpirationDate) return;
      const [y, m, d] = prod.suggestedExpirationDate.split('-').map(Number);
      if (!y || !m || !d) return;
      const days = Math.round((new Date(y, m - 1, d).getTime() - start.getTime()) / 86400000);
      if (days < 0) vencidos.push({ prod, days });
      else if (days <= 1) ate24h.push({ prod, days });
      else if (days <= 30) ate30.push({ prod, days });
    });
    const byDays = (a: { days: number }, b: { days: number }) => a.days - b.days;
    return {
      vencidos: vencidos.sort(byDays),
      ate24h: ate24h.sort(byDays),
      ate30: ate30.sort(byDays)
    };
  }, [products]);
  const expiryTotal = expiry.vencidos.length + expiry.ate24h.length + expiry.ate30.length;

  // Filter products by category & search (code, name, SKU, category, supplier)
  const filteredProducts = useMemo(() => {
    return products.filter(prod => {
      if (selectedCategory !== 'Todos' && prod.category !== selectedCategory) {
        return false;
      }

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          (prod.code && prod.code.toLowerCase().includes(q)) ||
          (prod.barcode && prod.barcode.toLowerCase().includes(q)) ||
          (prod.aiClassName && prod.aiClassName.toLowerCase().includes(q)) ||
          prod.name.toLowerCase().includes(q) ||
          prod.sku.toLowerCase().includes(q) ||
          prod.category.toLowerCase().includes(q) ||
          prod.supplier.toLowerCase().includes(q)
        );
      }

      return true;
    });
  }, [products, selectedCategory, search]);

  const computeNextSequentialPreview = () => {
    const numericCodes = products
      .map(p => (/^\d+$/.test((p.code || '').trim()) ? parseInt(p.code.trim(), 10) : NaN))
      .filter(n => !isNaN(n));
    const nextNum = numericCodes.length > 0 ? Math.max(...numericCodes) + 1 : 1;
    return nextNum < 1000 ? String(nextNum).padStart(3, '0') : String(nextNum);
  };

  const openAddModal = () => {
    const nextCode = computeNextSequentialPreview();

    setNewCategoryText('');
    setEditingProduct(null);
    setFormState({
      code: nextCode,
      autoSequentialCode: true,
      name: '',
      category: 'Frutas',
      sku: `SKU-${nextCode}`,
      barcode: '',
      aiClassName: '',
      unitType: 'kg',
      pricePerKg: '',
      averageUnitPrice: '',
      supplier: '',
      expiration: '',
      active: true
    });
    setExpiryOpen(false);
    setIsModalOpen(true);
  };

  const openEditModal = (prod: Product) => {
    setNewCategoryText('');
    setEditingProduct(prod);
    setFormState({
      code: prod.code || '',
      autoSequentialCode: false,
      name: prod.name,
      category: prod.category || 'Hortifruti',
      sku: prod.sku,
      barcode: prod.barcode || '',
      aiClassName: prod.aiClassName || '',
      unitType: prod.unitType,
      pricePerKg: String(prod.pricePerKg),
      averageUnitPrice: String(prod.averageUnitPrice),
      supplier: prod.supplier,
      expiration: prod.suggestedExpirationDate,
      active: prod.active
    });
    setExpiryOpen(false);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const isAutoNew = !editingProduct && formState.autoSequentialCode;
    const trimmedCode = formState.code.trim() || computeNextSequentialPreview();

    if (!isAutoNew && !formState.code.trim()) {
      onToast('O código do produto é obrigatório para vender por código!', 'info');
      return;
    }

    if (!isAutoNew) {
      const duplicateCodeProduct = products.find(
        p => p.id !== editingProduct?.id && p.code?.trim().toLowerCase() === trimmedCode.toLowerCase()
      );
      if (duplicateCodeProduct) {
        onToast(`O código "${trimmedCode}" já está em uso pelo produto "${duplicateCodeProduct.name}".`, 'info');
        return;
      }
    }

    if (!formState.name.trim()) {
      onToast('O nome do produto é obrigatório!', 'info');
      return;
    }

    const finalCategory =
      formState.category === NEW_CATEGORY_VALUE
        ? newCategoryText.trim().slice(0, 60)
        : formState.category;
    if (!finalCategory) {
      onToast('Digite o nome da nova categoria.', 'info');
      return;
    }

    const parsedKgPrice = Math.max(0, parseFloat(formState.pricePerKg.replace(',', '.')) || 0);
    const parsedUnitPrice = Math.max(0, parseFloat(formState.averageUnitPrice.replace(',', '.')) || 0);

    const payload: Product = {
      id: editingProduct ? editingProduct.id : `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      code: trimmedCode,
      name: formState.name.trim(),
      category: finalCategory,
      sku: formState.sku.trim() || `SKU-${trimmedCode || Date.now()}`,
      barcode: formState.barcode.trim() || undefined,
      aiClassName: formState.aiClassName.trim() || undefined,
      pricePerKg: parsedKgPrice,
      averageUnitPrice: parsedUnitPrice,
      supplier: formState.supplier.trim() || 'Fornecedor Local',
      suggestedExpirationDate: formState.expiration || '',
      observations: editingProduct?.observations || '',
      active: formState.active,
      unitType: formState.unitType,
      freshness: editingProduct?.freshness ?? 95,
      quantity: editingProduct?.quantity ?? 100,
      status: editingProduct?.status ?? 'estavel'
    };

    setIsSaving(true);
    try {
      const saved = await onSaveProduct(payload, isAutoNew);
      const finalCode = (saved && typeof saved === 'object' ? saved.code : undefined) || payload.code;
      setIsModalOpen(false);
      setEditingProduct(null);
      onToast(
        editingProduct
          ? `Produto "${payload.name}" (Cód. ${finalCode}) atualizado com sucesso!`
          : `Produto "${payload.name}" (Cód. ${finalCode}) adicionado ao banco!`,
        'success'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    onDeleteProduct(deleteTarget.id);
    onToast(`Produto "${deleteTarget.name}" removido do catálogo.`, 'info');
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Toolbar: Search + Add Product CTA */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <div className="relative flex-1 group">
          <span className="material-symbols-outlined absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant group-focus-within:text-primary transition-colors">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-12 pr-10 h-12 bg-white rounded-xl border border-outline-variant/50 focus:border-primary focus:ring-4 focus:ring-primary/15 transition-all text-sm outline-none shadow-sm font-sans"
            placeholder="Buscar por código, nome ou categoria..."
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 hover:bg-surface-container-high p-1 rounded-full text-on-surface-variant cursor-pointer"
              title="Limpar busca"
            >
              <span className="material-symbols-outlined text-sm">close</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="h-12 px-5 rounded-xl bg-primary hover:bg-primary/90 active:scale-95 text-white font-sans text-xs font-bold uppercase tracking-wider shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
        >
          <span className="material-symbols-outlined text-[20px]">add</span>
          <span>Novo Produto</span>
        </button>
      </div>

      {/* Avisos de validade */}
      {expiryTotal > 0 && (
        <div
          className={`rounded-xl border p-4 ${
            expiry.vencidos.length + expiry.ate24h.length > 0
              ? 'bg-rose-50 border-rose-200'
              : 'bg-amber-50 border-amber-200'
          }`}
        >
          <button
            type="button"
            onClick={() => setShowExpiryList((v) => !v)}
            className="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 font-sans text-sm font-bold text-slate-900">
              <span className="material-symbols-outlined text-[20px]">event_busy</span>
              Atenção com a validade
            </span>
            <span className="flex flex-wrap items-center gap-2 text-xs font-bold">
              {expiry.vencidos.length > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-rose-600 text-white">
                  {expiry.vencidos.length} vencido{expiry.vencidos.length > 1 ? 's' : ''}
                </span>
              )}
              {expiry.ate24h.length > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-rose-100 text-rose-800">
                  {expiry.ate24h.length} vence{expiry.ate24h.length > 1 ? 'm' : ''} em até 24h
                </span>
              )}
              {expiry.ate30.length > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900">
                  {expiry.ate30.length} vence{expiry.ate30.length > 1 ? 'm' : ''} em até 30 dias
                </span>
              )}
              <span className="text-slate-500">{showExpiryList ? 'Esconder' : 'Ver lista'}</span>
            </span>
          </button>

          {showExpiryList && (
            <ul className="mt-3 divide-y divide-black/5 text-sm">
              {[
                ...expiry.vencidos.map((x) => ({ ...x, tag: 'Vencido', cls: 'text-rose-700' })),
                ...expiry.ate24h.map((x) => ({
                  ...x,
                  tag: x.days === 0 ? 'Vence hoje' : 'Vence amanhã',
                  cls: 'text-rose-700'
                })),
                ...expiry.ate30.map((x) => ({ ...x, tag: `Vence em ${x.days} dias`, cls: 'text-amber-800' }))
              ].map(({ prod, tag, cls }) => (
                <li key={prod.id} className="py-2 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => openEditModal(prod)}
                    className="font-semibold text-slate-900 hover:underline text-left cursor-pointer truncate"
                  >
                    {prod.code ? `${prod.code} · ` : ''}
                    {prod.name}
                  </button>
                  <span className={`shrink-0 text-xs font-bold ${cls}`}>
                    {tag} ({prod.suggestedExpirationDate.split('-').reverse().join('/')})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Category Filter Bar + Clean Count */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 hide-scrollbar">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-4 py-2 rounded-lg font-sans text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-white text-on-surface-variant border border-outline-variant/40 hover:bg-surface-container-high'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-xs text-on-surface-variant font-sans shrink-0">
          <span>
            {filteredProducts.length} {filteredProducts.length === 1 ? 'produto listado' : 'produtos listados'}
          </span>
          {(selectedCategory !== 'Todos' || search.trim()) && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('Todos');
                  setSearch('');
                }}
                className="text-primary font-bold hover:underline cursor-pointer"
              >
                Limpar filtros
              </button>
            </>
          )}
        </div>
      </div>

      {/* Organized Product List Table */}
      <div className="bg-white rounded-2xl border border-outline-variant/30 shadow-sm overflow-hidden">
        {filteredProducts.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-surface-container-low text-on-surface-variant mx-auto flex items-center justify-center">
              <span className="material-symbols-outlined text-[28px]">inventory_2</span>
            </div>
            <p className="font-sans text-base font-bold text-on-surface">
              Nenhum produto encontrado
            </p>
            <p className="font-sans text-sm text-on-surface-variant max-w-md mx-auto">
              {search || selectedCategory !== 'Todos'
                ? 'Tente ajustar sua busca ou limpar os filtros selecionados.'
                : 'Cadastre o primeiro produto com código para começar a vender no PDV.'}
            </p>
            <div className="pt-2 flex items-center justify-center gap-3">
              {(search || selectedCategory !== 'Todos') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setSelectedCategory('Todos');
                  }}
                  className="px-4 py-2 rounded-xl border border-outline-variant text-on-surface font-sans text-xs font-bold hover:bg-surface-container-low cursor-pointer"
                >
                  Limpar filtros
                </button>
              )}
              <button
                type="button"
                onClick={openAddModal}
                className="px-4 py-2 rounded-xl bg-primary text-white font-sans text-xs font-bold hover:bg-primary/90 cursor-pointer flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[16px]">add</span>
                <span>Adicionar Produto</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline-variant/25 bg-surface-container-low/70 text-[11px] font-sans font-bold uppercase tracking-wider text-on-surface-variant">
                  <th className="py-3.5 px-4 w-28">Código</th>
                  <th className="py-3.5 px-4">Produto</th>
                  <th className="py-3.5 px-4 hidden sm:table-cell">Categoria</th>
                  <th className="py-3.5 px-4 hidden md:table-cell">Venda</th>
                  <th className="py-3.5 px-4 text-right">Preço</th>
                  <th className="py-3.5 px-4 hidden lg:table-cell">Situação</th>
                  <th className="py-3.5 px-4 text-right w-36">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/15 text-sm">
                {filteredProducts.map((prod) => {
                  const unitPrice = prod.unitType === 'un' ? prod.averageUnitPrice : prod.pricePerKg;
                  return (
                    <tr
                      key={prod.id}
                      className="hover:bg-surface-container-low/60 transition-colors group"
                    >
                      {/* Código */}
                      <td className="py-3.5 px-4 font-mono tabular-nums font-black text-primary whitespace-nowrap">
                        {prod.code || '---'}
                      </td>

                      {/* Produto + subtítulo limpo */}
                      <td className="py-3.5 px-4 min-w-[200px]">
                        <div className="font-sans font-bold text-on-surface leading-snug">
                          {prod.name}
                        </div>
                        <div className="text-xs text-on-surface-variant flex items-center gap-1.5 mt-0.5 flex-wrap">
                          {prod.barcode && (
                            <span className="font-mono">Cód. Barras: {prod.barcode}</span>
                          )}
                          {prod.aiClassName && (
                            <span className="text-emerald-700 font-semibold">IA: {prod.aiClassName}</span>
                          )}
                          <span className="sm:hidden" aria-hidden="true">·</span>
                          <span className="sm:hidden">{prod.category}</span>
                        </div>
                      </td>

                      {/* Categoria */}
                      <td className="py-3.5 px-4 text-xs font-medium text-on-surface-variant hidden sm:table-cell whitespace-nowrap">
                        {prod.category}
                      </td>

                      {/* Unidade de venda */}
                      <td className="py-3.5 px-4 text-xs font-medium text-on-surface-variant hidden md:table-cell whitespace-nowrap">
                        {prod.unitType === 'un' ? 'Por Unidade (Un)' : 'Por Peso (Kg)'}
                      </td>

                      {/* Preço */}
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-on-surface whitespace-nowrap">
                        R$ {unitPrice.toFixed(2).replace('.', ',')}
                        <span className="text-xs font-normal text-on-surface-variant"> / {prod.unitType}</span>
                      </td>

                      {/* Situação */}
                      <td className="py-3.5 px-4 hidden lg:table-cell whitespace-nowrap">
                        <span className={`text-xs font-bold ${prod.active ? 'text-primary' : 'text-on-surface-variant/70'}`}>
                          {prod.active ? 'Ativo no PDV' : 'Inativo'}
                        </span>
                      </td>

                      {/* Ações */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(prod)}
                            className="px-3 py-1.5 rounded-lg bg-surface-container-highest hover:bg-primary/10 text-on-surface hover:text-primary font-sans text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1"
                            title="Editar produto"
                          >
                            <span className="material-symbols-outlined text-[15px]">edit</span>
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(prod)}
                            className="p-1.5 rounded-lg text-on-surface-variant hover:bg-error/10 hover:text-error transition-colors cursor-pointer"
                            title="Excluir produto"
                          >
                            <span className="material-symbols-outlined text-[18px]">delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* MODAL: ADICIONAR / EDITAR PRODUTO                                         */}
      {/* ========================================================================= */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-outline-variant/30 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 bg-primary text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <span className="material-symbols-outlined text-[24px]">
                  {editingProduct ? 'edit_square' : 'add_circle'}
                </span>
                <div>
                  <h3 className="text-lg font-black leading-tight">
                    {editingProduct ? 'Editar Produto' : 'Adicionar Novo Produto'}
                  </h3>
                  <p className="text-xs text-white/80">
                    Defina código de venda, categoria e valores para o PDV
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-9 h-9 rounded-lg hover:bg-white/15 text-white/80 hover:text-white flex items-center justify-center cursor-pointer transition-colors"
                title="Fechar (ESC)"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 flex-1">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Código Sequencial de Venda */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                      Código Sequencial *
                    </label>
                    {!editingProduct && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-primary cursor-pointer">
                        <input
                          type="checkbox"
                          checked={formState.autoSequentialCode}
                          onChange={(e) =>
                            setFormState(prev => ({ ...prev, autoSequentialCode: e.target.checked }))
                          }
                          className="accent-primary"
                        />
                        <span>Automático ({computeNextSequentialPreview()})</span>
                      </label>
                    )}
                  </div>
                  <input
                    type="text"
                    required={!(!editingProduct && formState.autoSequentialCode)}
                    disabled={!editingProduct && formState.autoSequentialCode}
                    value={
                      !editingProduct && formState.autoSequentialCode
                        ? `Automático ao salvar (próximo: ${computeNextSequentialPreview()})`
                        : formState.code
                    }
                    onChange={(e) => setFormState(prev => ({ ...prev, code: e.target.value }))}
                    className={`w-full border border-outline-variant rounded-xl px-3.5 py-2.5 font-mono text-sm font-bold outline-none ${
                      !editingProduct && formState.autoSequentialCode
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-white text-primary focus:border-primary focus:ring-2 focus:ring-primary/15'
                    }`}
                    placeholder="Ex: 001"
                  />
                </div>

                {/* Nome do Produto */}
                <div className="space-y-1">
                  <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Nome do Produto *
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={formState.name}
                    onChange={(e) => setFormState(prev => ({ ...prev, name: e.target.value }))}
                    className="w-full bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-sans text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                    placeholder="Ex: Maçã Gala Selecionada"
                  />
                </div>

                {/* Categoria */}
                <div className="space-y-1">
                  <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Categoria
                  </label>
                  <select
                    value={formState.category}
                    onChange={(e) => setFormState(prev => ({ ...prev, category: e.target.value }))}
                    className="w-full bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-sans text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none cursor-pointer"
                  >
                    {FORM_CATEGORIES.map(cat => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                    <option value={NEW_CATEGORY_VALUE}>+ Criar nova categoria...</option>
                  </select>
                  {formState.category === NEW_CATEGORY_VALUE && (
                    <input
                      type="text"
                      autoFocus
                      maxLength={60}
                      value={newCategoryText}
                      onChange={(e) => setNewCategoryText(e.target.value)}
                      className="w-full mt-2 bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-sans text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                      placeholder="Nome da nova categoria (ex: Temperos)"
                    />
                  )}
                </div>

                {/* Código de Barras */}
                <div className="space-y-1">
                  <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Código de Barras (EAN / Leitor)
                  </label>
                  <input
                    type="text"
                    value={formState.barcode}
                    onChange={(e) => setFormState(prev => ({ ...prev, barcode: e.target.value }))}
                    className="w-full bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-mono text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                    placeholder="Ex: 7891234567890"
                  />
                </div>

                {/* Nome da Classe da IA */}
                <div className="space-y-1">
                  <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Nome da Classe da IA (Teachable Machine)
                  </label>
                  <input
                    type="text"
                    value={formState.aiClassName}
                    onChange={(e) => setFormState(prev => ({ ...prev, aiClassName: e.target.value }))}
                    className="w-full bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-sans text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                    placeholder="Ex: Tomate ou 001 - Tomate"
                  />
                </div>

                {/* Unidade de Medida */}
                <div className="md:col-span-2 space-y-1">
                  <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Forma de Venda
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setFormState(prev => ({ ...prev, unitType: 'kg' }))}
                      className={`py-2.5 px-4 rounded-xl border text-xs font-bold font-sans transition-all cursor-pointer ${
                        formState.unitType === 'kg'
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-white text-on-surface-variant border-outline-variant hover:bg-surface-container-low'
                      }`}
                    >
                      Por Peso (Kg)
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormState(prev => ({ ...prev, unitType: 'un' }))}
                      className={`py-2.5 px-4 rounded-xl border text-xs font-bold font-sans transition-all cursor-pointer ${
                        formState.unitType === 'un'
                          ? 'bg-primary text-white border-primary shadow-sm'
                          : 'bg-white text-on-surface-variant border-outline-variant hover:bg-surface-container-low'
                      }`}
                    >
                      Por Unidade (Un)
                    </button>
                  </div>
                </div>

                {/* Preço por KG (só quando a venda é por peso) */}
                {formState.unitType === 'kg' && (
                <div className="space-y-1">
                  <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Preço por KG (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0,00"
                    value={formState.pricePerKg}
                    onChange={(e) => setFormState(prev => ({ ...prev, pricePerKg: e.target.value }))}
                    className="w-full bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-mono text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                </div>
                )}

                {/* Preço por Unidade (só quando a venda é por unidade) */}
                {formState.unitType === 'un' && (

                <div className="space-y-1">
                  <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                    Preço por Unidade (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0,00"
                    value={formState.averageUnitPrice}
                    onChange={(e) => setFormState(prev => ({ ...prev, averageUnitPrice: e.target.value }))}
                    className="w-full bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-mono text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none"
                  />
                </div>
                )}

                {/* Validade (só para produtos que têm) */}
                <div className="space-y-1">
                  {formState.expiration || expiryOpen ? (
                    <>
                      <label className="block font-sans text-xs font-bold text-on-surface-variant uppercase tracking-wider">
                        Data de validade
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="date"
                          value={formState.expiration}
                          onChange={(e) => setFormState(prev => ({ ...prev, expiration: e.target.value }))}
                          className="flex-1 min-w-0 bg-white border border-outline-variant rounded-xl px-3.5 py-2.5 font-sans text-sm text-on-surface focus:border-primary focus:ring-2 focus:ring-primary/15 outline-none cursor-pointer"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setFormState(prev => ({ ...prev, expiration: '' }));
                            setExpiryOpen(false);
                          }}
                          className="px-3 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 cursor-pointer whitespace-nowrap"
                        >
                          Remover validade
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setExpiryOpen(true)}
                      className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-outline-variant text-sm font-bold text-on-surface-variant hover:bg-surface-container-high cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]">add</span>
                      Adicionar data de validade
                    </button>
                  )}
                </div>
              </div>

              {/* Produto Ativo Toggle */}
              <div className="bg-surface-container-low rounded-xl p-4 border border-outline-variant/25 flex items-center justify-between">
                <div>
                  <span className="font-sans text-sm font-bold text-on-surface block">Produto Ativo</span>
                  <span className="font-sans text-xs text-on-surface-variant">Visível no PDV para venda por código ou busca</span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.active}
                    onChange={(e) => setFormState(prev => ({ ...prev, active: e.target.checked }))}
                    className="sr-only peer"
                  />
                  <div className="w-12 h-6 bg-surface-container-high rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary" />
                </label>
              </div>

              {/* Modal Footer */}
              <div className="pt-4 border-t border-outline-variant/20 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-5 py-2.5 rounded-xl border border-outline-variant hover:bg-surface-container-low text-on-surface font-sans text-xs font-bold cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-6 py-2.5 rounded-xl bg-primary hover:bg-primary/90 disabled:opacity-60 text-white font-sans text-xs font-bold uppercase tracking-wider shadow-md cursor-pointer flex items-center gap-1.5 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">save</span>
                  <span>
                    {isSaving
                      ? 'Salvando...'
                      : editingProduct
                        ? 'Salvar Alterações'
                        : 'Salvar Produto'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CONFIRMAR EXCLUSÃO DE PRODUTO                                      */}
      {/* ========================================================================= */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-outline-variant/30 w-full max-w-md p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-full bg-error-container/40 text-error mx-auto flex items-center justify-center">
              <span className="material-symbols-outlined text-[30px]">delete_forever</span>
            </div>
            <div className="space-y-1">
              <h3 className="font-sans text-lg font-black text-on-surface">
                Excluir Produto?
              </h3>
              <p className="font-sans text-sm text-on-surface-variant">
                Deseja remover <strong className="text-on-surface">{deleteTarget.name}</strong> (Cód. {deleteTarget.code}) do catálogo?
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="py-2.5 px-4 rounded-xl border border-outline-variant hover:bg-surface-container-low text-on-surface font-sans text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="py-2.5 px-4 rounded-xl bg-error hover:bg-error/90 text-white font-sans text-xs font-bold cursor-pointer shadow-sm"
              >
                Sim, excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
