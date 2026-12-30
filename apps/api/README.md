# Baglu API

API REST NestJS com Fastify. `src/configure-app.ts` configura a execução e a suíte HTTP. `src/database/schema/index.ts` é a entrada do Drizzle ORM e do Drizzle Kit. As migrações versionadas ficam em `drizzle/`.

O [README do monorepo](../../README.md) descreve configuração, endpoints e testes. Após compilar, `pnpm start:prod` executa `dist/main.js` como ESM. Configure `NODE_ENV=production` e `DATABASE_URL` no ambiente de execução.

## Provisionar uma loja

Na raiz do monorepo, confira se `DATABASE_URL` aponta para o banco desejado com as migrações aplicadas. O Node lê o `.env` da raiz e depois o de `apps/api`, se existirem. Variáveis exportadas no shell têm prioridade.

```sh
pnpm --filter @baglu/api provision:store \
  --name "Loja Exemplo" --slug loja-exemplo --type PERFUME \
  --owner-name "Ana Silva" --owner-email ana@example.com
```

Os tipos aceitos são `APPAREL_FOOTWEAR`, `ELECTRONICS` e `PERFUME`. Para usar o banco de testes, exporte `TEST_DATABASE_URL`, execute `pnpm db:migrate:test` e prefixe o comando de provisionamento com `NODE_ENV=test DATABASE_URL="$TEST_DATABASE_URL"`.

O script compila a CLI e seus imports com `tsc` em `apps/api/.tmp/provision` e executa o JavaScript com Node.js. A execução direta via `tsx` omite os metadados de decoradores necessários à injeção de dependências do NestJS.
