# setes-marketing — mapa do conhecimento

**Status**: vivo · **Origem**: conversa no claude.ai "projetoInstagram" (18/10 a 04/11/2026) · **Escopo**: misto

Tudo o que foi planejado e decidido para o Instagram da Setes, e onde cada parte está.

## 1. Onde está cada coisa

| O quê | Onde | Observação |
| --- | --- | --- |
| Pedido original (contexto, objetivos, produtos) | `projetoInstagram.txt` (anexo da conversa) | Copiar para `docs/` se quiser no repositório |
| **Plano de crescimento 12 meses** (estratégia) | claude.ai → https://claude.ai/code/artifact/3476ea70-f753-404f-b2a8-df42b1b145d1 | Exportar como Markdown para `docs/plano-crescimento-12-meses.md` |
| **Plano técnico dos MCPs** (arquitetura, Etapas 1–4) | claude.ai → https://claude.ai/artifact/T2dWpVz8tYazmYoM9Vd1dB | Exportar como Markdown para `docs/plano-tecnico-mcps.md` |
| Prompt de execução da Etapa 1 (F1–F6) + relatório da F1 | `docs/prompt_marketing_etapa1.md` | Seção 11 = RETOMAR POR AQUI |
| Código da F1 | este repositório | Build, lint e 55 testes verdes (MariaDB); falta validar no MySQL 8 |
| Skills da agência virtual | Conta Claude do Valdo: `setes-agencia-conteudo`, `setes-banner-instagram`, `setes-trafego-metricas` | Ainda citam "dois perfis" — corrigir para perfil único |

## 2. Decisões tomadas (não reabrir sem motivo)

**Estratégia**
- Um perfil só, o @setes, com o Valdo como rosto e voz ("Valdo, da Setes"). Collab só com parceiros: contadores, fornecedores de TEF, software houses. (18/10)
- Três públicos: lojista, software house, dev. Cinco pilares: IA 30%, fiscal 20%, produto 25%, bastidores 15%, projeto 10%.
- Semana encadeada: conhecimento → dor → produto → prova; rodízio A Fiscal · B Legado · C Segmento · D Dev. Âncora: 2026-W44 = A.
- Tráfego pago só depois do portão 2 (≥ 3% de envios+salvos e 15 conversas/mês).
- Gancho dos primeiros 90 dias: Simples Nacional destaca CBS/IBS na nota a partir de 01/01/2027.

**Automação** (23–24/10)
- Valdo entra só em dois pontos: mandar a ideia (áudio/texto) e aprovar. Nada é publicado sem aprovação — trava no código.
- Quatro MCPs (ideias, arte, mensageiro, instagram) + dois serviços (captura, orquestrador) sobre um core único.
- Canal: Telegram primeiro; WhatsApp depois como segundo adaptador.
- Hospedagem: instância na SaveInCloud. Redis/BullMQ próprio do marketing.
- Modelos: Claude Sonnet 5.5 (montar semana, revisar, relatório); Claude Haiku 5.5 (classificar ideia). Em variável de ambiente.
- Artes por template HTML → PNG (Playwright), não IA generativa. Publicação em JPEG (único formato aceito pela API).
- Base de demonstração para prints: GG Escapamentos, mascarada ou com autorização por escrito.
- Produto desde o início: multi-cliente, Setes = cliente 1; ativar cliente = configuração, não código. Etapa 4 = ativação como produto.

**Instagram / Meta**
- App próprio na Meta com Standard Access basta (só a conta da Setes): sem App Review nem verificação. Advanced Access só quando atender contas de clientes (Etapa 4).
- Limite de 100 posts por API a cada 24 h (carrossel = 1). Trial reels podem ser publicados pela API.

**Custo estimado de IA**: Etapa 1 < US$ 1/mês; sistema completo ~US$ 6–8/mês (≈ R$ 30–40). Limite de gasto sugerido no Console: US$ 20/mês.

## 3. Pendências

- [x] *Decidido em 2026-11-05 (P-1 → D-M20 a D-M23 no prompt da Etapa 1: nomes no padrão; id pelo sistema, com exceção para consumo e log; numeração própria do cliente, exceção registrada; purge = anonimizar). Falta aplicar (BASE.E2.P1.T2).* **F1 diverge do `Infra-IA/database/PADROES_BANCO.md`**: tabelas `mk_*` em português (padrão: `tb_` em inglês, singular); `tenant_id` (padrão: `tb_institution_id`, a institution do `setes_central`); `criado_em` (padrão: `created_at`); `tenant:purge` apaga fisicamente (padrão §3.1: só soft delete — registrar exceção LGPD ou anonimizar). Ajustar antes da F2, passando pelo `guardiao-conceitual` e pelo `revisar-ddl`.
- [x] *Decidido em 2026-11-05 (P-2 → D-M24): fica em `D:\Instagram\setes-marketing`.* Decidir onde o código mora: `D:\Instagram` (atual) ou `D:\Gestao2027\setes-marketing` (regra do ORGANIZACAO_PASTAS).
- [ ] ~~Registrar o projeto na governança~~ (feito em 2026-11-05, D-GP54) e criar o espelho `Infra-IA\setes-marketing`.
- [ ] Validar a F1 no MySQL 8 e dar o "ok" para a F2.
- [ ] Corrigir as três skills para perfil único.
- [ ] Antes da Etapa 3: criar o app na Meta e a pasta pública HTTPS das imagens na SaveInCloud.
