// Testes da Edge Function admin-users, sem rede: o Auth e a BD são falsos.
//   deno test supabase/functions/admin-users/
import "./_modo_teste.ts";
import { assert, assertEquals, assertFalse, assertMatch } from "jsr:@std/assert@1.0.19";
import {
  criarHandler,
  type Deps,
  gerarPasswordAleatoria,
  origemPermitida,
  type Papel,
  type Perfil,
  podeGerir,
} from "./index.ts";

// -----------------------------------------------------------------------------
// Mundo falso
// -----------------------------------------------------------------------------

const ID = {
  admin: "00000000-0000-4000-8000-000000000001",
  coord: "00000000-0000-4000-8000-000000000002",
  coord2: "00000000-0000-4000-8000-000000000003",
  trein: "00000000-0000-4000-8000-000000000004",
  inativo: "00000000-0000-4000-8000-000000000005",
  admin2: "00000000-0000-4000-8000-000000000006",
  novo: "00000000-0000-4000-8000-0000000000aa",
  inexistente: "00000000-0000-4000-8000-0000000000ff",
};

const TOKENS: Record<string, string> = {
  "tok-admin": ID.admin,
  "tok-coord": ID.coord,
  "tok-trein": ID.trein,
  "tok-inativo": ID.inativo,
};

const PASSWORD_GERADA = "GeradaXyz2345";

interface Conta extends Perfil {
  username: string;
  banido: boolean;
  password: string;
  appRole: string;
  equipas: number;
}

class Mundo implements Deps {
  contas = new Map<string, Conta>();
  logs: Record<string, unknown>[] = [];
  chamadas: string[] = [];
  /** Simula o trigger handle_new_user: false = a linha de users não aparece. */
  triggerCriaPerfil = true;
  /** true = o update do perfil não tem efeito (a verificação tem de o apanhar). */
  perfilIgnorado = false;
  authRecusaPassword = false;
  falharEm = new Set<string>();

  constructor() {
    const c = (id: string, username: string, role: string, ativo = true, equipas = 0) =>
      this.contas.set(id, { id, username, role, ativo, banido: !ativo, password: "x", appRole: role, equipas });
    c(ID.admin, "admin", "super_admin");
    c(ID.admin2, "admin2", "super_admin");
    c(ID.coord, "coord", "coordenador");
    c(ID.coord2, "coord2", "coordenador", true, 1);
    c(ID.trein, "trein", "treinador", true, 2);
    c(ID.inativo, "inativo", "coordenador", false);
    for (const conta of this.contas.values()) conta.nome = conta.username;
  }

  private passo(nome: string) {
    this.chamadas.push(nome);
    if (this.falharEm.has(nome)) throw new Error(`falha simulada em ${nome}`);
  }

  validarToken(jwt: string) {
    return Promise.resolve(TOKENS[jwt] ?? null);
  }
  lerPerfil(id: string) {
    const c = this.contas.get(id);
    return Promise.resolve(c ? { id: c.id, role: c.role, ativo: c.ativo, nome: c.nome } : null);
  }
  existeUsername(username: string) {
    return Promise.resolve([...this.contas.values()].some((c) => c.username === username));
  }
  criarConta(d: { username: string; nome: string; papel: Papel; password: string }) {
    this.passo("criarConta");
    if (this.authRecusaPassword) return Promise.resolve({ erro: "password_fraca" as const, mensagem: "fraca" });
    const id = ID.novo;
    // Como o Auth real (adminUserCreate): o INSERT em auth.users vai sem o
    // app_metadata do pedido, por isso o trigger cria a linha como treinador
    // inativo com nome = username; o app_metadata é gravado depois.
    const conta: Conta = {
      id,
      username: d.username,
      nome: d.username,
      role: "treinador",
      ativo: false,
      banido: false,
      password: d.password,
      appRole: d.papel,
      equipas: 0,
    };
    if (this.triggerCriaPerfil) this.contas.set(id, conta);
    else this.semPerfil.set(id, conta);
    return Promise.resolve({ id });
  }
  semPerfil = new Map<string, Conta>();
  definirPerfil(id: string, p: { role: Papel; nome: string; ativo: boolean }) {
    this.passo("definirPerfil");
    const c = this.contas.get(id);
    if (c && !this.perfilIgnorado) Object.assign(c, p); // sem linha: update de 0 linhas, sem erro
    return Promise.resolve();
  }
  apagarConta(id: string) {
    this.passo("apagarConta");
    this.contas.delete(id);
    this.semPerfil.delete(id);
    return Promise.resolve();
  }
  mudarPassword(id: string, password: string) {
    this.passo("mudarPassword");
    if (this.authRecusaPassword) return Promise.resolve("fraca");
    this.contas.get(id)!.password = password;
    return Promise.resolve(null);
  }
  banir(id: string, banido: boolean) {
    this.passo(banido ? "banir" : "desbanir");
    this.contas.get(id)!.banido = banido;
    return Promise.resolve();
  }
  definirAtivo(id: string, ativo: boolean) {
    this.passo("definirAtivo");
    this.contas.get(id)!.ativo = ativo;
    return Promise.resolve();
  }
  tirarDasEquipas(id: string) {
    this.passo("tirarDasEquipas");
    const c = this.contas.get(id)!;
    const n = c.equipas;
    c.equipas = 0;
    return Promise.resolve(n);
  }
  definirPapel(id: string, papel: Papel) {
    this.passo("definirPapel");
    const c = this.contas.get(id)!;
    c.role = papel;
    c.appRole = papel;
    return Promise.resolve();
  }
  gerarPassword() {
    return PASSWORD_GERADA;
  }
  log(evento: Record<string, unknown>) {
    this.logs.push(evento);
  }
}

async function pedir(
  mundo: Mundo,
  corpo: unknown,
  opts: { token?: string | null; origem?: string | null; metodo?: string; bruto?: string } = {},
) {
  const headers = new Headers({ "content-type": "application/json" });
  const token = opts.token === undefined ? "tok-coord" : opts.token;
  if (token) headers.set("authorization", `Bearer ${token}`);
  const origem = opts.origem === undefined ? "https://lvc-cyan.vercel.app" : opts.origem;
  if (origem) headers.set("origin", origem);
  const metodo = opts.metodo ?? "POST";
  const req = new Request("http://funcao.local/admin-users", {
    method: metodo,
    headers,
    body: metodo === "POST" ? (opts.bruto ?? JSON.stringify(corpo)) : undefined,
  });
  const res = await criarHandler(mundo)(req);
  const txt = await res.text();
  return { status: res.status, headers: res.headers, corpo: txt ? JSON.parse(txt) : null };
}

/** A password (gerada ou dada) nunca pode aparecer nos logs. */
function semPasswordNosLogs(mundo: Mundo, ...passwords: string[]) {
  const tudo = JSON.stringify(mundo.logs);
  for (const p of passwords) assertFalse(tudo.includes(p), `password nos logs: ${tudo}`);
}

// -----------------------------------------------------------------------------
// Regras puras
// -----------------------------------------------------------------------------

Deno.test("podeGerir: matriz de papéis", () => {
  assert(podeGerir("super_admin", "treinador"));
  assert(podeGerir("super_admin", "coordenador"));
  assertFalse(podeGerir("super_admin", "super_admin"));
  assert(podeGerir("coordenador", "treinador"));
  assertFalse(podeGerir("coordenador", "coordenador"));
  assertFalse(podeGerir("coordenador", "super_admin"));
  assertFalse(podeGerir("treinador", "treinador"));
  assertFalse(podeGerir("jogador", "treinador"));
});

Deno.test("origemPermitida: produção, previews do projeto e localhost", () => {
  assert(origemPermitida("https://lvc-cyan.vercel.app"));
  assert(origemPermitida("https://lvc-bhpghpq6d-morais6.vercel.app"));
  assert(origemPermitida("https://lvc-git-feat-edge-admin-users-morais6.vercel.app"));
  assert(origemPermitida("http://localhost:3000"));
  assert(origemPermitida("http://localhost:4173"));
  assert(origemPermitida("http://127.0.0.1:4173"));
  assert(origemPermitida("http://localhost"));
  assertFalse(origemPermitida("http://lvc-cyan.vercel.app"));
  assertFalse(origemPermitida("https://lvc-cyan.vercel.app.evil.com"));
  assertFalse(origemPermitida("https://lvc-x-outro.vercel.app"));
  assertFalse(origemPermitida("https://outro-x-morais6.vercel.app"));
  assertFalse(origemPermitida("https://lvc-x-morais6.vercel.app.evil.com"));
  assertFalse(origemPermitida("https://localhost:3000.evil.com"));
  assertFalse(origemPermitida("http://localhost.evil.com"));
  assertFalse(origemPermitida("null"));
});

Deno.test("gerarPasswordAleatoria: 12 caracteres sem ambíguos, diferentes entre si", () => {
  const vistas = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const p = gerarPasswordAleatoria();
    assertMatch(p, /^[a-km-np-zA-HJ-NP-Z2-9]{12}$/);
    vistas.add(p);
  }
  assertEquals(vistas.size, 200);
});

// -----------------------------------------------------------------------------
// HTTP, CORS e autenticação
// -----------------------------------------------------------------------------

Deno.test("OPTIONS de origem permitida: 204 com cabeçalhos CORS", async () => {
  const r = await pedir(new Mundo(), null, { metodo: "OPTIONS", origem: "https://lvc-abc123-morais6.vercel.app" });
  assertEquals(r.status, 204);
  assertEquals(r.headers.get("access-control-allow-origin"), "https://lvc-abc123-morais6.vercel.app");
  assertMatch(r.headers.get("access-control-allow-headers") ?? "", /authorization/);
  assertMatch(r.headers.get("access-control-allow-methods") ?? "", /POST/);
});

Deno.test("origem não permitida: 403 sem cabeçalhos CORS e sem tocar em nada", async () => {
  const m = new Mundo();
  for (const metodo of ["OPTIONS", "POST"]) {
    const r = await pedir(m, { acao: "desativar", user_id: ID.trein }, { metodo, origem: "https://evil.example" });
    assertEquals(r.status, 403);
    assertEquals(r.headers.get("access-control-allow-origin"), null);
  }
  assertEquals(m.chamadas, []);
});

Deno.test("sem Origin (curl): aceite, mas o JWT continua obrigatório", async () => {
  const r = await pedir(new Mundo(), { acao: "criar" }, { origem: null, token: null });
  assertEquals(r.status, 401);
  assertEquals(r.headers.get("access-control-allow-origin"), null);
});

Deno.test("método diferente de POST: 405", async () => {
  const r = await pedir(new Mundo(), null, { metodo: "GET" });
  assertEquals(r.status, 405);
});

Deno.test("sem token, token mal formado ou inválido: 401", async () => {
  const m = new Mundo();
  assertEquals((await pedir(m, { acao: "criar" }, { token: null })).status, 401);
  assertEquals((await pedir(m, { acao: "criar" }, { token: "desconhecido" })).status, 401);
  assertEquals(m.chamadas, []);
});

Deno.test("quem chama tem de ser coordenador ou super_admin ativo: 403", async () => {
  const m = new Mundo();
  const corpo = { acao: "criar", username: "novo", nome: "Novo", papel: "treinador" };
  assertEquals((await pedir(m, corpo, { token: "tok-trein" })).status, 403);
  assertEquals((await pedir(m, corpo, { token: "tok-inativo" })).status, 403);
  assertEquals(m.chamadas, []);
});

Deno.test("JSON inválido e ação desconhecida: 400", async () => {
  const m = new Mundo();
  assertEquals((await pedir(m, null, { bruto: "{nao json" })).status, 400);
  assertEquals((await pedir(m, null, { bruto: "[1,2]" })).status, 400);
  assertEquals((await pedir(m, { acao: "apagar" })).status, 400);
  assertEquals((await pedir(m, {})).status, 400);
});

Deno.test("respostas com CORS da origem e sem cache", async () => {
  const r = await pedir(new Mundo(), { acao: "x" }, { origem: "http://localhost:3000" });
  assertEquals(r.headers.get("access-control-allow-origin"), "http://localhost:3000");
  assertEquals(r.headers.get("cache-control"), "no-store");
  assertEquals(r.headers.get("vary"), "Origin");
});

// -----------------------------------------------------------------------------
// criar
// -----------------------------------------------------------------------------

Deno.test("criar: coordenador cria treinador com password gerada (devolvida, nunca nos logs)", async () => {
  const m = new Mundo();
  const r = await pedir(m, { acao: "criar", username: "  Maria.S ", nome: " Maria Silva ", papel: "treinador" });
  assertEquals(r.status, 201);
  assertEquals(r.corpo, {
    ok: true,
    user_id: ID.novo,
    username: "maria.s",
    papel: "treinador",
    password: PASSWORD_GERADA,
  });
  const c = m.contas.get(ID.novo)!;
  assertEquals([c.username, c.nome, c.role, c.appRole, c.ativo, c.password], [
    "maria.s",
    "Maria Silva",
    "treinador",
    "treinador",
    true,
    PASSWORD_GERADA,
  ]);
  assertEquals(m.chamadas, ["criarConta", "definirPerfil"]);
  assertEquals(m.logs.length, 1);
  assertEquals(m.logs[0].perfil_trigger, { existe: true, role: "treinador", ativo: false });
  assertEquals(m.logs[0].perfil_final, undefined);
  assertEquals(m.logs[0].acao, "criar");
  assertEquals(m.logs[0].chamador, ID.coord);
  assertEquals(m.logs[0].status, 201);
  semPasswordNosLogs(m, PASSWORD_GERADA);
});

Deno.test("criar: password dada pelo coordenador é usada e não é devolvida", async () => {
  const m = new Mundo();
  const r = await pedir(m, {
    acao: "criar",
    username: "joao",
    nome: "João",
    papel: "treinador",
    password: "Segredo-123",
  });
  assertEquals(r.status, 201);
  assertEquals(r.corpo.password, undefined);
  assertEquals(m.contas.get(ID.novo)!.password, "Segredo-123");
  semPasswordNosLogs(m, "Segredo-123");
});

Deno.test("criar: coordenador não cria coordenador nem super_admin", async () => {
  const m = new Mundo();
  const a = await pedir(m, { acao: "criar", username: "coord3", nome: "C3", papel: "coordenador" });
  assertEquals(a.status, 403);
  const b = await pedir(m, { acao: "criar", username: "super3", nome: "S3", papel: "super_admin" });
  assertEquals(b.status, 400);
  assertEquals(m.chamadas, []);
});

Deno.test("criar: super_admin cria coordenador, mas nunca super_admin", async () => {
  const m = new Mundo();
  const a = await pedir(m, { acao: "criar", username: "coord3", nome: "C3", papel: "coordenador" }, {
    token: "tok-admin",
  });
  assertEquals(a.status, 201);
  assertEquals(m.contas.get(ID.novo)!.role, "coordenador");
  const b = await pedir(new Mundo(), { acao: "criar", username: "super3", nome: "S3", papel: "super_admin" }, {
    token: "tok-admin",
  });
  assertEquals(b.status, 400);
});

Deno.test("criar: validações de username, nome e password", async () => {
  const m = new Mundo();
  const base = { acao: "criar", username: "valido", nome: "Nome", papel: "treinador" };
  for (const username of ["ab", "a".repeat(31), "com espaço", "maria@x", "ação", "", 42]) {
    assertEquals((await pedir(m, { ...base, username })).status, 400, `username ${username}`);
  }
  for (const nome of ["", "   ", "x".repeat(101), 5]) {
    assertEquals((await pedir(m, { ...base, nome })).status, 400, `nome ${nome}`);
  }
  for (const password of ["curta12", "x".repeat(73), 12345678]) {
    assertEquals((await pedir(m, { ...base, password })).status, 400, `password ${password}`);
  }
  assertEquals((await pedir(m, { ...base, papel: "jogador" })).status, 400);
  assertEquals(m.chamadas, []);
  semPasswordNosLogs(m, "curta12", "x".repeat(73));
});

Deno.test("criar: username repetido dá 409 sem chamar o Auth", async () => {
  const m = new Mundo();
  const r = await pedir(m, { acao: "criar", username: "TREIN", nome: "Outro", papel: "treinador" });
  assertEquals(r.status, 409);
  assertEquals(m.chamadas, []);
});

Deno.test("criar: password recusada pelo Auth dá 400", async () => {
  const m = new Mundo();
  m.authRecusaPassword = true;
  const r = await pedir(m, {
    acao: "criar",
    username: "novo",
    nome: "Novo",
    papel: "treinador",
    password: "Fraquinha1",
  });
  assertEquals(r.status, 400);
  semPasswordNosLogs(m, "Fraquinha1");
});

Deno.test("criar: sem linha em users, a conta do Auth é desfeita", async () => {
  const m = new Mundo();
  m.triggerCriaPerfil = false;
  const r = await pedir(m, { acao: "criar", username: "novo", nome: "Novo", papel: "treinador" });
  assertEquals(r.status, 500);
  assertEquals(r.corpo.ok, false);
  assertEquals(m.chamadas, ["criarConta", "definirPerfil", "apagarConta"]);
  assertEquals(m.semPerfil.size, 0);
  assertEquals(m.logs[0].desfeita, true);
  assertEquals(m.logs[0].perfil_trigger, { existe: false });
  assertEquals(m.logs[0].perfil_final, { existe: false });
  semPasswordNosLogs(m, PASSWORD_GERADA);
});

Deno.test("criar: o perfil que o trigger deixou (treinador inativo) é corrigido, também para coordenador", async () => {
  const m = new Mundo();
  const r = await pedir(m, { acao: "criar", username: "nova.coord", nome: "Nova Coordenadora", papel: "coordenador" }, {
    token: "tok-admin",
  });
  assertEquals(r.status, 201);
  const c = m.contas.get(ID.novo)!;
  assertEquals([c.role, c.nome, c.ativo, c.appRole], ["coordenador", "Nova Coordenadora", true, "coordenador"]);
  assertEquals(m.logs[0].perfil_trigger, { existe: true, role: "treinador", ativo: false });
});

Deno.test("criar: falha ao definir o perfil desfaz a conta", async () => {
  const m = new Mundo();
  m.falharEm.add("definirPerfil");
  const r = await pedir(m, { acao: "criar", username: "novo", nome: "Novo", papel: "treinador" });
  assertEquals(r.status, 500);
  assertEquals(m.chamadas, ["criarConta", "definirPerfil", "apagarConta"]);
  assertEquals(m.contas.has(ID.novo), false);
  assertEquals(m.logs[0].desfeita, true);
  assertEquals(m.logs[0].perfil_final, { existe: false });
  assertMatch(String(m.logs[0].erro_perfil), /definirPerfil/);
});

Deno.test("criar: perfil final errado desfaz a conta e o log mostra o que encontrou", async () => {
  const m = new Mundo();
  m.perfilIgnorado = true;
  const r = await pedir(m, { acao: "criar", username: "novo", nome: "Nome Privado", papel: "treinador" });
  assertEquals(r.status, 500);
  assertEquals(m.chamadas, ["criarConta", "definirPerfil", "apagarConta"]);
  assertEquals(m.contas.has(ID.novo), false);
  assertEquals(m.logs[0].perfil_trigger, { existe: true, role: "treinador", ativo: false });
  assertEquals(m.logs[0].perfil_final, { existe: true, role: "treinador", ativo: false });
  assertFalse(JSON.stringify(m.logs).includes("Nome Privado"));
  semPasswordNosLogs(m, PASSWORD_GERADA);
});

// -----------------------------------------------------------------------------
// repor_password
// -----------------------------------------------------------------------------

Deno.test("repor_password: gerada por omissão, devolvida e fora dos logs", async () => {
  const m = new Mundo();
  const r = await pedir(m, { acao: "repor_password", user_id: ID.trein });
  assertEquals(r.status, 200);
  assertEquals(r.corpo, { ok: true, user_id: ID.trein, password: PASSWORD_GERADA });
  assertEquals(m.contas.get(ID.trein)!.password, PASSWORD_GERADA);
  semPasswordNosLogs(m, PASSWORD_GERADA);
});

Deno.test("repor_password: password dada é usada e não devolvida", async () => {
  const m = new Mundo();
  const r = await pedir(m, { acao: "repor_password", user_id: ID.trein, password: "NovaPass-99" });
  assertEquals(r.status, 200);
  assertEquals(r.corpo.password, undefined);
  assertEquals(m.contas.get(ID.trein)!.password, "NovaPass-99");
  semPasswordNosLogs(m, "NovaPass-99");
});

Deno.test("repor_password: password curta ou recusada pelo Auth dá 400", async () => {
  const m = new Mundo();
  assertEquals((await pedir(m, { acao: "repor_password", user_id: ID.trein, password: "curta" })).status, 400);
  m.authRecusaPassword = true;
  assertEquals((await pedir(m, { acao: "repor_password", user_id: ID.trein, password: "Fraquinha1" })).status, 400);
  semPasswordNosLogs(m, "curta", "Fraquinha1");
});

// -----------------------------------------------------------------------------
// Ações sobre uma conta: permissões comuns
// -----------------------------------------------------------------------------

const ACOES = ["repor_password", "desativar", "reativar"] as const;

Deno.test("user_id inválido: 400; inexistente: 404", async () => {
  const m = new Mundo();
  for (const acao of ACOES) {
    assertEquals((await pedir(m, { acao, user_id: "abc" })).status, 400);
    assertEquals((await pedir(m, { acao })).status, 400);
    assertEquals((await pedir(m, { acao, user_id: ID.inexistente })).status, 404);
  }
  assertEquals(m.chamadas, []);
});

Deno.test("ninguém atua sobre a própria conta", async () => {
  const m = new Mundo();
  for (const acao of ACOES) {
    assertEquals((await pedir(m, { acao, user_id: ID.coord })).status, 403);
    assertEquals((await pedir(m, { acao, user_id: ID.admin }, { token: "tok-admin" })).status, 403);
  }
  assertEquals(
    (await pedir(m, { acao: "alterar_papel", user_id: ID.admin, papel: "treinador" }, { token: "tok-admin" })).status,
    403,
  );
  assertEquals(m.chamadas, []);
});

Deno.test("coordenador não gere coordenadores nem super_admin", async () => {
  const m = new Mundo();
  for (const acao of ACOES) {
    assertEquals((await pedir(m, { acao, user_id: ID.coord2 })).status, 403);
    assertEquals((await pedir(m, { acao, user_id: ID.admin })).status, 403);
  }
  assertEquals(m.chamadas, []);
});

Deno.test("super_admin gere coordenadores, mas não outros super_admin", async () => {
  const m = new Mundo();
  for (const acao of ACOES) {
    assertEquals((await pedir(m, { acao, user_id: ID.admin2 }, { token: "tok-admin" })).status, 403);
  }
  assertEquals(m.chamadas, []);
  assertEquals((await pedir(m, { acao: "desativar", user_id: ID.coord2 }, { token: "tok-admin" })).status, 200);
});

// -----------------------------------------------------------------------------
// desativar / reativar
// -----------------------------------------------------------------------------

Deno.test("desativar: ativo=false, sai das equipas não arquivadas e é banido, por esta ordem", async () => {
  const m = new Mundo();
  const r = await pedir(m, { acao: "desativar", user_id: ID.trein });
  assertEquals(r.status, 200);
  assertEquals(r.corpo, { ok: true, user_id: ID.trein, ativo: false, equipas_removidas: 2 });
  assertEquals(m.chamadas, ["definirAtivo", "tirarDasEquipas", "banir"]);
  const c = m.contas.get(ID.trein)!;
  assertEquals([c.ativo, c.banido, c.equipas], [false, true, 0]);
  assertEquals(m.logs[0].equipas_removidas, 2);
});

Deno.test("desativar: falha a meio dá 500 com o passo, e repetir resolve", async () => {
  const m = new Mundo();
  m.falharEm.add("banir");
  const r = await pedir(m, { acao: "desativar", user_id: ID.trein });
  assertEquals(r.status, 500);
  assertMatch(r.corpo.erro, /banir/);
  assertEquals(m.logs[0].passo, "banir");
  assertEquals(m.contas.get(ID.trein)!.ativo, false); // o RLS já corta o acesso
  m.falharEm.clear();
  const r2 = await pedir(m, { acao: "desativar", user_id: ID.trein });
  assertEquals(r2.status, 200);
  assertEquals(m.contas.get(ID.trein)!.banido, true);
});

Deno.test("reativar: tira o ban e põe ativo=true", async () => {
  const m = new Mundo();
  await pedir(m, { acao: "desativar", user_id: ID.trein });
  m.chamadas = [];
  const r = await pedir(m, { acao: "reativar", user_id: ID.trein });
  assertEquals(r.status, 200);
  assertEquals(r.corpo, { ok: true, user_id: ID.trein, ativo: true });
  assertEquals(m.chamadas, ["desbanir", "definirAtivo"]);
  const c = m.contas.get(ID.trein)!;
  assertEquals([c.ativo, c.banido], [true, false]);
});

// -----------------------------------------------------------------------------
// alterar_papel
// -----------------------------------------------------------------------------

Deno.test("alterar_papel: super_admin promove treinador e despromove coordenador", async () => {
  const m = new Mundo();
  const a = await pedir(m, { acao: "alterar_papel", user_id: ID.trein, papel: "coordenador" }, { token: "tok-admin" });
  assertEquals(a.status, 200);
  assertEquals(a.corpo, { ok: true, user_id: ID.trein, papel: "coordenador" });
  assertEquals([m.contas.get(ID.trein)!.role, m.contas.get(ID.trein)!.appRole], ["coordenador", "coordenador"]);
  const b = await pedir(m, { acao: "alterar_papel", user_id: ID.coord2, papel: "treinador" }, { token: "tok-admin" });
  assertEquals(b.status, 200);
  assertEquals(m.contas.get(ID.coord2)!.role, "treinador");
});

Deno.test("alterar_papel: só o super_admin; nunca para ou de super_admin", async () => {
  const m = new Mundo();
  assertEquals((await pedir(m, { acao: "alterar_papel", user_id: ID.trein, papel: "coordenador" })).status, 403);
  const t = { token: "tok-admin" };
  assertEquals((await pedir(m, { acao: "alterar_papel", user_id: ID.trein, papel: "super_admin" }, t)).status, 400);
  assertEquals((await pedir(m, { acao: "alterar_papel", user_id: ID.trein, papel: "jogador" }, t)).status, 400);
  assertEquals((await pedir(m, { acao: "alterar_papel", user_id: ID.trein }, t)).status, 400);
  assertEquals((await pedir(m, { acao: "alterar_papel", user_id: ID.admin2, papel: "treinador" }, t)).status, 403);
  assertEquals((await pedir(m, { acao: "alterar_papel", user_id: ID.inexistente, papel: "treinador" }, t)).status, 404);
  assertEquals(m.chamadas, []);
});

// -----------------------------------------------------------------------------
// Logs
// -----------------------------------------------------------------------------

Deno.test("logs: um evento por pedido, sem o corpo do pedido", async () => {
  const m = new Mundo();
  await pedir(m, {
    acao: "criar",
    username: "novo",
    nome: "Nome Secreto",
    papel: "treinador",
    password: "Pass-Dada-1",
  });
  await pedir(m, { acao: "repor_password", user_id: ID.trein });
  await pedir(m, { acao: "criar", username: "x", nome: "N", papel: "treinador", password: "Pass-Dada-2" });
  assertEquals(m.logs.length, 3);
  const tudo = JSON.stringify(m.logs);
  assertFalse(tudo.includes("Nome Secreto"));
  semPasswordNosLogs(m, "Pass-Dada-1", "Pass-Dada-2", PASSWORD_GERADA);
  for (const l of m.logs) assertEquals(Object.keys(l).filter((k) => /pass/i.test(k)), []);
});
