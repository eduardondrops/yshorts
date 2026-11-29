# yshorts

**Plataforma SaaS para criar funis interativos com vídeo curto.** O visitante assiste a um vídeo, escolhe uma resposta e o funil segue o caminho dessa escolha até a oferta certa. Tudo roda na edge, no Cloudflare Workers.

> Projeto autoral de [Eduardo Nunes](https://www.linkedin.com/in/eduardo-nunes-ambern/) (AMBERN). Em produção em [yshorts.site](https://yshorts.site).

## O que ele faz

- **Editor visual de funis:** etapas de vídeo, perguntas de quiz com ramificação, capas, rascunhos de mídia, prévia e ações em lote de vídeos.
- **Importação de funis:** prévia e validação contra um JSON Schema (`funnel-schema.json`) antes de importar.
- **Publicação com validação:** antes de qualquer escrita, o grafo do funil é validado (checkout ausente ou ambíguo, rotas, pendências de compliance). Se houver erro, a API responde 422 com as pendências estruturadas, e o painel destaca a etapa e o campo.
- **Páginas públicas por domínio e rota:** o funil publicado é servido com sessão de visitante, eventos de navegação e métricas por etapa.
- **Compliance e LGPD:** páginas legais geradas por funil, banner de cookies configurável e recibos de consentimento guardados no servidor.
- **Contas e acesso:** cadastro com senha (PBKDF2) e login com código de verificação por e-mail (OTP com HMAC via Web Crypto, envio com Resend) e workspaces isolados.
- **Ciclo de vida:** lixeira e restauração de funis e produtos, além de métricas de uso de armazenamento.

## Engenharia

- **Serverless na edge:** um único Worker (`worker.js`) serve a API, o painel e as páginas públicas.
- **Dados:** Cloudflare D1 (SQLite) para workspaces, funis, sessões e consentimentos, com migrations versionadas em `migrations/`. Mídia fica no Cloudflare R2.
- **Sem framework e sem dependências de runtime:** JavaScript ESM puro. O mesmo módulo de validação roda no navegador e no Worker.
- **Fonte única:** `scripts/sync-sources.mjs` gera os módulos de texto embarcados no Worker a partir dos `.js`, e `npm run check` acusa qualquer divergência.
- **Testes:** 101 testes com o test runner nativo do Node, cobrindo checkout, compliance, consentimento, páginas públicas e manifesto.

## Stack

JavaScript (ESM) · Cloudflare Workers · D1 (SQLite) · R2 · Web Crypto · Resend · Node test runner

## Rodar os testes

```bash
npm test          # testes
npm run check     # testes + verificação de sincronia das fontes
npm run sync-sources   # depois de editar um módulo .js que tenha par -source.txt
```

Bindings do Worker: `DB` (D1), `MEDIA` (R2), `AUTH_OTP_SECRET` e `RESEND_API_KEY` (secrets) e `RESEND_FROM`. Os segredos nunca vão para o repositório.

## Documentação

- [Implementação do compliance](docs/IMPLEMENTACAO-COMPLIANCE.md)
- [Roteiro de deploy do compliance](docs/DEPLOY-COMPLIANCE.md)
- [Proposta de compliance para anúncios](docs/proposta-compliance-anuncios.md)
