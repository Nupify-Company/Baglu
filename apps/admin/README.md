# Baglu Admin

Painel administrativo em Next.js. Da raiz, execute `pnpm --filter @baglu/admin dev` e abra `http://localhost:3001`.

O código do App Router fica em `src/app`. A configuração de ambiente e os comandos do monorepo estão no [README principal](../../README.md).

## Navegação administrativa (D02)

O layout de `src/app/(dashboard)` reúne o cabeçalho, a navegação e o conteúdo das páginas administrativas. O grupo não altera as URLs. A página de desenvolvimento `/design-system` permanece fora do painel. Os destinos, rótulos e critérios de seleção ficam em `src/config/navigation.ts`.

A [issue #24](https://github.com/Nupify-Company/Baglu/issues/24) menciona uma sidebar no objetivo. A implementação segue o [protótipo aprovado](https://github.com/Nupify-Company/Vitraflow_front/tree/f8f6418/prot%C3%B3tipo/admin), com navegação horizontal no desktop e barra inferior com “Mais” abaixo de 48 rem. A marca e o avatar são neutros, sem dados de uma loja ou conta.

Execute `pnpm --filter @baglu/admin test` para verificar os destinos e a seleção de rotas. Para conferir o teclado, use Tab a partir do início da página, Enter no atalho para o conteúdo e Enter ou Espaço nos botões. Escape fecha o painel aberto e devolve o foco ao botão.
