# Baglu Admin

Painel administrativo em Next.js. Da raiz, execute `pnpm --filter @baglu/admin dev` e abra `http://localhost:3001`.

O código do App Router fica em `src/app`. A configuração de ambiente e os comandos do monorepo estão no [README principal](../../README.md).

## Navegação administrativa (D02)

O layout de `src/app/(dashboard)` reúne o cabeçalho, a navegação e o conteúdo das páginas administrativas. O grupo não altera as URLs. A página de desenvolvimento `/design-system` permanece fora do painel. Os destinos, rótulos e critérios de seleção ficam em `src/config/navigation.ts`.

A [issue #24](https://github.com/Nupify-Company/Baglu/issues/24) menciona uma sidebar no objetivo. A implementação segue o [protótipo aprovado](https://github.com/Nupify-Company/Vitraflow_front/tree/f8f6418/prot%C3%B3tipo/admin), com navegação horizontal no desktop e barra inferior com “Mais” abaixo de 48 rem. A marca é neutra. O avatar abre o menu da conta autenticada.

Execute `pnpm --filter @baglu/admin test` para verificar os destinos e a seleção de rotas. Para conferir o teclado, use Tab a partir do início da página, Enter no atalho para o conteúdo e Enter ou Espaço nos botões. Escape fecha o painel aberto e devolve o foco ao botão.

## Autenticação administrativa (D03)

Inicie a API com as migrações aplicadas e uma conta ativa. Acesse `/login`. O [protótipo](https://github.com/Nupify-Company/Vitraflow_front/blob/f8f6418/prot%C3%B3tipo/conta.html) também oferece cadastro e dados de demonstração, que ficam fora do login administrativo. O formulário usa o mesmo `validator/lib/isEmail` do LoginDto e preserva a senha, inclusive espaços. A senha começa oculta. Use o botão Mostrar senha ou Ocultar senha com clique, Enter ou Espaço. O envio de credenciais volta a ocultá-la.

### Ambiente

Na execução direta, exporte as variáveis para os processos ou configure o Next em `apps/admin/.env.local`. O Compose já fornece a origem interna e os segmentos da API.

- `API_INTERNAL_URL` aponta para a origem confiável do NestJS, sem caminho ou barra final. O padrão é `http://127.0.0.1:3002` e o Compose usa `http://api:3002`. Esse endereço é exclusivo do servidor.
- `API_PREFIX=api` e `API_VERSION=1` definem o caminho público `/api/v1`. Mantenha os mesmos valores no Nest e no build do Admin. Reinicie o dev server ou refaça o build ao alterá-los.
- Inclua a origem exata do painel em `CORS_ORIGINS` do Nest, incluindo esquema e porta. Prefira deixar `COOKIE_DOMAIN` ausente para restringir os cookies ao host. Use HTTPS em produção e localhost no desenvolvimento para Web Locks.
- Em desenvolvimento o Next encaminha o caminho público à API por rewrite. Em produção encaminhe esse caminho diretamente ao Nest no NGINX do painel. Preserve a URI, o Origin original, Cookie e todos os Set-Cookie. Desabilite cache compartilhado para o painel autenticado e a API.

Exemplo para o servidor HTTPS do painel com upstreams internos `api` e `admin`.

```nginx
location ^~ /api/v1/ {
    proxy_pass http://api:3002;
    proxy_cache off;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
location / {
    proxy_pass http://admin:3001;
    proxy_cache off;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

### Sessão e autorização

Cada página do grupo usa `privatePage` dentro de Suspense. O layout consulta a mesma identidade para o menu. `currentUser()` encaminha apenas `baglu_at` para `GET /auth/me` sem cache compartilhado. React deduplica a consulta durante a renderização. Uma sessão válida identifica a pessoa. As páginas atuais não consultam dados de loja. Qualquer consulta futura deve passar pelos endpoints do Nest com o contexto da loja e suas verificações de vínculo e permissão. Um 403 não inicia renovação.

O Nest emite e remove os cookies HttpOnly. O access tem Path `/` e o refresh fica restrito a `/api/v1/auth` por padrão. Sem acesso válido, a página privada envia apenas a interface de recuperação. O navegador consulta `me` sob Web Lock e, em caso de 401, faz um único POST de refresh e confirma a sessão. Chamadas simultâneas compartilham a mesma promessa. Sem Web Locks, a expiração exige novo login. O marcador temporário `renewed` impede recargas em ciclo. Apenas as rotas cadastradas são aceitas como destino de retorno.

Login, renovação e logout compartilham o bloqueio. O cliente repete uma leitura protegida no máximo uma vez. Outras abas recebem apenas um aviso de mudança de conta ou saída. Erros de rede e de serviço permitem tentar novamente.

### Verificação

Execute `pnpm --filter @baglu/admin test`. Para os testes de integração, inicie o Admin e a API de desenvolvimento, exporte `ADMIN_TEST_EMAIL` e `ADMIN_TEST_PASSWORD` de uma conta descartável e execute `pnpm --filter @baglu/admin test:integration`. O padrão de `ADMIN_TEST_ORIGIN` é `http://localhost:3001`. O teste cria e revoga uma sessão real e verifica as páginas, os cookies e a proteção de origem.

Para conferir a concorrência, abra duas abas autenticadas, remova somente `baglu_at` no navegador e recarregue ambas. Confira um único POST de refresh e a volta às rotas originais. Saia pelo menu da conta e confira o retorno das duas abas ao login.
