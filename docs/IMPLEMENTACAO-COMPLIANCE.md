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

## Fase 4 — Consentimento, recibos, métricas e migrations

Implementada localmente em 11/11/2026. Nenhum comando de rede, deploy, API Cloudflare, aplicação de migration, alteração de produção, push ou commit.

Arquivos criados: `consent.js`, `consent-source.txt`, `consent-server.js`, `tests/consent.test.mjs` e as três migrations SQL em `migrations/`. Alterados `worker.js`, `app-source.txt`, `public-pages.js`, `legal-pages.js`/`legal-pages-source.txt`, `style.css`, `scripts/sync-sources.mjs`, testes de publicação/rotas e este documento.

- Módulo cliente separado do player e servido em `/consent.js`. Estado inicial `unknown`, necessários sempre ativos, estatísticas/marketing desligados. Banner no fluxo da página, três botões com estilos equivalentes, opções opcionais sem marcação inicial e link de privacidade. Preferências do rodapé reabrem o banner. Não há dependência entre escolha e “Iniciar com som”, decisões ou checkout; não há reprodução retroativa de eventos.
- Somente resposta confirmada da API habilita opcionais. `localStorage` não armazena autorizações; serve apenas para notificar mudanças. Chaves antigas `ys-marketing-*` são ignoradas e removidas quando possível. Armazenamento bloqueado permite escolha em memória após registro do recibo, sem interromper o vídeo. Falha da API mantém opcionais bloqueados e mostra mensagem local.
- Cada evento consulta `canTrack`. Meta carrega somente com marketing confirmado e Pixel configurado; usa `consent grant/revoke`. Revogação bloqueia imediatamente, invalida respostas em voo, limpa a fila e tenta excluir `_fbp`/`_fbc` do host. Não é possível desfazer requisições já enviadas. Recusa/revogação com falha de rede recebe retentativa. BroadcastChannel e storage sincronizam bloqueio imediato e posterior atualização por API entre abas do mesmo caminho/origem. Focus revalida o recibo; expiração também bloqueia por relógio a cada evento.
- Google e Taboola possuem adaptadores explicitamente desativados, sem carregador nem disparos. Os quatro parâmetros do Consent Mode v2 estão preparados como `denied`; Google permanece no modo básico sem requisições antes de consentimento. Ativar esses fornecedores futuramente exige implementação/configuração e revisão dos documentos.
- Meta recebe apenas eventos genéricos PageView, FunnelStep e InitiateCheckout; removidos parâmetros de funil/etapa. Não envia escolhas, respostas, variáveis ou títulos de etapas. Estatísticas próprias são separadas de marketing.
- GET/POST `/api/public/consent` resolvem workspace/funil pelo host efetivo e caminho; também aceitam caminhos legais. Não exigem sessão de vídeo. Versões são conferidas contra o snapshot publicado; conflito retorna 409 com dados atuais e não grava autorização. Snapshots antigos sem documentos continuam reproduzindo, mas não permitem autorizações opcionais até republicação.
- Recibos imutáveis vinculam sujeito opaco, workspace/funil/versão, documentos/aviso, host, ação, categorias, validade e recibo anterior. Só o hash do token é persistido. Cookie com nome por escopo de funil, sem Domain, Secure, HttpOnly, SameSite=Lax, Path=/ e Max-Age de 180 dias. Sem IP bruto, user-agent completo ou respostas nos recibos. Último recibo é a autoridade; expiração, republicação e mudança de aviso invalidam autorização anterior.
- Preservados originGuard e limite de corpo (4096 bytes no consentimento). Proteção por sujeito limita 20 registros/minuto; limite adicional por host/IP resumido em hash diário limita 120 POSTs/minuto usando `login_attempts`, com namespace `consent:` e segredo existente quando disponível. Não se trata de um mecanismo geral de mitigação de DDoS.
- Eventos opcionais exigem recibo estatístico vigente e publicação correspondente à sessão, conferidos pelo servidor; sem autorização retornam 403. Sessão técnica continua permitida sem consentimento, com etapa nula e UTM vazio. O navegador também deixa de enviar métricas opcionais e parâmetros de campanha técnicos antes da autorização.
- Migrations 0001/0002/0003 usam IF NOT EXISTS, tipos e unixepoch() compatíveis com o schema real. Documentos são inseridos no mesmo `DB.batch` da publicação e atualização do workspace, preservando atomicidade e o CHECK de revisão positiva. Rotas próprias do funil são substituídas nesse lote; colisão com outro vínculo falha o lote. Resolução lê `public_routes` com workspace/ID composto e mantém fallback dos vínculos legados de main. Publicações desativadas continuam indisponíveis.
- Handler `scheduled` opcional elimina recibos expirados e registros antigos do limitador de consentimento. Cron sugerido para configuração futura: `0 3 * * *` (diário, UTC). Nenhum cron foi configurado. Validade da preferência e retenção inicial dos recibos são ambas de 180 dias nesta implementação; revisar a retenção da prova com o responsável antes da operação. Documentos históricos não são apagados pelo expurgo.

Validação local:

- `node --test` e execução sem isolamento: **81 testes passaram, 0 falharam** (4 arquivos).
- `node scripts/check.mjs`: sintaxe de todos os `.js`/`.mjs` e igualdade das fontes geradas; inclui o novo par de consentimento.
- Sintaxe de `app-source.txt` e `git diff --check` verificadas.
- Testes incluem navegador simulado com armazenamento bloqueado/legado, tag ausente no primeiro acesso e na falha de API, grant/revoke após carregamento, sincronização, expiração, respostas em voo, escolhas, cookies/hash/isolamento, 409, origem/payload, sessão técnica e autorização estatística. As migrations são executadas duas vezes em SQLite local em memória sobre o schema real; constraints e rollback são exercitados. Nenhum banco de produção foi acessado.

Pendências e riscos:

- **As migrations não foram aplicadas.** A nova versão depende das três tabelas antes de ser colocada em operação. Rotas antigas de main continuam compatíveis; vínculos publicados em `public_routes` são atualizados na republicação do funil. Alterações administrativas de domínio exigem republicação para atualizar esses vínculos.
- Dados reais da empresa continuam pendentes e placeholders permanecem bloqueantes no checklist. Não houve preenchimento fictício no produto.
- Não houve validação em navegador real/mobile, reprodução de vídeo real, medição de primeiro quadro ou contato com bibliotecas remotas. A suíte usa DOM e D1 simulados e SQLite local; ainda é necessária homologação visual nos dispositivos previstos.
- Revogação em memória sem conectividade protege esta página e abas alcançadas pela sincronização; persistência da revogação depende da retentativa conseguir chegar à API. Se cookies próprios também forem bloqueados pelo navegador, métricas do servidor permanecem negadas sem recibo recuperável; a escolha não persiste após recarregar.

## Fase 5 — Manifesto v2, migração local e guia de deploy

Implementada localmente em 11/11/2026. Sem comandos de rede, deploy, API Cloudflare, alterações D1/R2 de produção, push ou commit.

Alterados `funnel-import.js`/`funnel-import-source.txt`, `funnel-schema.json`, `importer.js`, `import-ui-source.txt` e `app-source.txt`. Criados `scripts/migrate-compliance-funnels.mjs`, `scripts/compliance-funnels.config.json`, `tests/manifest.test.mjs`, `tests/fixtures/compliance-workspace.json` e `docs/DEPLOY-COMPLIANCE.md`. Script de sincronização e loader já existiam e foram reutilizados; model/model-source permanecem iguais.

- Manifesto v2 exporta `funnel.advertiserOverride`, `funnel.advertiserProfile` (cópia portátil do perfil efetivo), `publicPresentation` e políticas por listas explícitas. Logos usam `@asset` com a infraestrutura existente. Exportação recebe o perfil global e informa os dados públicos incluídos antes do download. Não exporta publicação, revisão documental, aprovação editorial, tokens ou recibos. Graph/etapas/respostas usam campos explícitos.
- Importação aceita v1/v2, remapeia IDs e mantém o perfil portátil como override do novo funil, sem substituir identidade global do destino. Import v1 sem identidade continua herdando o workspace. Toda importação cria rascunho sem revisão documental; o checklist exige nova revisão. Modelo `/funil-modelo.json` usa dados explicitamente fictícios e checkout `PENDENTE`. Schema declara novos objetos com `additionalProperties:false`.
- Migração lê apenas JSON local (`id`, `revision`, `state` ou `data`), exige main e IDs/slugs/ofertas esperados, imprime diff e valida com checklist existente. Padrão dry-run; `--emit-sql[=arquivo]` cria arquivo novo, sem executar SQL. UPDATE condicionado à revisão, idempotência sobre estado atualizado e preservação de nomes, slugs e publicação anterior. `--allow-pending` autoriza exclusivamente rascunhos incompletos; não marca documentos revisados nem publica. Logos aparecem como instruções comentadas, não como uploads executados.
- Guia cobre backup, migrations, módulos completos, configuração/bindings/secrets por nome, particularidade dos imports de texto, biblioteca/R2, migração revisada, republicação individual, homologação e rollback que preserve histórico.

Validação final local:

- `node --test`: **5 arquivos passaram, 0 falharam**.
- `node --test --test-isolation=none tests/*.test.mjs`: **85 testes passaram, 0 falharam**.
- `node scripts/check.mjs`: `node --check` de todos os `.js`/`.mjs` e igualdade dos pares passaram. Sintaxe de app/import-ui também verificada; `git diff --check` passou.
- Casos novos: v1, v2, round-trip, logo, identidade portátil em outro workspace, revisão removida, ausência de segredo administrativo, pendências bloqueantes, revisão SQL, preservação de nomes/slugs/publicação, slug divergente e migração idempotente. Fixture exclusivamente fictícia; não representa backup de produção.

Pendências finais e riscos:

- Razão social, CNPJ, endereço, e-mail e WhatsApp reais da empresa e identificação da plataforma; cinco checkouts e instruções reais de reembolso. Conferir identidade com checkout.
- Cadastrar logos na biblioteca e substituir caminhos locais por referências válidas; SVG pode exigir conversão local para formato aceito. Upload R2 isolado não cria registro de mídia. O checklist continuará bloqueando os caminhos do config original.
- Aplicar as três migrations e enviar todos os módulos apenas por operação autorizada futura; revisar documentos e republicar ambos os funis manualmente. A revisão legal permanece pendente de propósito mesmo após preencher os dados.
- Homologação em navegador/mobile real, rede do Pixel, reprodução, UTMs, tempo até primeiro quadro, domínios e retenção continuam necessárias. Nenhum desses testes operacionais foi realizado nesta fase.
- SQL contém dados públicos da empresa; guardar backup, plano e arquivo gerado em local restrito. Revisão concorrente produz zero linhas atualizadas; requer novo backup/plano, não remoção da condição.

## Revisão final

Fase 6 realizada localmente em 11/11/2026. Revisado o diff de `976284b..HEAD`, incluindo Worker, painel/player, checkout, modelos, importação/exportação, documentos, rotas, migrations, scripts e assets. Nenhum comando de rede, deploy, acesso à API Cloudflare, alteração de produção, push ou commit foi executado.

Correções:

- `consent.js` e `consent-source.txt`: refresh de rotina preserva o estado durante o GET; respostas equivalentes não notificam novamente a interface nem o adaptador Meta. Recusa válida permanece sem banner. Resposta desconhecida/expirada bloqueia; mudanças efetivas atualizam o estado e as versões. Bloqueio explícito e mensagens `block` invalidam imediatamente respostas em voo.
- Falha de refresh preserva escolhas que já negam todas as tags. Quando havia permissão de marketing ou estatísticas, bloqueia as categorias opcionais e apresenta o banner uma vez; falhas subsequentes não recriam o banner nem repetem limpeza de cookies/revoke. O adaptador Meta só executa grant/revoke e limpeza na mudança efetiva de permissão. Retentativas de revogação continuam disponíveis.
- Uma resposta antiga de POST já invalidada por bloqueio não é reportada como escolha salva, evitando anunciar sucesso e fechar o banner com estado obsoleto.
- `app-source.txt`: removida a mensagem desatualizada que dizia que rotas e persistência documental ainda seriam implementadas. A prévia descreve o funcionamento atual da publicação.
- `tests/text-hooks.mjs`: o loader agora trata também `funnel-schema.json` como texto, conforme a regra Text documentada para o Worker. Novo teste verifica o JSON servido pela rota; o loader anterior transformava esse asset em objeto e mascarava a fidelidade da simulação.

Evidências da revisão:

- Testes de navegador simulado exercitam focus/sincronização repetidos após aceite e recusa, falha de rede repetida, recuperação e bloqueio entre abas. Contam banners, escritas de cookies e comandos do Pixel, além de conferir o bloqueio de eventos.
- Testes adicionais cobrem refresh concorrente, respostas em voo, expiração, documentos alterados, personalização sem permissões e personalização somente estatística.
- SQLite local executa os statements reais produzidos por `publish()`: colisão tardia de rota e revisão concorrente revertem o lote inteiro, tanto em main quanto em conta. Workspace, publicação e documentos permanecem intactos; mídia não é tornada pública após a falha. A garantia em produção depende da transação de `DB.batch` e das constraints do schema fornecido.
- Resolução de rotas testada em SQLite com três workspaces e o mesmo ID local de funil; vínculo com publicação de outro workspace retorna ausência. Consultas públicas usam host/caminho e escopo de workspace, sem confiar em workspace informado pelo visitante.
- Conferidos escaping de HTML, protocolos de links, placeholders bloqueantes, imports/rotas dos módulos novos no Worker e igualdade de todos os pares gerados. Verificação de ausência de divulgação proibida ampliada para os módulos públicos e o painel. Mantidos controles do player, proporção 9:16, “Iniciar com som”, decisões, cinco UTMs, query/fragmento e `ys_sid` já existente no checkout; o código original não gerava `ys_sid` novo.

Validação local final:

- `npm test`: 5 arquivos passaram, 0 falharam.
- `node --import ./tests/loader.mjs --test --test-isolation=none "tests/**/*.test.mjs"`: **98 testes passaram, 0 falharam**. Execução complementar apresenta a contagem individual, pois o modo isolado deste ambiente reporta arquivos.
- `node scripts/check.mjs`: `node --check` em todos os `.js`/`.mjs` e igualdade dos seis pares passaram. Sintaxe dos módulos `*-source.txt` também verificada com `node --input-type=module --check`. `git diff --check` passou.

Riscos remanescentes e homologação manual:

- Dados reais de razão social, CNPJ, endereço, e-mail, WhatsApp e identificação da plataforma continuam pendentes. Checkouts reais, canais de reembolso, logos na biblioteca e revisão editorial/documental também precisam de conclusão. Placeholders dos modelos/configurações continuam intencionais e bloqueiam publicação; nenhum dado de empresa foi inventado.
- As três migrations ainda exigem aplicação futura autorizada antes da operação; não houve republicação. Alterações de vínculos de domínio já publicados exigem republicação para atualizar `public_routes`. Conferir domínio raiz/subcaminho, desativação, colisões e rollback no ambiente de homologação.
- Homologar Safari iOS, Chrome Android e navegadores internos dos anúncios: primeiro toque com som, pré-carregamento, decisões, retorno/reinício, proporção 9:16, telas estreitas, orientação, teclado, safe areas, posição do banner e acesso ao checkout com UTMs/`ys_sid`. Medir tempo até vídeo pronto e primeiro quadro com os mesmos vídeos e condições.
- Com ferramentas de rede do navegador, confirmar ausência de chamadas opcionais antes do aceite/após recusa, grant e somente eventos futuros após aceite, revoke e interrupção após revogar, expiração, perda/retorno da rede e sincronização entre abas. Bibliotecas remotas não foram carregadas nesta revisão.
- Revogação offline bloqueia a página e abas alcançadas, mas depende de retentativa para persistir no servidor. Não consegue desfazer chamadas já enviadas. Cookies bloqueados podem impedir persistência após recarga. Revisão jurídica/editorial das alegações e políticas, retenção e identificação final permanecem manuais.
