// Servidor estático mínimo para os testes de fumo.
// Serve a raiz do repositório e responde a /env.js a partir das variáveis de
// ambiente (VITE_SUPABASE_URL, VITE_SUPABASE_KEY), sem escrever o ficheiro.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve } from 'node:path'

const raiz = resolve(import.meta.dirname, '..', '..')
const porta = Number(process.env.PORT || 4173)
const tipos = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
}

createServer(async (req, res) => {
  const caminho = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)

  if (caminho === '/env.js') {
    const env = {
      SUPABASE_URL: process.env.VITE_SUPABASE_URL || '',
      SUPABASE_KEY: process.env.VITE_SUPABASE_KEY || '',
    }
    res.writeHead(200, { 'content-type': tipos['.js'], 'cache-control': 'no-store' })
    res.end(`window.ENV = ${JSON.stringify(env)};\n`)
    return
  }

  const ficheiro = normalize(join(raiz, caminho === '/' ? 'index.html' : caminho))
  if (!ficheiro.startsWith(raiz + '/')) {
    res.writeHead(403).end()
    return
  }
  try {
    const conteudo = await readFile(ficheiro)
    res.writeHead(200, { 'content-type': tipos[extname(ficheiro)] || 'application/octet-stream' })
    res.end(conteudo)
  } catch {
    res.writeHead(404).end('404')
  }
}).listen(porta, '127.0.0.1', () => {
  console.log(`Servidor de testes em http://127.0.0.1:${porta}`)
})
