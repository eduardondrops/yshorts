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

## Fase 2 — Perfil do anunciante, overrides e checklist de publicação

Implementada localmente em 11/11/2026, na branch `feat/compliance-anuncios`.

Arquivos criados: `compliance.js`, sua cópia gerada `compliance-source.txt` e `tests/compliance.test.mjs`. Alterados `accounts.js`, `model.js`/`model-source.txt`, `worker.js`, `app-source.txt`, `style.css`, `scripts/sync-sources.mjs` e este documento.

- Perfil vazio nos estados de `main` e `account_workspaces`, persistido nos JSON existentes, sem migration. `normalizeState` exportado pelo model normaliza os campos novos em rascunhos antigos; leituras e gravações do Worker também normalizam. O PUT aceita preenchimento incompleto e rejeita tipos/estruturas inválidos. Nenhum contato de login vira contato público automaticamente.
- `resolveAdvertiserProfile` usa uma lista explícita de dados públicos e resolve também endereço parcialmente. Campo ausente, vazio ou só com espaços herda o valor do workspace. Overrides não sobrescrevem dados administrativos. Os novos campos do funil têm defaults compatíveis com rascunhos antigos.
- Módulo compartilhado puro para regras de identidade, CNPJ numérico (formato e verificadores), WhatsApp brasileiro com país 55 convertido em link `https://wa.me/`, placeholders, endereço, apresentação, checkout, Pixel e colisões de rotas legais de domínio. Não há consulta remota a cadastro, imagem ou checkout. A propriedade da mídia da logo é garantida pela biblioteca filtrada por workspace no servidor; logo externa exige URL HTTPS sem credenciais e é declarada própria pelo administrador.
- `validatePublication` recebe documentos e retorna `{ready, issues, warnings, effectiveProfile}`. O Worker adiciona as validações existentes de grafo ao resultado, sem duplicar checkout. Ausência de documentos/hash, placeholders e revisão desatualizada bloqueiam. Avisos sobre conteúdo educativo de saúde/bebês/pets, não afiliação opcional e revisão editorial não bloqueiam.
- Para permitir a revisão nesta fase, `buildPublicationDocuments` produz uma **prévia textual preparatória**, versionada como `fase2-1`, de privacidade, termos e reembolso; calcula SHA-256 sobre os textos e insumos públicos em ordem estável. A revisão registra `{documentHash, reviewedAt}`. Identidade, apresentação, oferta, produto, Pixel e políticas entram no hash; metadados administrativos e o registro da revisão não entram. O servidor sempre recalcula o conjunto, sem confiar em documentos enviados no POST de publicação. Essa prévia não substitui os templates completos da próxima fase.
- `POST /api/admin/compliance/check` usa autenticação, proteção de origem e revisão do workspace, sem publicar nem escrever em workspace existente. `publish()` retorna 422 com pendências estruturadas antes de qualquer escrita; snapshots válidos incluem `complianceVersion`, perfil público resolvido, logo, apresentação e compliance. A logo local é tornada pública no mesmo lote da publicação com condição de workspace. Snapshots anteriores permanecem intactos.
- Painel: entrada “Identidade e políticas” no workspace, mostrando os campos herdados por cada funil; aba por funil com herança explícita, apresentação pública, aviso educativo e instruções de reembolso (7 dias). Permite escolher logo da biblioteca por sugestões, URL HTTPS ou envio pelo upload já existente. Checklist aparece no editor e pode ser conferido no servidor, com ações de correção por etapa, identidade, apresentação, políticas, documentos, Pixel e domínios. Prévia de documentos escapa todo conteúdo; revisão é vinculada ao hash exibido. Salvar avisa que o público só muda ao republicar.
- `scripts/sync-sources.mjs` passou a gerar/verificar também compliance. Os pares de model e importação continuam sincronizados. Worker importa o novo módulo servidor e serve sua mesma fonte em `/compliance.js`.

Validação local final:

- `node --test`: **2 arquivos passaram, 0 falharam** (relatório agregado deste ambiente).
- `node --test --test-isolation=none tests/checkout.test.mjs tests/compliance.test.mjs`: **53 testes passaram, 0 falharam**.
- `node scripts/check.mjs`: `node --check` em todos os `.js`/`.mjs` e igualdade de todas as fontes passaram.
- `node --input-type=module --check < app-source.txt` e `git diff --check`: passaram.
- Casos incluem herança/override parcial, compatibilidade antiga, PJ/PF, CNPJ, placeholders de contato, endereço, logo indisponível, Pixel, checkout, conflitos legais em ambos os sentidos, revisão/hash, publicação direta 422 sem escritas, publicação válida com perfil público/logo, check autenticado, concorrência, GET normalizado e PUT nos dois tipos de workspace sem alterar publicação anterior.

Pendências e limites da fase:

- Dados reais de razão social/nome, CNPJ, contatos e endereço continuam pendentes. Nenhum dado sintético dos testes foi usado para preencher o produto.
- Templates legais completos, HTML/rotas públicas, conjunto documental imutável no D1 e consentimento pertencem às próximas fases. Ao trocar `templateVersion` ou os textos, a revisão desta prévia será invalidada automaticamente. O checklist desta fase verifica geração/revisão; ainda não comprova disponibilidade HTTP das páginas legais.
- A identificação PF cobre nome completo conforme o contrato desta fase; eventual documento identificador adicional requer definição na fase documental. Validação de CNPJ não comprova titularidade nem situação cadastral; URL externa não comprova propriedade ou disponibilidade da imagem.
- Não houve teste visual/manual em navegador ou mobile neste ambiente. O fluxo do player, suas proporções, reprodução e repasse de UTMs não foram alterados.
- Schema de produção consultado apenas como arquivo local. Sem comandos de rede, deploy, chamadas Cloudflare, alterações em produção, push ou commit. A pasta `assets/` já estava não rastreada no início e não foi alterada nesta fase.

## Fase 3 — Documentos legais, rotas e shell público SSR

Implementada localmente em 11/11/2026, sem comandos de rede ou alterações de produção.

Arquivos criados: `legal-pages.js`, `legal-pages-source.txt`, `public-pages.js`, `tests/public-pages.test.mjs`. Alterados: `worker.js`, `compliance.js`/`compliance-source.txt`, `app-source.txt`, `style.css`, `scripts/sync-sources.mjs`, `tests/compliance.test.mjs` e este documento.

- Templates completos em pt-BR de privacidade, termos e reembolso, com identificação física/eletrônica do fornecedor, LGPD, sessão técnica, opcionais, marketing condicionado ao consentimento, infraestrutura, direitos, retenção, transferência internacional, checkout externo e arrependimento de sete dias sem restrição por consumo do conteúdo. Nenhum HTML do usuário é executado e nenhum dado empresarial foi inventado. A política da plataforma é separada, simples e informa a identificação/canal ainda não cadastrados.
- A revisão usa agora `legal-3-1`: revisões da prévia da fase 2 são automaticamente invalidadas. Hashes SHA-256 determinísticos incluem os insumos públicos e os documentos; `profileHash` identifica o perfil e `contentHash`/`documentHash` vinculam a revisão ao conjunto. Publicar gera `documentSetId`, data, workspace, funil e versão e guarda todos os textos e hashes no snapshot. Leituras públicas nunca regeneram documentos a partir do rascunho. O identificador também consta do registro de publicação do rascunho e da resposta da API.
- `documentSetStatement` prepara o INSERT conforme o schema proposto de `publication_document_sets`, para inclusão no mesmo lote da publicação na fase 4. Ele **não é executado nesta fase**, pois essa tabela ainda não existe no schema real. Não há nova migration nem tentativa de acessar a tabela. O snapshot retém o conjunto da versão corrente; arquivamento histórico de todas as versões dependerá da nova tabela.
- `resolvePublicRoute` é compartilhado pelo HTML e pelas APIs de resolução/sessão. `/f/<slug>` e seus três documentos pertencem a `yshorts.site`/`www.yshorts.site`; domínios próprios usam seus vínculos exatos de raiz ou subcaminho. O host vem da URL efetiva da requisição, nunca do corpo ou de cabeçalho encaminhado. Vínculos ambíguos, desativados, sem publicação ou com publicação desativada retornam 404. `/privacidade` na plataforma nunca consulta um anunciante.
- Até a migration de `public_routes`, somente o workspace `main` possui vínculos administrativos de domínio, em coerência com a restrição já existente no PUT de contas comuns. Consultas de domínio incluem `workspace_id='main'`, evitando resolver IDs locais de outra conta. A seleção de slug é global e mantém os prefixos públicos das contas. Não há seleção arbitrária de workspace nem fallback entre rotas colidentes.
- Shell SSR entrega título, descrição, canonical, Open Graph, marca, logo com dimensões e alt, aviso educativo, contatos e links legais. Rodapé no fluxo, com safe areas e CSS restrito a `.public-shell`; player mantém proporção 9:16 com limite de 90dvh e rolagem da página. `startPlayer` e erros de `bootPublic` alteram apenas `#public-player` quando presente. Controles, decisões e resolução/UTMs de checkout permanecem existentes.
- Documentos são HTML completo com seções e retorno ao funil, sem scripts, Pixel ou player. GET e HEAD usam a mesma resolução/status/headers. Snapshots antigos continuam abrindo o funil com fallback de título/nome; suas rotas legais retornam 404 enquanto não houver republicação com conjunto documental. Nenhum documento retroativo é inventado.
- Fontes legais também são sincronizadas e servidas ao navegador porque a revisão administrativa compartilha o mesmo gerador. O botão Preferências de cookies emite `yshorts:cookie-preferences` e informa indisponibilidade enquanto não houver a gestão da fase 4. Não implementa aceite, revogação ou recibos nesta fase; o mecanismo legado de Pixel continua pendente de substituição. Os textos legais descrevem as condições pretendidas para a solução completa e exigem conclusão da fase de consentimento antes do uso em campanhas.

Validação final local:

- `node --test`: 3 arquivos passaram, 0 falharam.
- `node --test --test-isolation=none tests/checkout.test.mjs tests/compliance.test.mjs tests/public-pages.test.mjs`: **63 testes passaram, 0 falharam**.
- `node scripts/check.mjs`: `node --check` em todos os `.js`/`.mjs` e igualdade das fontes passaram.
- `node --input-type=module --check < app-source.txt` e `git diff --check`: passaram.
- Cobertura nova: plataforma/custom raiz/subcaminho, host, colisões, desativação, GET/HEAD, 404, identidade e apresentação no HTML inicial, escaping, protocolos, documentos sem placeholders com perfil completo, ausência de scripts nas páginas legais, hashes/isolamento de conjuntos e contrato do INSERT futuro. Teste explícito rejeita as expressões de divulgação proibidas nos templates/shell. A publicação real simulada verifica conjunto e identificador no snapshot.

Pendências e riscos:

- Dados reais do fornecedor e da plataforma permanecem pendentes; checklist continua bloqueando placeholders no perfil do anunciante. Revisar condições concretas de oferta/acesso/entrega e retenção operacional com o responsável.
- Fase 4: migration, arquivamento transacional dos documentos, rotas por workspace e consentimento efetivo. O botão de preferências ainda não fornece gestão funcional. Não considerar a solução completa de compliance pronta para campanhas antes dessa fase.
- Validação visual/mobile e comparação de tempo até primeiro quadro não realizadas neste ambiente. A suíte verifica estrutura e regressões das funções, sem simular um navegador reproduzindo vídeos.
- Sem deploy, API Cloudflare, D1/R2 de produção, push ou commit.
