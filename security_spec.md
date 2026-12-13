# Sacolão PIMP — Security Specification (`security_spec.md`)

## 1. Data Invariants
1. **Authenticated Access Only**: Unauthenticated requests (`request.auth == null`) are strictly denied across all collections (`produtos`, `clientes`, `vendas`, `configuracoes`, `caixa_sessoes`).
2. **Document ID Hygiene**: All document IDs (`productId`, `customerId`, `saleRecordId`, `sessionId`) must satisfy `^[a-zA-Z0-9_\-]+$` and length `1..128` to prevent path poisoning.
3. **Strict Schema Keys & Size Bounds**: Every write (`create` and `update`) enforces `keys().hasAll(...)` and `keys().hasOnly(...)` along with bounded string lengths and list sizes, preventing ghost fields and oversized payloads.
4. **Immutable Terminal Sales**: Completed sales (`vendas`) with `status == 'concluida'` cannot be altered or deleted once recorded; every line item remains preserved individually.
5. **Sequential Counter Integrity**: `configuracoes/contadores.ultimoCodigoProduto` must be a non-negative number (`>= 0`) updated via transaction or atomic increment.

## 2. "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read on `/produtos/prod-1` (`request.auth == null`).
2. Unauthenticated write on `/vendas/sale-1` (`request.auth == null`).
3. Shadow/ghost field injection on `/produtos/prod-1` (e.g. `{ ..., isAdmin: true }`).
4. Oversized string DoS on `/produtos/prod-1` (`name` > 160 chars).
5. Invalid path variable ID `/produtos/bad..id!!` (fails `isValidId`).
6. Invalid `unitType` enum on `/produtos/prod-1` (`unitType: 'ton'`).
7. Negative price on `/produtos/prod-1` (`pricePerKg: -5`).
8. Empty or oversized `items` list on `/vendas/sale-1` (`items: []` or > 500 items).
9. Mutating a completed sale (`/vendas/sale-1` update attempt).
10. Deleting a completed sale (`/vendas/sale-1` delete attempt).
11. Invalid `paymentMethod` enum on `/vendas/sale-1` (`paymentMethod: 'crypto'`).
12. Negative product counter on `/configuracoes/contadores` (`ultimoCodigoProduto: -1`).
