import { readdir, readFile, stat } from "node:fs/promises"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
const output = join(root, "dist")
const expectedPolicy = "default-src 'self'; base-uri 'none'; object-src 'none'; frame-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; media-src 'none'; form-action 'self'"
const html = await readFile(join(output, "index.html"), "utf8")

if (!html.includes(`http-equiv="Content-Security-Policy" content="${expectedPolicy}"`)) {
  throw new Error("production Console is missing the exact Content Security Policy")
}
if (!html.includes('<meta name="referrer" content="no-referrer"')) {
  throw new Error("production Console is missing the authentication referrer policy")
}
if (/unsafe-eval|script-src[^;]*(?:blob:|data:)|connect-src[^;]*https?:/i.test(html)) {
  throw new Error("production Console Content Security Policy permits an unsafe script or connection source")
}
for (const match of html.matchAll(/<script\b([^>]*)>/gi)) {
  const attributes = match[1] ?? ""
  if (!/\bsrc="[^"]+"/.test(attributes) || !/\btype="module"/.test(attributes)) {
    throw new Error("production Console contains an inline or non-module script")
  }
}

for (const path of await files(output)) {
  if (path.endsWith(".map")) throw new Error("production Console contains a source map")
  if (!path.endsWith(".js")) continue
  const source = await readFile(path, "utf8")
  for (const forbidden of ["sourceMappingURL=", "BEGIN PRIVATE KEY", "BEGIN OPENSSH PRIVATE KEY"]) {
    if (source.includes(forbidden)) throw new Error(`production Console contains forbidden browser artifact: ${forbidden}`)
  }
}

async function files(directory) {
  const result = []
  for (const name of await readdir(directory)) {
    const path = join(directory, name)
    const metadata = await stat(path)
    if (metadata.isDirectory()) result.push(...await files(path))
    else if (metadata.isFile()) result.push(path)
  }
  return result
}
