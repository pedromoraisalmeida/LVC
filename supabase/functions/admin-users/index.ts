// =============================================================================
// Edge Function admin-users (tarefa 2.4)
//
// Gestão de contas pelo servidor, com a chave de serviço, que nunca sai daqui:
//   criar | repor_password | desativar | reativar | alterar_papel
//
// Quem pode gerir quem:
//   * coordenador: só contas de treinador;
//   * super_admin: treinadores e coordenadores; só ele usa alterar_papel;
//   * ninguém cria nem gere contas super_admin, nem atua sobre a própria conta.
// O papel de quem chama vem sempre de public.users (ativo), nunca do token.
//
// Ficheiro único de propósito: deploy por colagem no editor do painel.
// Deploy e testes: ver README.md nesta pasta.
//
// Regra: a password nunca vai para os logs; só aparece na resposta.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2.112.3";

// -----------------------------------------------------------------------------
// Tipos e dependências (injetadas, para os testes correrem sem rede)
// -----------------------------------------------------------------------------

export type Papel = "super_admin" | "coordenador" | "treinador";

export interface Perfil {
  id: string;
  role: string;
  ativo: boolean;
  nome?: string;
}

export type ResultadoCriarConta =
  | { id: string }
  | { erro: "username_repetido" | "password_fraca" | "outro"; mensagem: string };

export interface Deps {
  /** Valida o JWT no servidor de Auth; devolve o id do utilizador ou null. */
  validarToken(jwt: string): Promise<string | null>;
  lerPerfil(id: string): Promise<Perfil | null>;
  existeUsername(username: string): Promise<boolean>;
  criarConta(dados: { username: string; nome: string; papel: Papel; password: string }): Promise<ResultadoCriarConta>;
  apagarConta(id: string): Promise<void>;
  /** Devolve uma mensagem de erro se o Auth recusar a password. */
  mudarPassword(id: string, password: string): Promise<string | null>;
  banir(id: string, banido: boolean): Promise<void>;
  definirAtivo(id: string, ativo: boolean): Promise<void>;
  /** Tira a conta de team_coaches nas equipas não arquivadas; devolve quantas. */
  tirarDasEquipas(id: string): Promise<number>;
  /** Muda users.role e app_metadata.role. */
  definirPapel(id: string, papel: Papel): Promise<void>;
  /** Define papel, nome e ativo da linha de users de uma conta acabada de criar. */
  definirPerfil(id: string, perfil: { role: Papel; nome: string; ativo: boolean }): Promise<void>;
  gerarPassword(): string;
  log(evento: Record<string, unknown>): void;
}

// -----------------------------------------------------------------------------
// Regras
// -----------------------------------------------------------------------------

export const PAPEIS_GERIVEIS: Papel[] = ["treinador", "coordenador"];
export const USERNAME_RE = /^[a-z0-9._-]{3,30}$/;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // limite do bcrypt usado pelo Auth
export const NOME_MAX = 100;
export const DOMINIO_EMAIL = "lvc.local";

/** Pode `chamador` gerir uma conta com o papel `alvo`? */
export function podeGerir(chamador: string, alvo: string): boolean {
  if (chamador === "super_admin") return alvo === "treinador" || alvo === "coordenador";
  if (chamador === "coordenador") return alvo === "treinador";
  return false;
}

// Origens do browser aceites (CORS). Não é a barreira de segurança, que é o JWT
// validado mais o papel em public.users: só limita que páginas podem chamar.
const ORIGENS_EXATAS = new Set(["https://lvc-cyan.vercel.app"]);
const ORIGENS_RE = [
  /^https:\/\/lvc-[a-z0-9-]+-morais6\.vercel\.app$/, // previews do projeto
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/,
];

export function origemPermitida(origem: string): boolean {
  return ORIGENS_EXATAS.has(origem) || ORIGENS_RE.some((re) => re.test(origem));
}

// Sem caracteres que se confundem ao ditar ou ler (0/O/o, 1/l/I).
const ALFABETO = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function gerarPasswordAleatoria(tamanho = 12): string {
  const limite = 256 - (256 % ALFABETO.length); // sem enviesamento
  let out = "";
  while (out.length < tamanho) {
    const bytes = crypto.getRandomValues(new Uint8Array(tamanho * 2));
    for (const b of bytes) {
      if (b < limite && out.length < tamanho) out += ALFABETO[b % ALFABETO.length];
    }
  }
  return out;
}

// -----------------------------------------------------------------------------
// Handler
// -----------------------------------------------------------------------------

class ErroPedido extends Error {
  constructor(public status: number, mensagem: string) {
    super(mensagem);
  }
}

function texto(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function validarPassword(v: unknown): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") throw new ErroPedido(400, "Password inválida.");
  if (v.length < PASSWORD_MIN) {
    throw new ErroPedido(400, `A password tem de ter pelo menos ${PASSWORD_MIN} caracteres.`);
  }
  if (v.length > PASSWORD_MAX) throw new ErroPedido(400, `A password tem no máximo ${PASSWORD_MAX} caracteres.`);
  return v;
}

export function criarHandler(deps: Deps): (req: Request) => Promise<Response> {
  return async (req: Request): Promise<Response> => {
    const origem = req.headers.get("origin");
    const cors: Record<string, string> = { "Vary": "Origin" };
    if (origem && origemPermitida(origem)) {
      cors["Access-Control-Allow-Origin"] = origem;
      cors["Access-Control-Allow-Methods"] = "POST, OPTIONS";
      cors["Access-Control-Allow-Headers"] = "authorization, x-client-info, apikey, content-type";
      cors["Access-Control-Max-Age"] = "600";
    }
    const responder = (status: number, corpo: Record<string, unknown>) =>
      new Response(JSON.stringify(corpo), {
        status,
        headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });

    // Pedidos de browsers de outras origens: recusados. Sem Origin (curl,
    // servidor) não há CORS a aplicar; o JWT continua obrigatório.
    if (origem && !origemPermitida(origem)) {
      return responder(403, { ok: false, erro: "Origem não autorizada." });
    }
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return responder(405, { ok: false, erro: "Método não suportado." });

    // Só campos sem dados sensíveis entram no log (nunca o corpo nem a password).
    const registo: Record<string, unknown> = {};
    try {
      const auth = req.headers.get("authorization") ?? "";
      const m = auth.match(/^Bearer\s+(\S+)$/i);
      if (!m) throw new ErroPedido(401, "Sessão em falta.");
      const chamadorId = await deps.validarToken(m[1]);
      if (!chamadorId) throw new ErroPedido(401, "Sessão inválida ou expirada.");
      registo.chamador = chamadorId;

      const chamador = await deps.lerPerfil(chamadorId);
      if (!chamador || !chamador.ativo || !(chamador.role === "coordenador" || chamador.role === "super_admin")) {
        throw new ErroPedido(403, "Sem permissão para gerir utilizadores.");
      }

      let corpo: Record<string, unknown>;
      try {
        const json = await req.json();
        if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error();
        corpo = json as Record<string, unknown>;
      } catch {
        throw new ErroPedido(400, "Pedido inválido (JSON).");
      }
      const acao = texto(corpo.acao);
      registo.acao = acao;

      let resultado: { status: number; corpo: Record<string, unknown> };
      switch (acao) {
        case "criar":
          resultado = await criar(deps, chamador, corpo, registo);
          break;
        case "repor_password":
        case "desativar":
        case "reativar":
        case "alterar_papel":
          resultado = await sobreConta(deps, chamador, acao, corpo, registo);
          break;
        default:
          throw new ErroPedido(400, "Ação desconhecida.");
      }
      deps.log({ ...registo, status: resultado.status });
      return responder(resultado.status, resultado.corpo);
    } catch (e) {
      if (e instanceof ErroPedido) {
        deps.log({ ...registo, status: e.status, erro: e.message });
        return responder(e.status, { ok: false, erro: e.message });
      }
      deps.log({ ...registo, status: 500, erro: e instanceof Error ? e.message : String(e) });
      const detalhe = registo.passo ? ` (falhou em: ${registo.passo}; repetir a ação)` : "";
      return responder(500, { ok: false, erro: `Erro interno${detalhe}.` });
    }
  };
}

async function criar(
  deps: Deps,
  chamador: Perfil,
  corpo: Record<string, unknown>,
  registo: Record<string, unknown>,
) {
  const username = texto(corpo.username)?.trim().toLowerCase() ?? "";
  const nome = texto(corpo.nome)?.trim() ?? "";
  const papel = texto(corpo.papel) ?? "";
  registo.username = username;
  registo.papel = papel;

  if (!USERNAME_RE.test(username)) {
    throw new ErroPedido(400, "Username inválido: 3 a 30 caracteres, só letras minúsculas, números, ponto, hífen e _.");
  }
  if (!nome || nome.length > NOME_MAX) throw new ErroPedido(400, `Nome obrigatório (máximo ${NOME_MAX} caracteres).`);
  if (!PAPEIS_GERIVEIS.includes(papel as Papel)) throw new ErroPedido(400, "Papel inválido.");
  if (!podeGerir(chamador.role, papel)) throw new ErroPedido(403, "Sem permissão para criar contas com esse papel.");

  const dada = validarPassword(corpo.password);
  const password = dada ?? deps.gerarPassword();

  if (await deps.existeUsername(username)) throw new ErroPedido(409, "Esse username já existe.");

  registo.passo = "criar_conta";
  const r = await deps.criarConta({ username, nome, papel: papel as Papel, password });
  if ("erro" in r) {
    if (r.erro === "username_repetido") throw new ErroPedido(409, "Esse username já existe.");
    if (r.erro === "password_fraca") throw new ErroPedido(400, `Password recusada pelo Auth: ${r.mensagem}`);
    throw new Error(r.mensagem);
  }
  registo.alvo = r.id;

  // O Auth insere a conta em auth.users SEM o app_metadata do pedido e só o
  // grava num UPDATE a seguir, na mesma transação (adminUserCreate). O trigger
  // handle_new_user corre no INSERT e cria a linha como treinador inativo, com
  // nome = username. Por isso a função define o perfil explicitamente. Se algo
  // falhar, desfaz-se a conta no Auth.
  const resumo = (p: Perfil | null) => (p ? { existe: true, role: p.role, ativo: p.ativo } : { existe: false });
  registo.passo = "ler_perfil_trigger";
  try {
    registo.perfil_trigger = resumo(await deps.lerPerfil(r.id));
  } catch (_) {
    registo.perfil_trigger = { erro: "leitura falhou" };
  }

  let perfil: Perfil | null = null;
  try {
    registo.passo = "definir_perfil";
    await deps.definirPerfil(r.id, { role: papel as Papel, nome, ativo: true });
    registo.passo = "confirmar_perfil";
    perfil = await deps.lerPerfil(r.id);
  } catch (e) {
    registo.erro_perfil = e instanceof Error ? e.message : String(e);
  }
  if (!perfil || perfil.role !== papel || !perfil.ativo || perfil.nome !== nome) {
    registo.perfil_final = resumo(perfil);
    registo.passo = "desfazer_conta";
    await deps.apagarConta(r.id);
    registo.desfeita = true;
    delete registo.passo;
    throw new Error("Perfil em users em falta ou errado depois de criar a conta; conta apagada.");
  }
  delete registo.passo;

  const resposta: Record<string, unknown> = { ok: true, user_id: r.id, username, papel };
  if (!dada) resposta.password = password;
  return { status: 201, corpo: resposta };
}

async function sobreConta(
  deps: Deps,
  chamador: Perfil,
  acao: "repor_password" | "desativar" | "reativar" | "alterar_papel",
  corpo: Record<string, unknown>,
  registo: Record<string, unknown>,
) {
  const alvoId = texto(corpo.user_id) ?? "";
  if (!UUID_RE.test(alvoId)) throw new ErroPedido(400, "user_id inválido.");
  registo.alvo = alvoId;
  if (alvoId === chamador.id) throw new ErroPedido(403, "Não pode fazer isto à própria conta.");

  // Validar o pedido antes de ler o alvo.
  let novoPapel: Papel | undefined;
  let dada: string | undefined;
  if (acao === "alterar_papel") {
    if (chamador.role !== "super_admin") throw new ErroPedido(403, "Só o super_admin altera papéis.");
    const p = texto(corpo.papel) ?? "";
    if (!PAPEIS_GERIVEIS.includes(p as Papel)) throw new ErroPedido(400, "Papel inválido.");
    novoPapel = p as Papel;
    registo.papel = novoPapel;
  }
  if (acao === "repor_password") dada = validarPassword(corpo.password);

  const alvo = await deps.lerPerfil(alvoId);
  if (!alvo) throw new ErroPedido(404, "Conta não encontrada.");
  if (!podeGerir(chamador.role, alvo.role)) throw new ErroPedido(403, "Sem permissão para gerir esta conta.");

  switch (acao) {
    case "repor_password": {
      const password = dada ?? deps.gerarPassword();
      registo.passo = "mudar_password";
      const recusa = await deps.mudarPassword(alvoId, password);
      if (recusa) throw new ErroPedido(400, `Password recusada pelo Auth: ${recusa}`);
      delete registo.passo;
      const resposta: Record<string, unknown> = { ok: true, user_id: alvoId };
      if (!dada) resposta.password = password;
      return { status: 200, corpo: resposta };
    }
    case "desativar": {
      // 1.º o RLS (efeito imediato), depois as equipas (aviso em teams_alertas)
      // e por fim o login. Cada passo é idempotente: repetir resolve falhas.
      registo.passo = "definir_ativo";
      await deps.definirAtivo(alvoId, false);
      registo.passo = "tirar_das_equipas";
      const equipas = await deps.tirarDasEquipas(alvoId);
      registo.equipas_removidas = equipas;
      registo.passo = "banir";
      await deps.banir(alvoId, true);
      delete registo.passo;
      return { status: 200, corpo: { ok: true, user_id: alvoId, ativo: false, equipas_removidas: equipas } };
    }
    case "reativar": {
      registo.passo = "desbanir";
      await deps.banir(alvoId, false);
      registo.passo = "definir_ativo";
      await deps.definirAtivo(alvoId, true);
      delete registo.passo;
      return { status: 200, corpo: { ok: true, user_id: alvoId, ativo: true } };
    }
    case "alterar_papel": {
      registo.passo = "definir_papel";
      await deps.definirPapel(alvoId, novoPapel!);
      delete registo.passo;
      return { status: 200, corpo: { ok: true, user_id: alvoId, papel: novoPapel } };
    }
  }
}

// -----------------------------------------------------------------------------
// Dependências reais (supabase-js com a chave de serviço)
// -----------------------------------------------------------------------------

function chaveDeServico(): string {
  const novas = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (novas) {
    try {
      const k = JSON.parse(novas)?.default;
      if (typeof k === "string" && k) return k;
    } catch (_) { /* cai na legada */ }
  }
  const legada = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!legada) throw new Error("Chave de serviço em falta no ambiente da função.");
  return legada;
}

export function depsReais(): Deps {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL em falta no ambiente da função.");
  const admin = createClient(url, chaveDeServico(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return {
    async validarToken(jwt) {
      const { data, error } = await admin.auth.getUser(jwt);
      // Auth em baixo ou inalcançável: erro interno (500), não sessão inválida.
      const status = (error as { status?: number } | null)?.status;
      if (error && (!status || status >= 500)) throw new Error(`getUser: ${error.message}`);
      if (error || !data?.user) return null;
      return data.user.id;
    },
    async lerPerfil(id) {
      const { data, error } = await admin.from("users").select("id, role, ativo, nome").eq("id", id).maybeSingle();
      if (error) throw new Error(`users: ${error.message}`);
      return data as Perfil | null;
    },
    async existeUsername(username) {
      const { count, error } = await admin.from("users").select("id", { count: "exact", head: true })
        .eq("username", username);
      if (error) throw new Error(`users: ${error.message}`);
      return (count ?? 0) > 0;
    },
    async criarConta({ username, nome, papel, password }) {
      const { data, error } = await admin.auth.admin.createUser({
        email: `${username}@${DOMINIO_EMAIL}`,
        password,
        email_confirm: true,
        app_metadata: { role: papel, nome },
      });
      if (error || !data?.user) {
        const code = (error as { code?: string } | null)?.code;
        const mensagem = error?.message ?? "createUser sem utilizador";
        if (code === "email_exists" || code === "user_already_exists") return { erro: "username_repetido", mensagem };
        if (code === "weak_password") return { erro: "password_fraca", mensagem };
        return { erro: "outro", mensagem };
      }
      return { id: data.user.id };
    },
    async apagarConta(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) throw new Error(`deleteUser: ${error.message}`);
    },
    async mudarPassword(id, password) {
      const { error } = await admin.auth.admin.updateUserById(id, { password });
      if (!error) return null;
      if ((error as { code?: string }).code === "weak_password") return error.message;
      throw new Error(`updateUserById: ${error.message}`);
    },
    async banir(id, banido) {
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: banido ? "876000h" : "none" });
      if (error) throw new Error(`ban: ${error.message}`);
    },
    async definirAtivo(id, ativo) {
      const { error } = await admin.from("users").update({ ativo }).eq("id", id);
      if (error) throw new Error(`users.ativo: ${error.message}`);
    },
    async tirarDasEquipas(id) {
      const { data, error } = await admin.from("team_coaches")
        .select("team_id, teams!inner(estado)")
        .eq("user_id", id)
        .neq("teams.estado", "arquivada");
      if (error) throw new Error(`team_coaches: ${error.message}`);
      const ids = (data ?? []).map((l: { team_id: string }) => l.team_id);
      if (ids.length === 0) return 0;
      const { error: e2 } = await admin.from("team_coaches").delete().eq("user_id", id).in("team_id", ids);
      if (e2) throw new Error(`team_coaches: ${e2.message}`);
      return ids.length;
    },
    async definirPapel(id, papel) {
      const { error } = await admin.from("users").update({ role: papel }).eq("id", id);
      if (error) throw new Error(`users.role: ${error.message}`);
      const { data, error: e1 } = await admin.auth.admin.getUserById(id);
      if (e1 || !data?.user) throw new Error(`getUserById: ${e1?.message ?? "sem utilizador"}`);
      const { error: e2 } = await admin.auth.admin.updateUserById(id, {
        app_metadata: { ...(data.user.app_metadata ?? {}), role: papel },
      });
      if (e2) throw new Error(`app_metadata: ${e2.message}`);
    },
    async definirPerfil(id, { role, nome, ativo }) {
      const { error } = await admin.from("users").update({ role, nome, ativo }).eq("id", id);
      if (error) throw new Error(`users (perfil): ${error.message}`);
    },
    gerarPassword: () => gerarPasswordAleatoria(),
    log(evento) {
      console.log(JSON.stringify({ funcao: "admin-users", ...evento }));
    },
  };
}

// -----------------------------------------------------------------------------
// Arranque. Os testes importam este ficheiro depois de ./_modo_teste.ts, que
// marca o modo de teste para o servidor não arrancar.
// -----------------------------------------------------------------------------

if (!(globalThis as { __LVC_MODO_TESTE__?: boolean }).__LVC_MODO_TESTE__) {
  Deno.serve(criarHandler(depsReais()));
}
