# Grupo Revest — Marketing, estoque e calendário

Controle do estado da plotagem (adesivação) dos veículos da frota. Cada veículo tem um histórico de **vistorias**. Cada vistoria registra o estado da plotagem (ótimo, bom, regular, danificado ou sem plotagem), a data, o responsável, observações e **várias fotos** (frente, laterais, traseira, teto, detalhes).

## Funcionalidades

- **Login**: todo o sistema (menos a página de retirada por QR Code) exige usuário e senha. O usuário padrão **admin** (senha **123456**) já vem cadastrado pela migração `20261204150000_seed_default_admin` (e, com o banco vazio, o sistema também o cria sozinho) — troque assim que entrar: em Usuários, crie o seu e remova o admin (ou defina `ADMIN_USER`/`ADMIN_PASSWORD` antes do primeiro acesso). Em **Usuários** (canto superior direito) é possível adicionar e remover quem tem acesso.
- **Abas** (ordem alfabética): Brindes, Comunicação visual, Consumíveis, Estruturas, Ferramentas, Materiais de MKT e Plotagens; e, separada, **Calendário**.
- **Plotagens**: painel da frota, vistorias com fotos e histórico por veículo.
- **Vistorias em Comunicação visual**: lonas e painéis rodoviários ficam expostos como a plotagem, então cada item tem histórico de vistorias (estado ótimo/bom/regular/danificado, data, responsável, observações e várias fotos). O estado atual do item é o da vistoria mais recente; a lista mostra o estado, há quanto tempo foi a última vistoria, alerta de atraso (+90 dias) e filtros por estado, "Sem vistoria" e "Vistoria +90 dias".
- **Inventário** (Brindes, Comunicação visual, Consumíveis, Estruturas, Ferramentas, Materiais de MKT): cadastro com fotos, local, quantidade e observações. Só *Materiais de MKT* e *Comunicação visual* (Lona / Painel rodoviário) têm tipos e opção de ordenar; as demais abas ordenam por nome (A–Z). Estado de conservação só existe onde faz sentido (não em Brindes e Consumíveis).
- **Entrada/saída de estoque** (Brindes, Consumíveis e Materiais de MKT): saldo atual, registro de entradas e saídas com responsável e observação, e histórico completo na página do item.
- **QR Code de retirada**: fica sempre no topo da interface. Clique para ampliar, copiar o link ou **imprimir** (folha pronta para colar na parede). Ele abre `/retirada`, página pública (sem login) em que a pessoa informa nome, item, quantidade e entrada/saída.
- **Calendário**: visão em grade ou lista, tipos de atividade com cor (criar, editar, ocultar/mostrar na lateral), filtros por loja e responsável, busca, atividades concluídas riscadas, atividades de vários dias, repetição anual (aniversários de cidades) e impressão.
- **Histórico** (topo): quem criou, editou ou excluiu cada atividade/tipo do calendário, mais recentes primeiro, com filtro por usuário.
- **Aniversários de cidades**: botão no calendário. *Carregar aniversários* cadastra as cidades já incluídas (`netlify/server/birthdays.ts`); *Importar lista* aceita linhas `Cidade;UF;DD/MM` para completar os municípios do PR e SP.

## Tecnologias

- **Frontend:** React 19 + Vite + TypeScript, CSS próprio, ícones `lucide-react`
- **API:** Hono rodando em um Netlify Server (`netlify/server/index.ts`, rotas `/api/*`)
- **Dados:** Netlify Database (Postgres) com Drizzle ORM (`db/schema.ts`)
- **Fotos:** Netlify Blobs (store `wrap-photos`; chaves `inspections/…` e `materials/…`) + Netlify Image CDN

## Rodando localmente

Requer Node.js 24+ e Netlify CLI.

```bash
npm install
netlify dev --port 8889
```

Abra http://localhost:8889. O `netlify dev` emula o servidor, o banco, o Blobs e o Image CDN.

## Banco de dados

Tabelas: `vehicles`, `inspections`, `photos` (plotagens); `material_inspections`, `material_inspection_photos` (vistorias de Comunicação visual); `materials` (todas as abas de inventário, coluna `section`), `material_photos`, `stock_movements`; `users`, `app_settings` (login); `activity_types`, `activities`, `audit_log` (calendário).

Após mudar `db/schema.ts`, gere uma migração:

```bash
npx drizzle-kit generate --name <descricao_da_mudanca>
```

As migrações ficam em `netlify/database/migrations/` e são aplicadas automaticamente pela Netlify no deploy.

## Próximos passos sugerido s

- Comparação lado a lado de fotos entre vistorias
- Exportação de relatório (PDF/CSV) da frota

## Segurança

- Senhas são guardadas com hash `scrypt`; a sessão é um cookie assinado (HttpOnly) válido por 30 dias. O segredo de assinatura é gerado automaticamente e guardado no banco; se preferir, defina a variável de ambiente `SESSION_SECRET`.
- As **fotos** continuam com URL direta (`/api/photos/:id`) porque o Netlify Image CDN as busca sem cookie. Os dados em si (cadastros, calendário, histórico) exigem login.
