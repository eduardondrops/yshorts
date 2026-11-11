A proposta é transformar compliance em parte do modelo de publicação: cada versão publicada deve conter identidade do anunciante, apresentação textual, documentos legais e configuração de consentimento consistentes entre si. A publicação precisa validar esse conjunto no servidor.

Nenhum arquivo foi modificado. A análise considera o snapshot local; ele não contém os dados D1 dos dois funis, os vídeos reais nem as migrations originais. Portanto, consigo confirmar comportamentos do código, mas não os checkouts, responsáveis ou conteúdos atualmente publicados.

Também ajustaria a expectativa de “sem reprovação/strike”: essas mudanças eliminam falhas técnicas e de transparência identificáveis, mas aprovação depende igualmente do anúncio, das alegações nos vídeos, da oferta e do checkout externo. Não existe garantia técnica de aprovação.

**1. O que o código confirma — e onde diverge da auditoria**

| Ponto | Evidência no código | Diagnóstico |
|---|---|---|
| Identidade do anunciante | `publish()` em [worker.js](worker.js:69) publica nome, tema, Pixel, produto, grafo e mídias. Não publica perfil do responsável. | A lacuna existe no modelo e na interface pública. A imagem do produto não equivale a logo/identificação do fornecedor. |
| Páginas legais | `handle()` e `publication()` em [worker.js](worker.js:98) não implementam documentos legais. | `/f/<slug>/privacidade` seria interpretado como parte do slug; `/privacidade` só funcionaria se fosse uma rota cadastrada como funil, não como documento. |
| Consentimento | Há handlers `accept-pixel` e `reject-pixel` em [app-source.txt](app-source.txt:283). | Eles gravam `yes`/`no` em `localStorage`, mas não encontrei geração do banner `#pixel-consent`. |
| Disparo do Pixel | `bootPublic()` e `activatePixel()` em [app-source.txt](app-source.txt:349). | Visitante novo, sem autorização armazenada, não carrega o Pixel por esse fluxo. Uma autorização antiga `ys-marketing-<id>=yes` permite carregar `fbevents.js` e disparar `PageView`. |
| Prova de consentimento | Mesmos handlers e APIs públicas do Worker. | Não há registro no D1, versão do aviso, prazo, personalização ou fluxo efetivo de revogação. O registro local atual é insuficiente para demonstrar como a autorização ocorreu. |
| Eventos internos | `startPlayer()` chama `track('session_started')`; `track()` envia eventos para `/api/public/events`. | A medição própria em D1 começa independentemente do consentimento de marketing. Bloquear apenas o Pixel não resolve toda a classificação de dados. |
| Primeira tela | `showStart()` em [app-source.txt](app-source.txt:135); [index.html](index.html:1). | O HTML inicial contém `#app` vazio, título e descrição genéricos do yshorts. O conteúdo depende de JavaScript. |
| Nome público | `bootPublic()` procura `.live-caption`, mas o markup atual de `startPlayer()` não cria esse elemento. | Existe uma tentativa de mostrar o nome, sem efeito no layout atual. |
| Checkout vazio | `validateGraph()` em [model.js](model.js:50). | Só valida `checkoutUrl` quando preenchida; uma oferta vazia pode passar. |
| Checkout herdado | `resolveCheckout()` em [checkout-source.txt](checkout-source.txt:1). | Uma oferta sem URL própria pode usar a única URL válida existente nas demais ofertas. Isso é comportamento real e deve ser preservado ou substituído explicitamente. |
| Falha no checkout | `checkout()` em [app-source.txt](app-source.txt:157). | Há proteção no clique: mostra erro e não navega. Ela ocorre tarde demais; deveria bloquear publicação. |

Há ainda uma distinção importante: adicionar texto visível e HTML renderizado pelo servidor é recomendável, mas não existe uma regra universal de reprovação automática por “primeira tela sem título”. O Google exige destino funcional, rastreável e com valor original; uma página feita apenas para encaminhar o usuário também pode ser reprovada. O quiz precisa oferecer conteúdo útil, coerente com anúncio e oferta. [Requisitos de destino do Google Ads](https://support.google.com/adspolicy/answer/6368661?hl=en).

**2. Modelo proposto: perfil do workspace e substituições por funil**

Manteria o perfil dentro de `state`, aproveitando a persistência JSON atual de `workspace` e `account_workspaces`. Não é necessário criar uma tabela apenas para esses campos.

Estrutura proposta:

```json
{
  "advertiserProfile": {
    "brandName": "",
    "logo": "",
    "legalType": "PJ",
    "legalName": "",
    "cnpj": "",
    "email": "",
    "whatsapp": "",
    "address": null
  }
}
```

Por funil:

```json
{
  "advertiserOverride": {},
  "publicPresentation": {
    "title": "",
    "description": ""
  },
  "compliance": {
    "educationalNotice": {
      "enabled": false,
      "text": ""
    },
    "metaNonAffiliation": false,
    "refund": {
      "withdrawalDays": 7,
      "requestInstructions": ""
    },
    "legalReview": null
  }
}
```

Regras concretas:

- `resolveAdvertiserProfile(state.advertiserProfile, funnel.advertiserOverride)` resolve a herança.
- Campo ausente no override herda; a interface oferece “Usar dado do workspace”. Não aceitar string vazia como maneira silenciosa de apagar um campo obrigatório.
- `brandName`, logo, identificação do responsável, e-mail e WhatsApp são obrigatórios pela regra de produto solicitada.
- PJ exige razão social e CNPJ; PF exige nome completo. Não inventar dados nem usar o e-mail de login como contato público automaticamente.
- CNPJ validado por formato e dígitos verificadores; isso não comprova titularidade ou situação cadastral.
- WhatsApp normalizado para formato internacional e convertido em link `wa.me`; e-mail convertido em `mailto:`.
- Logo preferencialmente na biblioteca R2 do próprio workspace, com validação de propriedade e disponibilidade.
- Dados públicos ficam separados dos dados administrativos e de cobrança.

Alterar o perfil do workspace deve mostrar quais funis herdam os campos. **Salvar o perfil altera rascunhos; atualizar o público exige republicação**, individual ou em lote validado. Assim não se muda o responsável de uma publicação sem atualizar seus documentos.

Há uma ressalva à ideia de endereço sempre opcional: o Decreto nº 7.962/2013 exige endereço físico e eletrônico nos meios usados para oferta ou contratação de consumo, além da identificação do fornecedor. O campo pode ser opcional no cadastro inicial, mas proponho torná-lo bloqueante na publicação de ofertas comerciais sujeitas a essa regra. O caminho PF também exige revisão do documento identificador aplicável. [Decreto nº 7.962/2013, art. 2º](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm).

**3. Documentos legais automáticos e rotas**

Criar templates PT-BR com preenchimento estruturado, sem HTML arbitrário fornecido pelo usuário.

| Documento | Conteúdo mínimo do template |
|---|---|
| Privacidade | Controlador e contato; dados tratados; finalidades e bases legais; sessão técnica versus métricas opcionais; fornecedores efetivamente usados; retenção; direitos; revogação; transferências internacionais quando aplicáveis; checkout externo. |
| Termos | Responsável, funcionamento do quiz, natureza do conteúdo, descrição da oferta, condições de acesso/entrega e relação com o checkout externo. |
| Reembolso | Direito de arrependimento de 7 dias nas contratações aplicáveis, marco de contagem conforme art. 49, canal e instruções para solicitação, restituição e eventuais garantias comerciais adicionais. |

O texto de reembolso não deve condicionar o direito legal a não ter assistido ao conteúdo nem transferir toda a responsabilidade ao processador de pagamento. Garantias comerciais maiores podem complementar o prazo legal. [CDC, art. 49](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm?ltclid=undefined&ponto=undefined&s=entrega).

Não listar Resend como destinatário de dados do visitante se o funil não envia e-mails. Neste snapshot ele aparece no fluxo de autenticação; a política pública precisa refletir o tratamento real.

Na publicação, gerar um conjunto imutável de documentos com:

```text
templateVersion
documentSetId
profileHash
contentHash
publishedAt
privacy / terms / refund
```

Guardar o identificador no snapshot. Mudanças relevantes de finalidade, responsável ou fornecedores exigem novos documentos e nova avaliação do consentimento.

Rotas:

| Contexto | Funil | Documentos |
|---|---|---|
| Plataforma | `/f/<slug>` | `/f/<slug>/privacidade`, `/termos`, `/reembolso` |
| Domínio próprio na raiz | `/` | `/privacidade`, `/termos`, `/reembolso` |
| Domínio próprio com caminho | `/quiz` | `/quiz/privacidade`, `/quiz/termos`, `/quiz/reembolso` |

Na primeira linha da tabela, `/termos` e `/reembolso` são sufixos de `/f/<slug>`.

Implementar `resolvePublicRoute(hostname, pathname)` antes da resolução genérica de páginas. Ele retorna publicação, workspace, caminho-base e tipo de documento.

Cuidados necessários:

- Usar o host efetivo da requisição; não aceitar `hostname` arbitrário no corpo.
- Reservar os caminhos legais e detectar conflitos com domínios já cadastrados.
- Não redirecionar `/privacidade` do domínio custom para o painel da plataforma.
- Em `yshorts.site/privacidade`, servir a política da plataforma, quando implementada; não escolher arbitrariamente um anunciante.
- Documentos em HTML completo, sem sessão de player ou Pixel obrigatório, com `GET`/`HEAD`, links normais e retorno ao funil.
- Funil inexistente, desativado ou vínculo inválido retorna 404.
- Escapar todos os dados interpolados e validar protocolos dos links.

Hoje `publication()` lê os domínios do workspace `main`, e contas comuns são impedidas de gravar domínios por `saveWorkspace()`. Isso pede tratamento explícito de propriedade das rotas; não basta acrescentar três `if`s de pathname.

**4. Layout público sem comprometer o vídeo**

Criar uma estrutura pública própria, renderizada pelo Worker:

```text
Cabeçalho: logo + nome da marca
H1: título público
Parágrafo: descrição pública
Player 9:16
Aviso educativo, quando habilitado
Rodapé: responsável + contatos + documentos + preferências de cookies
```

O rodapé deve ser **permanente abaixo do vídeo, no fluxo da página**. Evitaria `position: fixed` sobre o player: isso encobre respostas e checkout em telas pequenas. Se a intenção for mantê-lo sempre na viewport, precisará de espaço reservado e validação específica; não deve ser o comportamento inicial.

O Worker deve entregar título, descrição, identidade e links já no HTML. `bootPublic()` inicializa apenas a área interativa e não substitui esse conteúdo com `$('#app').innerHTML`.

Mudanças específicas:

- Criar `renderPublicFunnelHTML(snapshot, route)`.
- Publicar `publicPresentation` no snapshot; hoje nem a descrição interna é incluída por `publish()`.
- Gerar `<title>`, meta description e canonical coerentes com a rota pública.
- Exibir o mesmo conteúdo a visitantes e rastreadores.
- Manter “Iniciar com som” como gesto de reprodução; não vinculá-lo a aceitar cookies.
- Logo com dimensões reservadas e texto alternativo; falha de imagem não deve remover o nome da marca.
- Aviso educativo visível desde a primeira tela, sem ocupar a área de decisões.
- Frase opcional: “Este site não é afiliado à Meta ou ao Facebook.”

O CSS exige cuidado: há regras acumuladas de `.live-view`, `.live-player-layout` e `.quiz-live-view`, incluindo altura desktop de `90dvh` em [style.css](style.css:309). O espaço necessário para cabeçalho e rodapé deve ser recalculado, mantendo rolagem e proporção 9:16.

Não colocar geração de documentos, validação remota de checkout ou confirmação de consentimento no caminho crítico de iniciar o vídeo.

**5. Consentimento: corrigir o banner e controlar todas as tags**

Criar um módulo único de consentimento, separado do player, com estados:

```text
unknown → accepted | rejected | customized
qualquer escolha → nova escolha ou revogação
```

Categorias:

| Categoria | Comportamento |
|---|---|
| Necessários | Sessão técnica, segurança e armazenamento da própria escolha; explicar a finalidade. |
| Estatísticas | Desligadas por padrão; controlam métricas opcionais, inclusive próprias quando assim classificadas. |
| Marketing | Desligado por padrão; controla Meta e futuras integrações Google/Taboola. |

Banner com **Aceitar opcionais**, **Recusar opcionais** e **Personalizar**, sem opções previamente marcadas e com destaque comparável. Rodapé com “Preferências de cookies”. Recusar deve permitir assistir e comprar normalmente. Essas escolhas seguem a orientação da ANPD sobre transparência e liberdade de consentimento. [Guia de cookies da ANPD](https://www.gov.br/anpd/pt-br/assuntos/noticias-periodo-eleitoral/anpd-lanca-guia-orientativo-201ccookies-e-protecao-de-dados-pessoais201d?exec=1ba5018).

Implementação proposta:

1. Estado inicial bloqueia scripts opcionais.
2. Preferência válida pode ser recuperada por cookie próprio opaco, `Secure`, `HttpOnly`, `SameSite=Lax`, limitado ao host e identificado por escopo do funil.
3. Consentimento inclui workspace, funil, versão dos documentos, versão do aviso, categorias, horário e validade.
4. Chaves antigas `ys-marketing-*` não serão convertidas em autorização nova: falta contexto e prova.
5. Ausência, expiração, corrupção ou indisponibilidade de armazenamento mantém tags bloqueadas.
6. A escolha pode funcionar em memória quando armazenamento estiver indisponível, sem interromper o player.
7. Para habilitar marketing, registrar a escolha antes de liberar as tags. Falha de registro mantém marketing bloqueado, mas não o vídeo.
8. Revogação bloqueia imediatamente novos disparos, limpa filas e remove cookies próprios de marketing quando tecnicamente possível. Registrar depois com retentativa; não esperar a rede para parar os eventos.
9. Não reproduzir retroativamente a navegação anterior ao consentimento.
10. Sincronizar mudanças entre abas do mesmo escopo.

**Meta:** substituir a condição atual “existe `window.fbq`” em `track()` por `canTrack('meta')`, consultada a cada evento. Controlar carregamento do script e comandos de consentimento `grant`/`revoke` da integração Meta. Testar revogação após a biblioteca já estar carregada; remover a tag `<script>` sozinha não desfaz sua execução.

**Google:** Consent Mode v2 é específico do Google, não o nome da solução de consentimento da Meta. Se houver integração Google, usar inicialmente o modo básico, com `ad_storage`, `analytics_storage`, `ad_user_data` e `ad_personalization` negados por padrão e atualização conforme categorias autorizadas. [Documentação do Consent Mode](https://developers.google.com/tag-platform/security/guides/consent), [modo básico e avançado](https://developers.google.com/tag-platform/security/concepts/consent-mode).

**Taboola:** se o Pixel for adicionado, carregá-lo apenas com marketing autorizado e identificar expressamente o fornecedor nos avisos. Seus termos tratam de transparência e evidência de consentimento. [Termos de privacidade para anunciantes](https://policies.taboola.com/advertiser-privacy-terms/).

Receber tráfego Google/Taboola não exige instalar suas tags agora. Proponho preparar os adaptadores e manter integrações não configuradas desligadas.

Para os eventos D1, separar funcionamento técnico de análise de comportamento. Nesta implementação inicial, manter somente sessão técnica antes da escolha; enviar métricas opcionais após consentimento estatístico. O servidor também deve rejeitar eventos opcionais sem autorização válida.

No funil de bebês, não enviar respostas, variáveis de saúde ou identificadores de etapas semanticamente sensíveis para plataformas de anúncios. Os atuais `funnel_id` e `step_id` precisam entrar nessa revisão, mesmo sem envio do texto das respostas.

**6. Checklist bloqueante de publicação**

Criar `validatePublication({state, funnel, media, documents})`, compartilhado entre prévia administrativa e servidor. `publish()` continua sendo a autoridade final: chamar a API diretamente não pode contornar o checklist.

| Verificação | Resultado |
|---|---|
| Grafo, vídeos, destinos e configurações existentes | Bloqueia conforme validações atuais. |
| Nome da marca, logo disponível e identificação do responsável | Bloqueia. |
| E-mail e WhatsApp válidos | Bloqueia. |
| Identificação fiscal/endereço exigíveis para a oferta | Bloqueia conforme regra aplicável. |
| Título e descrição públicos não vazios | Bloqueia. |
| Documentos geráveis, sem placeholders e revisados para o conjunto atual | Bloqueia. |
| Checkout efetivo de cada oferta | Bloqueia se ausente, inválido ou ambíguo. |
| Pixel ativado sem ID válido | Bloqueia. |
| Rotas legais em conflito com vínculos existentes | Bloqueia. |
| Aviso educativo opcional | Não bloqueia universalmente; recomendar para conteúdo de saúde. |
| Não afiliação à Meta | Opcional. |
| Alegações, depoimentos e coerência anúncio/oferta | Exige revisão editorial; preenchimento de campos não comprova adequação. |

Para checkout, extrair `safeCheckoutURL()`, `resolveCheckout()` e `checkoutDestination()` para módulo compartilhado, usado pelo servidor e pelo navegador. Cada oferta passa pela mesma resolução:

- URL própria válida: aceita.
- Sem URL própria, mas existe exatamente um checkout compartilhado válido: aceita, com indicação “Herdado”.
- Nenhuma URL: `CHECKOUT_MISSING`.
- Múltiplas URLs e oferta sem escolha própria: `CHECKOUT_AMBIGUOUS`.
- URL própria inválida: `CHECKOUT_INVALID`, sem fallback silencioso.

Não fazer `fetch()` arbitrário a URLs importadas durante a publicação: adicionaria SSRF, latência e falsos negativos. Verificação HTTP, se implementada, deve ser separada, restrita e informativa.

Formato de pendência:

```json
{
  "code": "CHECKOUT_MISSING",
  "severity": "error",
  "scope": "node",
  "nodeId": "offer",
  "path": "graph.nodes[3].checkoutUrl",
  "message": "Configure o checkout desta oferta.",
  "action": "open-node"
}
```

Expandir `issueList()`, `showGraphIssues()` e `focusIssue()` para abrir também perfil da marca, apresentação e documentos. Hoje só pendências com `nodeId` têm ação de correção.

A revisão dos documentos deve registrar o hash do conjunto revisado. Alterar responsável, oferta ou política invalida essa revisão; um checkbox antigo não pode aprovar conteúdo novo.

**7. Persistência D1 e SQL proposto**

Manter perfil e configurações nos JSON existentes. Acrescentar três estruturas: documentos imutáveis, recibos de consentimento e resolução de rotas por workspace.

SQL inicial proposto — deve ser conciliado com o schema real antes de execução:

```sql
CREATE TABLE publication_document_sets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  funnel_id TEXT NOT NULL,
  publication_version INTEGER NOT NULL,
  template_version TEXT NOT NULL,
  profile_hash TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  documents_json TEXT NOT NULL CHECK(json_valid(documents_json)),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE(workspace_id, funnel_id, publication_version)
);

CREATE TABLE consent_receipts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  funnel_id TEXT NOT NULL,
  publication_version INTEGER NOT NULL,
  document_set_id TEXT NOT NULL,
  notice_version TEXT NOT NULL,
  subject_token_hash TEXT NOT NULL,
  hostname TEXT NOT NULL,
  action TEXT NOT NULL CHECK (
    action IN ('accept', 'reject', 'customize', 'withdraw')
  ),
  analytics INTEGER NOT NULL CHECK(analytics IN (0, 1)),
  marketing INTEGER NOT NULL CHECK(marketing IN (0, 1)),
  previous_receipt_id TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  expires_at INTEGER NOT NULL
);

CREATE INDEX consent_receipts_subject_idx
  ON consent_receipts(
    workspace_id, funnel_id, subject_token_hash, created_at
  );

CREATE INDEX consent_receipts_expiry_idx
  ON consent_receipts(expires_at);

CREATE TABLE public_routes (
  hostname TEXT NOT NULL,
  base_path TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  publication_id TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
  PRIMARY KEY(hostname, base_path)
);
```

`publication_id` deve receber o identificador produzido por `publicationId(env, id)`, enquanto `funnel_id` nas tabelas auxiliares representa o ID local, sempre acompanhado do workspace.

Outras decisões:

- Snapshot recebe `complianceVersion`, perfil resolvido, apresentação e `documentSetId`.
- Documentos são inseridos no mesmo lote transacional da publicação.
- Recibos registram mudanças; não sobrescrever a autorização anterior.
- Não armazenar IP bruto, user-agent completo ou respostas do quiz como prova de consentimento.
- Política inicial sugerida: preferência válida por 180 dias; retenção da prova definida separadamente, com justificativa e rotina de expurgo. Esses prazos são decisões operacionais a revisar, não prazos legais universais.
- Criar rotina agendada de limpeza; o Worker mostrado só declara `fetch()`.
- Verificar constraints reais que sustentam o controle de revisão: o padrão atual usa `revision=0` para sinalizar concorrência. Não assumir atomicidade desse mecanismo sem inspecionar o DDL.

**8. Contratos de API**

| Endpoint | Contrato proposto |
|---|---|
| `GET /api/admin/workspace` | Inclui `advertiserProfile` e novos campos dos funis. |
| `PUT /api/admin/workspace` | Mantém `{state, revision}`; valida formato dos campos, permitindo rascunho incompleto. |
| `POST /api/admin/compliance/check` | Recebe `{funnelId, revision}`; retorna `{ready, issues, warnings, effectiveProfile}`. Sem publicar. |
| `POST /api/admin/publish` | Mantém contrato atual; retorna 422 com pendências estruturadas ou publicação com `documentSetId`. |
| `GET /api/admin/legal/preview?funnelId=...` | Prévia autenticada dos templates resolvidos. |
| `GET /api/public/consent?path=...` | Resolve o funil pelo host/caminho; retorna estado, categorias, versões e URLs legais. |
| `POST /api/public/consent` | Recebe caminho, versões exibidas, ação e categorias; deriva workspace/funil no servidor, registra recibo e define cookie opaco. |
| `POST /api/public/events` | Mantém tipos existentes; passa a verificar autorização para medição opcional. |

Consentimento pode ser dado em página legal, sem iniciar player; por isso o endpoint não deve exigir sessão de vídeo. Associar posteriormente a preferência válida à sessão técnica.

Preservar `originGuard()`, validar versões contra a publicação, limitar payload e aplicar proteção contra abuso. A API pública não aceita um `workspaceId` fornecido pelo visitante como fonte de autoridade.

Se as versões exibidas estiverem obsoletas, responder com conflito e os dados atuais para nova apresentação; não registrar autorização para um texto diferente do visto.

**9. Importação, exportação e modelo para download**

Atualmente `planFunnelImport()` constrói o funil com campos explícitos, e `exportFunnelManifest()` usa uma lista `pick(...)`. Só mudar o JSON Schema faria os campos novos serem descartados.

Proponho formato de manifesto v2, mantendo importação de v1:

- Adicionar `advertiserOverride`, `publicPresentation`, `compliance` e uma cópia portátil do perfil efetivo.
- Exportar logo como referência de imagem `@asset`, usando o mecanismo existente de mídias.
- Exportação recebe o perfil do workspace para resolver herança.
- Ao importar em outro workspace, preservar a identidade exportada como override do novo funil; não sobrescrever o perfil global do destino.
- Mostrar claramente os dados pessoais/empresariais incluídos no arquivo antes do download.
- Importação sempre cria rascunho e exige revisão dos documentos.
- Não exportar recibos de visitantes, tokens, aprovação editorial anterior ou estado de publicação.
- v1 importa com novos campos vazios/herdados e avisos de pendência; não precisa estar publicável para ser importável.
- `/funil-modelo.json`, gerado por `exampleFunnelManifest()`, inclui todos os campos novos, exemplos claramente fictícios e checkout pendente destacado.

Atualizar `funnel-schema.json`, parser, exportador e exemplo juntos. O schema usa `additionalProperties: false` em objetos, portanto extensões precisam ser declaradas explicitamente.

**10. Aplicação nos dois funis existentes**

A busca local não encontrou os slugs informados. A aplicação deve começar com leitura dos workspaces e snapshots publicados no D1, identificando IDs, versões, domínios e checkouts reais.

| Funil | Preenchimento inicial proposto |
|---|---|
| `primeiros-90-dias-quiz-helena` | Título: “Primeiros 90 dias do meu bebê — quiz com a Helena”. Descrição sugerida: “Explore conteúdos educativos sobre os primeiros meses do bebê em um quiz de vídeos interativos.” Aviso: “Conteúdo educativo. Não substitui orientação de um pediatra ou profissional de saúde.” |
| `manual-cachorro-domestico-thor` | Marca candidata: “Academia Thor”, a confirmar. Título: “Manual do Cachorro Doméstico · Academia Thor”. Descrição sugerida: “Explore orientações educativas sobre rotina e convivência com seu cachorro em um quiz de vídeos interativos.” Aviso veterinário opcional conforme conteúdo. |

Não deduzir que Helena ou Thor sejam os responsáveis legais. Não usar o mesmo perfil para ambos sem confirmar que representam o mesmo fornecedor; marcas distintas no mesmo workspace usam override.

Procedimento de migração:

1. Exportar estado, snapshots, vínculos e versões para recuperação.
2. Gerar relatório somente de leitura dos campos faltantes e de todas as ofertas.
3. Obter dados reais do responsável, logo e canais de contato.
4. Resolver cada checkout, incluindo ofertas que hoje dependem de herança.
5. Preencher apresentação e configurações por slug, com atualização condicionada à revisão.
6. Gerar documentos e realizar revisão editorial dos vídeos, promessas e condições da oferta.
7. Validar em ambiente de homologação, inclusive domínio custom.
8. Republicar cada funil, verificando versão anterior esperada.
9. Confirmar páginas e consentimento antes de encaminhar novas campanhas.

A migração deve ser idempotente, ter modo `dry-run` e não republicar automaticamente funis incompletos. Sessões antigas precisam deixar de usar o mecanismo legado de autorização; autorizações antigas não devem ser reaproveitadas.

**11. Arquivos a alterar/criar**

| Arquivo | Mudança |
|---|---|
| [worker.js](worker.js:1) | Rotas públicas/legais, SSR, APIs, validação final, snapshot e persistência transacional. |
| [app-source.txt](app-source.txt:1) | Perfil, overrides, apresentação, checklist, revisão de documentos, inicialização pública e integração com consentimento. |
| [model.js](model.js:1) e [model-source.txt](model-source.txt:1) | Normalização e compatibilidade dos novos campos; integração da validação compartilhada. |
| [accounts.js](accounts.js:12) | Perfil vazio em `emptyAccountWorkspace()`. |
| [checkout-source.txt](checkout-source.txt:1) | Reutilizar o resolvedor compartilhado. |
| [funnel-import.js](funnel-import.js:1) e [funnel-import-source.txt](funnel-import-source.txt:1) | Parser/exportador v2, logo, perfil portátil e modelo. |
| [funnel-schema.json](funnel-schema.json:1) | Definições e compatibilidade dos manifestos. |
| [importer.js](importer.js:1) e `import-ui-source.txt` | Prévia das pendências, revisão e preservação da identidade importada. |
| [index.html](index.html:1) | Preservar shell administrativo e acomodar separação do HTML público. |
| [style.css](style.css:1) | Layout público, documentos, banner e checklist com estilos restritos ao contexto. |
| `funnel-lifecycle.js`, `product-lifecycle.js` | Integrar desativação/restauração de rotas e verificar efeitos sobre documentos/mídias. |
| **Novo `compliance.js` + módulo servido ao navegador** | Resolver perfil e validar publicação com as mesmas regras. |
| **Novo `checkout.js` compartilhado** | Funções puras de resolução de checkout para Worker e navegador. |
| **Novo `legal-pages.js`** | Templates PT-BR, versões, hashes e renderização segura. |
| **Novo `public-pages.js`** | Resolver/renderizar shell público e documentos. |
| **Novo módulo de consentimento cliente e servidor** | Banner, estados, recibos e adaptadores das tags. |
| **Novas migrations e testes** | SQL incremental e suíte descrita abaixo. |

Os pares `model.js`/`model-source.txt` e `funnel-import.js`/`funnel-import-source.txt` são atualmente idênticos. O Worker executa os `.js` no servidor e serve os `*-source.txt` ao navegador. A implementação deve gerar esses artefatos de uma fonte única ou verificar igualdade no build, evitando validações diferentes nos dois lados.

Também incluir a logo entre as imagens tornadas públicas por `publish()`. Hoje isso é feito para imagens de produto e elementos visuais, não para uma identidade de marca.

**12. Testes e sequência de entrega**

Como os testes originais não estão no snapshot, criar uma suíte focada nas regras críticas.

| Grupo | Casos essenciais |
|---|---|
| Perfil | Herança, override parcial, remoção do override, PJ/PF, dados faltantes, logo de outro workspace. |
| Checkout | Todas as ofertas vazias; única URL herdada; múltiplas URLs; URL inválida; HTTPS; credenciais na URL; UTMs. |
| Publicação | API direta bloqueada; 422 com destinos de correção; revisão concorrente; falha transacional sem publicação parcial. |
| Documentos | Placeholders, escaping/XSS, versões, responsável correto, 404, `HEAD`, ausência de tags e sessão de vídeo. |
| Domínios | Plataforma, custom raiz/subcaminho, colisões, funil desativado, separação entre workspaces. |
| Consentimento | Primeiro acesso, recusa, personalização, aceite, revogação, expiração, legado, armazenamento bloqueado, múltiplas abas e falha de API. |
| Rede | Antes de autorização e após recusa: nenhuma chamada às tags opcionais; após revogação: nenhum novo evento opcional. |
| Métricas D1 | Servidor impede envio sem autorização; fluxo técnico continua funcionando. |
| JSON | Import v1/v2, round-trip, logo, identidade em outro workspace, ausência de tokens/recibos. |
| Mobile | Safari iOS, Chrome Android, navegadores internos de anúncios, telas estreitas, teclado, safe areas e orientação. |
| Player | Primeiro toque, som, pré-carregamento, decisões, retorno, reinício e checkout sem interferência do banner. |
| HTML inicial | Título, descrição, marca e links presentes sem executar JavaScript. |

Medir o tempo até o vídeo ficar pronto e até o primeiro quadro antes/depois, com os mesmos arquivos e condições. O aceite de cookies não pode ser requisito para iniciar reprodução.

Ordem de implementação recomendada:

1. **Inventário e recuperação:** schema D1 real, dados dos dois funis, conflitos de domínio e cópias de segurança.
2. **Checkout compartilhado:** corrigir o bloqueio de publicação imediatamente, preservando herança válida.
3. **Modelo e painel:** perfil, override, apresentação, aviso e compatibilidade com rascunhos antigos.
4. **Documentos e rotas:** migrations, templates e publicação versionada.
5. **Shell público:** HTML indexável, cabeçalho e rodapé, com regressão do player.
6. **Consentimento:** registro, revogação, gating de eventos e retirada do mecanismo legado.
7. **JSON e checklist completo:** fechar import/export/modelo e ativar todas as regras bloqueantes.
8. **Migração dos dois funis:** preencher dados reais, revisar, republicar e validar nas URLs finais.

O critério de entrega deve ser verificável: **nenhuma oferta publicada sem checkout resolvível; identidade e documentos acessíveis antes do play; nenhuma tag opcional antes de autorização válida; e player 9:16 preservado nos dispositivos testados**. A revisão dos anúncios, vídeos e checkout permanece parte da liberação de cada campanha.