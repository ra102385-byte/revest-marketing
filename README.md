# Controle de Frota dentro do plotagem-frota-final (página `/frota`)

Este pacote traz **apenas os arquivos novos e alterados**. Extraia por cima da raiz do projeto
(faça um commit antes, para revisar o `git diff`). O `README.md` do projeto, se existir, será substituído por este.

- Alterados: `db/schema.ts`, `netlify/server/index.ts`, `netlify/server/auth.ts`, `netlify.toml`
- Novos: `netlify/server/fleet.ts`, `frota.html`, `vite.frota.config.ts`, `src/frota/*`, a migration

Não há dependências novas, variáveis novas nem Supabase. O CSS já vem compilado (`src/frota/frota.css`).

## 1. Migration
`netlify/database/migrations/20261224000000_fleet/migration.sql` cria `fleet_vehicle_state`, `fleet_drivers`,
`fleet_trips` e o índice único parcial. Ela não altera tabelas existentes.

**Recomendado:** o SQL foi gerado sem o histórico de snapshots do seu projeto. Para o `drizzle-kit` não
tentar criar as tabelas de novo no futuro, apague essa pasta e gere a migration no seu repositório:

    rm -r netlify/database/migrations/20261224000000_fleet
    npx drizzle-kit generate --name fleet

Confira que o SQL gerado só mexe em tabelas `fleet_`. Se aparecer outra coisa, há diferença anterior
entre o schema e as migrations: não publique sem revisar.

## 2. Teste local
    npm install
    npm run dev                          # porta 5173
    netlify database migrations apply    # em outro terminal, com o banco local ligado

Abra <http://localhost:5173/frota.html>. Se `/api` não responder na 5173 (projeto sem `@netlify/vite-plugin`),
use `npx netlify dev` e abra a porta 8889. Os comandos `netlify database` exigem Netlify CLI 26 ou mais novo.

## 3. Deploy
Faça o push. O build agora roda também `vite build --config vite.frota.config.ts`, e o Netlify aplica a
migration no deploy. A página fica em `/frota`. Teste antes em um Deploy Preview.

## 4. Primeiro uso
1. Na aba Admin, entre com o mesmo usuário admin do app de plotagens (se ainda for `admin` / `123456`, troque).
2. Ajuste o **KM atual** de cada veículo e cadastre os motoristas.
3. Unidades vêm de `vehicles.unit`: nomes escritos de formas diferentes viram unidades diferentes.

## Como funciona
- **Atualização:** consulta a cada 8 s com a aba visível. O Netlify DB é Postgres próprio (não Supabase),
  então polling é o caminho mais simples. Uma tela deixada aberta mantém o banco ligado, o que pode pesar no custo.
- **Acesso:** quem tiver o link vê, retira, devolve e edita, sem login. Excluir, exportar e motoristas exigem Admin no servidor.
- **Histórico:** edições, exclusões e ajustes de KM vão para o `audit_log` do veículo.
- **Veículos:** o cadastro usa as rotas que já existiam (`/api/vehicles`), que continuam aceitando editores no app de plotagens.
- **Exclusões:** veículo com viagens não pode ser excluído. Excluir uma viagem não volta o KM atual.
