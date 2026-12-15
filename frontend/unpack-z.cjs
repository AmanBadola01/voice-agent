const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')
const root = __dirname
let b64 = ''
for (let i = 0; i < 4; i++) b64 += fs.readFileSync(path.join(root, `zpart${i}.txt`), 'utf8')
const zipPath = path.join(root, 'glyph.zip')
fs.writeFileSync(zipPath, Buffer.from(b64, 'base64'))
const outDir = path.join(root, '_glyph_out')
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir)
execSync(`powershell -NoProfile -Command "Expand-Archive -Force '${zipPath}' '${outDir}'"`, { stdio: 'inherit' })
fs.copyFileSync(path.join(outDir, 'glyph-mound-voice-input.tsx'), path.join(root, 'src', 'components', 'ui', 'glyph-mound-voice-input.tsx'))
console.log('ok')
