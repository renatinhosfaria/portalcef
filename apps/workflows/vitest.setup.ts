// Tipos dos matchers pelo namespace global `jest.Matchers`, que o vitest de qualquer versão herda.
// O `declare module "vitest"` de `@testing-library/jest-dom/vitest` estende o vitest içado na raiz do
// pnpm, que pode ser o 2.x da loja, e aí o typecheck deste app (vitest 4) perde os matchers.
/// <reference types="@testing-library/jest-dom" />
import "@testing-library/jest-dom/vitest";
