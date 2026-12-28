import { defineConfig } from 'drizzle-kit';

export default defineConfig({ dialect: 'sqlite', schema: './src/sync/schema.ts', out: './src/sync/migrations' });
