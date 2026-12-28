// Turns drizzle-kit's migrations into one TypeScript module, because neither Metro nor wrangler loads .sql files as they are.
const dir = `${import.meta.dir}/../src/sync/migrations`;
const journal = await Bun.file(`${dir}/meta/_journal.json`).json();
const migrations: Record<string, string> = {};
for (const { idx, tag } of journal.entries) migrations[`m${String(idx).padStart(4, '0')}`] = await Bun.file(`${dir}/${tag}.sql`).text();
await Bun.write(`${dir}.gen.ts`, `// Made by \`bun run sync:schema\` from schema.ts. Don't edit.\nexport default ${JSON.stringify({ journal, migrations }, null, 2)};\n`);
