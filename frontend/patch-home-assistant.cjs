const fs = require('fs')
const p = 'frontend/src/Home.tsx'
let c = fs.readFileSync(p, 'utf8')
c = c.replace(/\s*<div className="home-persona-row">[\s\S]*?<\/div>\s*/m, '\n')
if (!c.includes('assistantOptions')) {
  const needle = 'chatPlaceholder="Message the agent'
  const idx = c.indexOf(needle)
  if (idx === -1) throw new Error('chatPlaceholder not found')
  const end = c.indexOf('/>', idx)
  if (end === -1) throw new Error('Glyph close not found')
  const insert = `
              assistantOptions={personas.map((p) => ({ value: p.id, label: p.displayName }))}
              assistantValue={personaSelect}
              onAssistantChange={(id) => onPersonaSelect(id as typeof personaSelect)}
              assistantAriaLabel="Assistant"`
  c = c.slice(0, end) + insert + c.slice(end)
}
fs.writeFileSync(p, c)
console.log('home patched', c.includes('assistantOptions'), !c.includes('home-persona-row'))
