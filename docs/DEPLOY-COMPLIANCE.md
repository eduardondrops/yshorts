# Deploy do compliance — operação manual

Este roteiro não foi executado. Os comandos remotos abaixo são instruções para o operador autorizado. Resolver erros bloqueantes antes de publicar e preencher a identificação do vendedor antes de escalar anúncios. Dados da empresa e da plataforma precisam ser reais; não copiar os exemplos fictícios do manifesto.

## Preparação e backup

1. Reservar janela de manutenção para impedir edição concorrente e guardar a versão anterior do Worker, seus módulos e configuração. Confirmar conta, IDs do D1 e bucket existentes, sem criar recursos substitutos por engano.
2. Exportar o banco completo, guardar o arquivo em local restrito e testar a restauração em ambiente separado:

```sh
wrangler d1 export yshorts-production --remote --output=backup-antes-compliance.sql
wrangler d1 execute yshorts-production --remote --command="SELECT id,revision,data FROM workspace WHERE id='main'" --json > workspace-query.json
```

Converter o resultado da consulta para arquivo local `backup-main.json` com `{ "id": "main", "revision": <revisão real>, "data": "<JSON do state>" }`. Também é aceito `state` como objeto. Não usar a fixture de teste como backup. Guardar publicações, documentos e recibos no backup integral; o exportador de manifesto não substitui backup.

## Banco e Worker

Aplicar, na ordem, migrations compatíveis com o schema registrado em `docs/d1-schema-producao-2026-11-11.sql`:

```sh
wrangler d1 execute yshorts-production --remote --file=migrations/0001_compliance_documents.sql
wrangler d1 execute yshorts-production --remote --file=migrations/0002_consent_receipts.sql
wrangler d1 execute yshorts-production --remote --file=migrations/0003_public_routes.sql
```

As três migrations são aditivas e idempotentes. Confirmar tabelas, constraints e índices antes de atualizar o Worker. Não republicar funis nessa etapa.

Referência de `wrangler.toml` (substituir IDs e bucket por recursos reais; confirmar compatibilidade com a configuração atual):

```toml
name = "yshorts"
main = "worker.js"
compatibility_date = "2026-11-05"

[[d1_databases]]
binding = "DB"
database_name = "yshorts-production"
database_id = "04f23469-27f4-474e-a8d5-f7464fa67eb8"

[[r2_buckets]]
binding = "MEDIA"
bucket_name = "yshorts-media"

[[rules]]
type = "Text"
globs = ["**/*.txt", "**/*.html", "**/*.css", "**/*.svg", "**/funnel-schema.json"]
fallthrough = true

# Opcional, após revisar retenção:
# [triggers]
# crons = ["0 3 * * *"]
```

Secrets existentes, somente nomes: `AUTH_OTP_SECRET`, `RESEND_API_KEY`. Preservar valores no gerenciador de secrets, nunca no TOML, manifesto ou Git. Preservar também a configuração `RESEND_FROM` já usada pela instalação. Os imports de texto são por nome simples: o empacotamento deve preservar esses nomes, inclusive o JSON como texto (não como objeto JSON). Caso o pipeline existente envie módulos diretamente, preservar seus tipos e nomes; conferir o artefato antes do envio. Não substituir esse pipeline por um bundle sem validar a resolução dos imports.

Antes de enviar, executar `node scripts/sync-sources.mjs --check`, `node scripts/check.mjs` e `node --test`. Enviar o conjunto completo a seguir, incluindo dependências transitivas e fontes do navegador; não enviar apenas worker.js:

- `account-access-source.txt`
- `accounts.js`
- `app-source.txt`
- `auth-email.js`
- `checkout-source.txt`
- `checkout.js`
- `compliance-source.txt`
- `compliance.js`
- `consent-server.js`
- `consent-source.txt`
- `consent.js`
- `email-auth.js`
- `favicon.svg`
- `funnel-actions-source.txt`
- `funnel-import-source.txt`
- `funnel-import.js`
- `funnel-lifecycle.js`
- `funnel-results-source.txt`
- `funnel-schema.json`
- `import-ui-source.txt`
- `importer.js`
- `index.html`
- `legal-pages-source.txt`
- `legal-pages.js`
- `login-demo-photo.txt`
- `media-drafts-source.txt`
- `model-source.txt`
- `model.js`
- `preview-controls-source.txt`
- `product-actions-source.txt`
- `product-lifecycle.js`
- `public-pages.js`
- `quiz-playback-source.txt`
- `stage-video-source.txt`
- `storage.js`
- `style.css`
- `video-batch-source.txt`
- `video-covers-source.txt`
- `visual-editor-source.txt`
- `visual-engine.css`
- `visuals-source.txt`
- `visuals.js`
- `worker.js`

## Logos e aplicação nos rascunhos

Os caminhos `assets/brands/amor-gestacional.svg` e `assets/brands/manual-do-cachorro.svg` são referências locais, não URLs de mídia publicáveis. Preferir a biblioteca autenticada de `main`: se o upload não aceitar SVG, converter as logos para PNG/WebP por ferramenta local apropriada e cadastrar as imagens. Atualizar o config com `/media/<id real>` retornado pela biblioteca. Upload direto no R2 sozinho não cria registro na tabela `media`; é preciso cadastrar a mídia pelo fluxo suportado. Na republicação, o Worker libera a logo do workspace para acesso público.

Exemplos comentados para o operador, caso use o fluxo direto existente de R2, com bucket e chave reais:

```sh
# wrangler r2 object put <BUCKET>/<CHAVE_AMOR_GESTACIONAL> --file=assets/brands/amor-gestacional.svg --content-type=image/svg+xml
# wrangler r2 object put <BUCKET>/<CHAVE_MANUAL_DO_CACHORRO> --file=assets/brands/manual-do-cachorro.svg --content-type=image/svg+xml
```

1. Conferir IDs e slugs no backup. Não alterar nomes nem slugs.
2. Rodar localmente; o padrão é dry-run e nenhum acesso remoto é feito:

```sh
node scripts/migrate-compliance-funnels.mjs --workspace-json=backup-main.json
# Com o config inicial, o comando acima falha e lista pendências.
node scripts/migrate-compliance-funnels.mjs --workspace-json=backup-main.json --allow-pending --dry-run
node scripts/migrate-compliance-funnels.mjs --workspace-json=backup-main.json --allow-pending --emit-sql=compliance-main-review.sql
```

3. Manter razão social, CNPJ, endereço, e-mail e WhatsApp vazios até receber os dados reais conferidos com o checkout, conforme a decisão temporária abaixo. Cadastrar logos e conferir os cinco checkouts e as instruções de reembolso já configuradas. Não inventar dados. A ausência de identificação gera warnings; placeholders preenchidos continuam bloqueando. O script copia as políticas e aplica apenas rascunhos; não registra revisão documental. Por isso o checklist completo ainda exige revisão mesmo com dados preenchidos. `--allow-pending` permite gerar SQL de rascunho, nunca uma publicação.
4. Revisar o diff e o SQL integralmente, conferir revisão atual e preservar backup. O UPDATE exige `id='main' AND revision=<esperada>` e incrementa a revisão. Aplicar manualmente apenas o arquivo revisado:

```sh
wrangler d1 execute yshorts-production --remote --file=compliance-main-review.sql
```

Conferir `linhas_atualizadas=1`; se zero, não remover a condição: obter novo backup e regenerar o plano. Não reexecutar cegamente o SQL antigo. O script é idempotente sobre o estado já alterado, e o SQL antigo não corresponde à revisão nova.
5. No painel, abrir cada funil, conferir identidade, apresentação, políticas, mídias, ofertas, UTMs e Pixel. Revisar os documentos atuais e salvar o hash de revisão. Resolver todos os erros bloqueantes do checklist e revisar os warnings. Republicar **cada funil manualmente**. Conferir o novo documentSetId e versão. Publicações antigas permanecem como estavam até essa ação.

## Verificação pós-deploy

- HTML inicial sem JavaScript: título, descrição, marca/logo, aviso educativo, contatos e links legais presentes e escapados.
- `/f/<slug>` e domínios próprios na raiz/subcaminho: privacidade, termos e reembolso pertencem ao anunciante correto; host e caminhos inválidos retornam 404; GET e HEAD coerentes.
- Páginas legais exibem os documentos da publicação; dados empresariais coincidem com checkout; plataforma usa política própria.
- Banner no primeiro acesso, recusar/aceitar/personalizar equivalentes, opções desligadas; preferências reabrem; recusa, expiração e revogação bloqueiam opcionais.
- Na aba de rede, Pixel ausente antes de consentimento de marketing confirmado e após recusa. Revogar interrompe eventos; Google e Taboola continuam desativados. Testar falha da API e armazenamento bloqueado.
- Mobile real: vídeo 9:16, “Iniciar com som”, decisões, retorno, rodapé e banner sem cobrir controles. Testar checkout com repasse de UTMs e sessão; nenhum placeholder nas ofertas.
- Conferir isolamento entre workspaces, novas linhas de documentos/rotas/recibos e republicação sem colisões. Revisar retenção e cron antes de ativá-lo.

## Rollback

Suspender novas publicações e campanhas. Restaurar o conjunto anterior de módulos/configuração do Worker pelo pipeline existente. Não apagar tabelas aditivas ou recibos para reverter código. Se já houve republicação, o Worker anterior pode ter outro comportamento de rastreamento: validar consentimento antes de reabrir tráfego.

Se necessário reverter dados, comparar backup com o banco atual em manutenção; restaurar somente rascunhos, publicações e rotas afetados de forma consistente, com revisão condicionada e plano revisado. Não restaurar o banco integral por cima de novos recibos, contas ou sessões sem conciliação. Testar restauração integral em banco separado primeiro. Preservar documentos e recibos históricos. Conferir novamente as rotas e todos os itens pós-deploy antes de liberar tráfego.

## Marcas e domínios (decisão de 2026-11-11)

- Funil `primeiros-90-dias-quiz-helena` → marca **Amor Gestacional** (domínio próprio `amorgestacional.site`, já registrado; a marca d'água do vídeo é da própria marca). Logos: `assets/brands/amor-gestacional*.{svg,png}`.
- Funil `manual-cachorro-domestico-thor` → marca **Manual do Cachorro** (`manualdocachorro.site` ainda não registrado). Logos: `assets/brands/manual-do-cachorro*.{svg,png}`.
- Nomes e slugs dos funis não são alterados pelo script. Dados do vendedor permanecem vazios até confirmação.

## Decisão temporária sobre identificação do vendedor

Por decisão do dono, os funis podem ser publicados com dados do vendedor vazios, sem placeholders públicos. A ausência gera warnings; valores preenchidos inválidos ou placeholders continuam bloqueando. Preencher a identificação real antes de escalar anúncios (Decreto 7.962/2013). Marca, logo, apresentação, checkout, instruções de reembolso e revisão documental continuam obrigatórios. O template legal-3-2 altera o hash e exige nova revisão.

## Execução em produção (2026-11-11, ~16:45 BRT)

- Backup integral do D1: `/workspace/yshorts-backup/d1-full-export-2026-11-11T16-23.sql` (box do operador); estado pré-deploy: `live-pre-deploy-2026-11-11T16-40.json`.
- Migrations 0001–0003 aplicadas. Worker anterior: versão `aadb8960-410c-432b-b4bb-f30adc582622` (v33); novo: `9853c23c-4df6-4fae-a684-719477f7fea7` (v34).
- Logos cadastradas: Amor Gestacional `/media/c0a5df38-22d3-4e5a-b77f-134d2d298f87`, Manual do Cachorro `/media/92a6d01f-4c18-4421-a315-b4ac1a47b850`.
- Workspace main 235 → 238; Helena publicada v2 (documentSet `7be8e441-c884-4413-8698-ecd0bf3c8a7c`), Thor v3 (`1edcab01-547c-49ec-b07d-a24300c8dc89`).
- Dados do vendedor ainda vazios por decisão do dono (avisos SELLER_* no checklist).

## Ajuste de preços e rotas da Helena (2026-11-11, ~17:03 BRT)

Republicação apenas do funil `primeiros-90-dias-quiz-helena` (workspace main 243 → 244; publicação v3, documentSet `dd1e50f6-c186-484e-a4bf-c744a5eb4fe8`). Sem novo deploy do Worker. Textos e checkouts alinhados aos vídeos: guia R$ 37 (`/c/72hep1o`, com bump do Checklist do Puerpério R$ 27) e Programa Completo R$ 197 em checkout próprio (`/c/d3lghoj`) nas rotas em que a pessoa escolhe o programa. Dados do vendedor continuam vazios. Backups: `/workspace/yshorts-backup/helena-price-restore-2026-11-11T17-03-workspace-rev243.json` e `helena-price-restore-2026-11-11T17-00-publication-v2.json`. Não restaurar o workspace inteiro por cima se a revisão já tiver passado de 244 (há outro funil em edição).

## Layout público sutil (2026-11-11, ~18:15 BRT)

Aprovado pelo dono ("Pode publicar o layout novo"). Worker v35 `98bc4a65-fc36-4cd3-8ae1-f2736141ddea` (commit 2c08a1a, deployment `94af33d8-9899-4bae-bfa9-5087ffdb2918`) a 100%. Somente apresentação: vídeo central sem moldura, fundo com o vídeo desfocado, logo acima e links legais abaixo, banner de cookies compacto. Sem mudança de D1/funis/ofertas. Rollback: deployment a 100% da versão `9853c23c-4df6-4fae-a684-719477f7fea7` (v34).
