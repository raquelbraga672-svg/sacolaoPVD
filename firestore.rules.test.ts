/**
 * Security Rules Specification Verification Tests (Sacolão PIMP)
 * Documents the expected ALLOW / DENY matrix for the Dirty Dozen adversarial payloads.
 */
export interface RuleTestCase {
  name: string;
  authenticated: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'ALLOW' | 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: RuleTestCase[] = [
  {
    name: '1. Unauthenticated product read',
    authenticated: false,
    operation: 'get',
    path: '/produtos/prod-1',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '2. Unauthenticated sale write',
    authenticated: false,
    operation: 'create',
    path: '/vendas/sale-1',
    payload: { id: 'sale-1', saleId: 'PIMP-100001' },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '3. Ghost field injection on produto',
    authenticated: true,
    operation: 'create',
    path: '/produtos/prod-1',
    payload: {
      id: 'prod-1',
      code: '001',
      name: 'Tomate',
      category: 'Legumes',
      sku: 'SKU-001',
      unitType: 'kg',
      pricePerKg: 8.5,
      averageUnitPrice: 0,
      active: true,
      quantity: 20,
      status: 'estavel',
      isAdmin: true
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '4. Oversized string on produto.name (>160 chars)',
    authenticated: true,
    operation: 'create',
    path: '/produtos/prod-1',
    payload: {
      id: 'prod-1',
      code: '001',
      name: 'A'.repeat(200),
      category: 'Frutas',
      sku: 'SKU-001',
      unitType: 'kg',
      pricePerKg: 5,
      averageUnitPrice: 0,
      active: true,
      quantity: 10,
      status: 'estavel'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '5. Invalid path ID poisoning',
    authenticated: true,
    operation: 'create',
    path: '/produtos/bad..id!!',
    payload: { id: 'bad..id!!' },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '6. Invalid unitType enum',
    authenticated: true,
    operation: 'create',
    path: '/produtos/prod-1',
    payload: {
      id: 'prod-1',
      code: '001',
      name: 'Tomate',
      category: 'Legumes',
      sku: 'SKU-001',
      unitType: 'ton',
      pricePerKg: 8.5,
      averageUnitPrice: 0,
      active: true,
      quantity: 10,
      status: 'estavel'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '7. Negative pricePerKg',
    authenticated: true,
    operation: 'create',
    path: '/produtos/prod-1',
    payload: {
      id: 'prod-1',
      code: '001',
      name: 'Tomate',
      category: 'Legumes',
      sku: 'SKU-001',
      unitType: 'kg',
      pricePerKg: -5,
      averageUnitPrice: 0,
      active: true,
      quantity: 10,
      status: 'estavel'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '8. Empty items array in venda',
    authenticated: true,
    operation: 'create',
    path: '/vendas/sale-1',
    payload: {
      id: 'sale-1',
      saleId: 'PIMP-100001',
      date: '2026-12-10',
      timestamp: '10/12/2026 10:00:00',
      items: [],
      subtotal: 10,
      discount: 0,
      total: 10,
      paymentMethod: 'dinheiro',
      operatorName: 'Caixa',
      status: 'concluida'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '9. Updating completed venda blocked',
    authenticated: true,
    operation: 'update',
    path: '/vendas/sale-1',
    payload: { total: 0 },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '10. Deleting completed venda blocked',
    authenticated: true,
    operation: 'delete',
    path: '/vendas/sale-1',
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '11. Invalid paymentMethod enum',
    authenticated: true,
    operation: 'create',
    path: '/vendas/sale-1',
    payload: {
      id: 'sale-1',
      saleId: 'PIMP-100001',
      date: '2026-12-10',
      timestamp: '10/12/2026 10:00:00',
      items: [{ productName: 'Tomate', quantity: 1, unitType: 'kg', unitPrice: 10, total: 10 }],
      subtotal: 10,
      discount: 0,
      total: 10,
      paymentMethod: 'crypto',
      operatorName: 'Caixa',
      status: 'concluida'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    name: '12. Negative product code counter',
    authenticated: true,
    operation: 'update',
    path: '/configuracoes/contadores',
    payload: { ultimoCodigoProduto: -1 },
    expected: 'PERMISSION_DENIED'
  }
];
