const fs = require('fs')

const homePath = 'frontend/src/Home.tsx'
let home = fs.readFileSync(homePath, 'utf8')

if (!home.includes('MOCK_RAG_DOCS')) {
  home = home.replace(
    "import type { PersonaId } from './mock'",
    "import { MOCK_RAG_DOCS, type PersonaId } from './mock'",
  )
}

if (!home.includes('userAttachedDocs')) {
  home = home.replace(
    '  const hasHistory = liveTurns.length > 0',
    `  const hasHistory = liveTurns.length > 0

  const userAttachedDocs = useMemo(
    () => ragDocs.filter((d) => !MOCK_RAG_DOCS.includes(d)),
    [ragDocs],
  )`,
  )
}

home = home.replace(/\s*\{ragDocs\.length > 0 && <RagChips docs=\{ragDocs\} \/>\}\s*/m, '\n')

if (!home.includes('attachedDocs={userAttachedDocs}')) {
  home = home.replace(
    'assistantAriaLabel="Assistant"',
    'assistantAriaLabel="Assistant"\n              attachedDocs={userAttachedDocs}',
  )
}

if (home.includes('function RagChips')) {
  home = home.replace(/\nfunction RagChips[\s\S]*$/, '\n')
}

fs.writeFileSync(homePath, home)
console.log(
  'patched',
  home.includes('userAttachedDocs'),
  home.includes('attachedDocs={userAttachedDocs}'),
  !home.includes('RagChips'),
)
