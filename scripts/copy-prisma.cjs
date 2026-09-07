const { cpSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const root = join(__dirname, '..');
// TypeScript does not emit Prisma's generated JS/WASM runtime assets.
mkdirSync(join(root, 'dist/prisma/generated'), { recursive: true });
cpSync(join(root, 'prisma/generated/prisma'), join(root, 'dist/prisma/generated/prisma'), { recursive: true });
