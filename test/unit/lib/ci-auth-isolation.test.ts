import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const workflow = readFileSync('.github/workflows/e2e-tests.yml', 'utf8')
const visitors = workflow.split('\n  e2e-tests:')[1]?.split('\n  comment-pr:')[0]
const auth = readFileSync('e2e/scenarios/auth.spec.ts', 'utf8')

describe('Aislamiento de las pruebas de acceso en CI', () => {
  it('ejecuta los visitantes contra Next local sin secretos ni servicios externos', () => {
    expect(visitors).toContain("github.event_name == 'workflow_dispatch'")
    expect(visitors).toContain('--project=unauthenticated')
    expect(visitors).not.toMatch(/secrets\s*(?:\.|\[)/i)
    expect(visitors).toContain('BASE_URL: http://localhost:3000')
    expect(visitors).toContain('NEXT_PUBLIC_SUPABASE_URL: http://localhost:3000')
    expect(visitors).toContain('NEXT_PUBLIC_SUPABASE_ANON_KEY: fictional-anon-key')
  })

  it('simula el rechazo sin probar credenciales de administrador', () => {
    expect(auth).not.toContain('E2E_ADMIN_')
    expect(auth).toContain('page.route(')
    expect(auth).toContain('route.fulfill(')
  })

  it('mantiene el acceso real en el flujo local respaldado', () => {
    const local = workflow.split('\n  local-critical-flows:')[1].split('\n  e2e-tests:')[0]
    const start = local.indexOf('sha256sum --check')
    const integration = local.indexOf('run: pnpm test:invitation:local')
    const browser = local.indexOf('run: pnpm test:invitation:e2e:local')
    expect(start).toBeGreaterThan(0)
    expect(integration).toBeGreaterThan(start)
    expect(browser).toBeGreaterThan(integration)
    expect(local.indexOf('run: pnpm test:logout:local')).toBeGreaterThan(browser)
  })
})
