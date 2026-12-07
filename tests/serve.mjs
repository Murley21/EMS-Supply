// Serves dist/index.html on a local web address for the browser tests. Pages opened straight from a
// file (file://) sometimes lose a localStorage save when a page closes or reloads, which made tests flaky;
// a real phone loads the app over http(s), so the tests do too.
import http from 'node:http'
import { readFileSync } from 'node:fs'
import path from 'node:path'

export async function serveDist() {
  const html = readFileSync(path.resolve('dist/index.html'))
  const server = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html) })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  server.unref() // don't keep the test process alive
  return `http://127.0.0.1:${server.address().port}/index.html`
}
