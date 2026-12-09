# Edge Function `admin-users`

Gestão de contas pelo servidor (tarefa 2.4). A chave de serviço só existe no ambiente da função e nunca chega ao browser.

## Ações

Pedido `POST` com JSON. Resposta `{ ok: true, ... }` ou `{ ok: false, erro }` (mensagens em português).

| `acao` | Campos | Quem | Efeito | Resposta |
|---|---|---|---|---|
| `criar` | `username`, `nome`, `papel` (`treinador`/`coordenador`), `password`? | coordenador: só `treinador`; super_admin: os dois | Conta no Auth (`<username>@lvc.local`, email confirmado) com `app_metadata: { role, nome }`. O Auth grava o `app_metadata` só depois do INSERT, por isso o trigger `handle_new_user` cria a linha de `public.users` como treinador inativo; a função define a seguir `role`, `nome` e `ativo = true`. Se a linha não ficar certa, a conta é apagada. | `201 { user_id, username, papel, password? }` |
| `repor_password` | `user_id`, `password`? | quem gere o papel da conta | `updateUserById` | `200 { user_id, password? }` |
| `desativar` | `user_id` | idem | 1. `users.ativo = false` (o RLS corta logo o acesso); 2. sai de `team_coaches` nas equipas não arquivadas (a equipa continua ativa e aparece em `teams_alertas`, A1); 3. ban no Auth (sem login nem renovação do token) | `200 { ativo: false, equipas_removidas }` |
| `reativar` | `user_id` | idem | Tira o ban e põe `ativo = true`. Não volta a pôr a conta nas equipas. | `200 { ativo: true }` |
| `alterar_papel` | `user_id`, `papel` (`treinador`/`coordenador`) | só super_admin | `users.role` e `app_metadata.role` | `200 { papel }` |

- **Password:** sem `password` no pedido, a função gera uma de 12 caracteres (sem 0/O/o, 1/l/I) e devolve-a **uma única vez**, na resposta. Com `password` (8 a 72 caracteres), usa essa e não a devolve. A password nunca é escrita nos logs: o log tem só `acao`, `chamador`, `alvo`, `username`, `papel`, `status`, `passo` e `erro`. No `criar`, também `perfil_trigger` (o que o trigger criou: `{ existe, role, ativo }`) e, se a conta for desfeita, `perfil_final` (o que a verificação encontrou), `erro_perfil` e `desfeita`.
- **Username:** 3 a 30 caracteres `[a-z0-9._-]`, convertido para minúsculas. Repetido: `409`.
- **Limites:** ninguém cria nem gere contas `super_admin`, e ninguém atua sobre a própria conta.
- **Códigos:** `400` pedido inválido, `401` sem sessão válida, `403` sem permissão ou origem recusada, `404` conta inexistente, `405` método, `409` username repetido, `500` erro interno.
- **Falha a meio:** se `desativar` ou `reativar` falharem a meio, a resposta é `500` com o passo que falhou. As ações são idempotentes: basta repetir.

## Segurança

- **Verify JWT** da plataforma ligado (por omissão). A função valida também o token no servidor de Auth (`auth.getUser(jwt)`) e lê o papel de `public.users`: tem de ser `coordenador` ou `super_admin`, e `ativo`. Os claims do token não contam para o papel.
- **Chave:** `SUPABASE_SECRET_KEYS.default` (chaves novas) ou `SUPABASE_SERVICE_ROLE_KEY` (legada). As duas existem automaticamente no ambiente da função; não há secrets a criar.
- **CORS:** só `https://lvc-cyan.vercel.app`, os previews do projeto (`https://lvc-…-morais6.vercel.app`) e `http://localhost`/`127.0.0.1` em qualquer porta. Um browser noutra origem recebe `403`. Pedidos sem `Origin` (curl) passam ao JWT. O CORS só limita que páginas podem chamar; a barreira é o JWT mais o papel.

## Testes (Deno, sem rede)

```bash
deno test --no-lock supabase/functions/admin-users/    # ou: npm run test:deno
```

O Auth e a BD são falsos (`index_test.ts`). Os testes cobrem CORS, autenticação, a matriz de permissões, as validações, o rollback do `criar`, a ordem dos passos de `desativar`/`reativar`, a falha a meio e a ausência da password nos logs. `_modo_teste.ts` é importado antes de `index.ts` para o `Deno.serve` não arrancar; não faz parte do deploy.

Deno na VM claude-dev: `~/.deno/bin/deno` (pôr `~/.deno/bin` no `PATH` para usar `deno` e `npm run test:deno`).

## Deploy no LVC-dev, pelo painel (sem CLI)

Pré-requisitos: as migrações até à `20261207100000_privilegios_service_role` aplicadas no LVC-dev (sem esta, a função falha com `permission denied` em `users`; ver o #21) e as contas do seed (`e2e_coordenador`, `e2e_admin`).

1. **Registo público desligado.** Authentication → Sign In / Providers → *Allow new users to sign up* desligado.
2. **Criar a função.** Edge Functions → *Deploy a new function* → *Via Editor*. Nome: `admin-users` (exatamente; é o nome no URL).
3. **Código.** Apagar o exemplo, colar o conteúdo de `supabase/functions/admin-users/index.ts` (só este ficheiro) e carregar em *Deploy function*.
4. **JWT.** Nos detalhes/definições da função, confirmar que *Enforce JWT verification* (Verify JWT) está **ligado**. Não há secrets a criar.
5. **Testar no preview do PR** (o preview tem de estar ligado ao LVC-dev). Abrir o URL do preview, entrar como `e2e_coordenador` e, na consola do browser (F12):

   ```js
   const f = (body) => supabaseClient.functions.invoke('admin-users', { body })
     .then(async ({ data, error }) => data ?? { status: error?.context?.status, ...(await error?.context?.json?.()) })

   const r = await f({ acao: 'criar', username: 'teste_2_4', nome: 'Teste 2.4', papel: 'treinador' }); r
   // { ok: true, user_id: '…', username: 'teste_2_4', papel: 'treinador', password: '…' }
   ```

   Depois:
   - **a)** Terminar a sessão e entrar como `teste_2_4` com a password devolvida (é o critério do PLAN.md). Voltar a entrar como `e2e_coordenador`.
   - **b)** `await f({ acao: 'repor_password', user_id: r.user_id })` → password nova; entrar com ela.
   - **c)** `await f({ acao: 'desativar', user_id: r.user_id })` → o login de `teste_2_4` falha.
   - **d)** `await f({ acao: 'reativar', user_id: r.user_id })` → o login volta a funcionar.
   - **e)** `await f({ acao: 'criar', username: 'teste_2_4c', nome: 'X', papel: 'coordenador' })` → `403`.
   - **f)** Como `e2e_admin`: `await f({ acao: 'alterar_papel', user_id: r.user_id, papel: 'coordenador' })` → `200`. Na tabela `users`, `role = 'coordenador'`.
6. **Logs.** Edge Functions → `admin-users` → *Logs*: uma linha JSON por pedido, sem passwords.
7. **Limpar.** Authentication → Users → apagar `teste_2_4`. A linha de `public.users` vai junto (FK em cascata).

**Atualizar a função:** abrir a função no painel → *Code* → colar a versão nova → *Deploy*.

**Produção:** os mesmos passos, no fim da Fase 2, depois de as migrações estarem aplicadas (D5 do PLAN.md).
