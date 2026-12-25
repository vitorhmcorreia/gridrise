import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/balance/*.balance.ts'], disableConsoleIntercept: true } });
