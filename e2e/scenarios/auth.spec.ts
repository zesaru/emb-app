import { test, expect } from '@playwright/test'

// El acceso real y el cierre de sesión se prueban en logout-local.spec.ts.
test.describe('Autenticación de visitantes', () => {
  test('redirige a login si no está autenticado', async ({ page }) => {
    await page.goto('/vacaciones')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('muestra el error de credenciales rechazadas por Auth', async ({ page }) => {
    let intercepted = false
    await page.route('**/auth/v1/token**', async (route) => {
      intercepted = true
      await route.fulfill({
        status: 400,
        json: { code: 'invalid_credentials', message: 'Invalid login credentials' },
      })
    })

    await page.goto('/login')
    await page.getByLabel('Email').fill('visitante@example.invalid')
    await page.getByLabel('Contraseña', { exact: true }).fill('clave-ficticia')
    await page.getByRole('button', { name: 'Ingresar' }).click()

    await expect(page.getByText('No se pudo autenticar al usuario.')).toBeVisible()
    expect(intercepted).toBe(true)
  })
})
