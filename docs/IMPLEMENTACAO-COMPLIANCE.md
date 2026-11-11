# Implementação de compliance de anúncios

## Fase 1 — Base de testes, checkout compartilhado e bloqueio na publicação

Implementada em 11/11/2026, na branch `feat/compliance-anuncios`.

- Criados `package.json`, `scripts/check.mjs` e infraestrutura em `tests/`, sem dependências externas. O loader usa `module.register` para os imports de texto e JSON do Worker.
- `checkout.js` é a fonte única de resolução. `checkout-source.txt` é gerado por `scripts/sync-sources.mjs`; o script também sincroniza os pares de model e importação. O teste de igualdade e `npm run check` detectam divergências. Execute `npm run sync-sources` após editar as fontes `.js` desses pares.
- URL própria válida prevalece. URL própria inválida bloqueia sem fallback. Oferta vazia herda exatamente uma URL válida distinta dentre as ofertas; URLs inválidas de outras ofertas não contam como candidatas, mas continuam bloqueando suas respectivas ofertas. Nenhuma candidata gera `CHECKOUT_MISSING`; múltiplas geram `CHECKOUT_AMBIGUOUS`.
- `validateGraph()` importa a validação pura de checkout, chegando ao Worker e ao navegador pela mesma cadeia de módulos. `publish()` continua usando essa função antes de qualquer escrita e retorna HTTP 422 com pendências estruturadas. As validações anteriores de grafo foram preservadas e receberam metadados de severidade, escopo, caminho e ação.
- O painel mostra as mesmas pendências, marca as etapas e permite abrir a etapa com foco no campo de checkout. A indicação de checkout compartilhado agora diz “Herdado”.
- Preservados query existente, fragmento e regras de repasse/sobrescrita das cinco UTMs, inclusive o limite existente de 150 caracteres. `ys_sid` já presente no checkout é preservado; o snapshot original não gerava esse parâmetro, e esta fase não cria identificadores novos.
- Mantidos schema de rascunho/manifesto, importação de rascunhos e estrutura/controles do player. Não há migration nesta fase. O schema D1 de produção foi consultado somente como referência local.

Validação local:

- `npm test` (`node --test tests/`): passou; este Node apresenta o resultado agregado do arquivo de entrada.
- `node --test --test-isolation=none tests/checkout.test.mjs`: **18 testes passaram, 0 falharam**, com relatório individual dos casos.
- `npm run check`: sintaxe de todos os `.js`/`.mjs` do repositório e igualdade das fontes verificadas.
- `node --input-type=module --check < app-source.txt` e `git diff --check`: passaram.
- A suíte inclui chamada direta à função `publish()` com D1 simulado, conferindo HTTP 422 e nenhuma escrita, além da função de validação usada pela publicação.

Pendências e limites:

- Teste visual/manual em navegador e dispositivos móveis não executado neste ambiente. Não foram feitos deploy, acesso à API Cloudflare, comandos de rede, alterações de produção, push ou commit.
- Snapshots já publicados não são modificados; a nova validação vale nas próximas publicações.
- Dados reais da empresa continuam pendentes e não foram preenchidos. Perfil, detecção de placeholders, documentos e consentimento pertencem às próximas fases.
- A validação de checkout é sintática e de resolução; não verifica disponibilidade nem conteúdo do provedor externo.
