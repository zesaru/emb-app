# Vacaciones · Plan de ejecución del 28 de diciembre de 2026

El punto de partida es el [cambio de fechas](vacaciones-cambio-fechas.md) del commit `d8212d1`. Se trabaja sobre `main` local. La publicación se decide después de revisar la evidencia local y el estado del entorno de destino.

## Orden y criterios de aceptación

1. **Saldo y trazabilidad.** Registrar en la misma transacción cada nuevo descuento de saldo heredado. Devolverlo una sola vez al cancelar, incluso tras aceptar un traslado. Mantener la restauración por concesión, su vencimiento inclusivo en Tokio y la prioridad de la que vence primero. No deducir consumos de la mera ausencia de una concesión. Los casos históricos sin comprobante requieren conciliación individual. Retirar el cálculo de saldo por fila que restaba dos veces los días.
2. **Revisión y permisos.** Pasar la revisión vista al cancelar como titular o superadministrador. Rechazar revisiones obsoletas aunque las fechas nuevas tengan igual duración. Si hay conflicto, recargar antes de confirmar otra vez. Enviar avisos a administradores habilitados, conservar la exclusión de jefatura de misión y excluir al titular de la revisión de su propuesta.
3. **Interfaz.** Mostrar propuestas en el inicio administrativo, conservar el alcance de personal activo no diplomático del listado y mostrar la secuencia de cambios en el historial autorizado. Advertir de cruces con otras solicitudes propias vigentes sin bloquear el envío. Verificar con navegador móvil y de escritorio.
4. **Integración local.** Comprobar el proyecto Supabase `emb-app` en 55421/55422 y respaldar antes de cada operación con escrituras. Aplicar únicamente las migraciones de esta entrega. Ejecutar Vitest, TypeScript, compilación, pruebas anónimas y Playwright con cuentas desechables, navegador en Los Ángeles, servidor en UTC y correo capturado. Verificar la limpieza.

## Coordinación

GPT-6.3 Astra revisa las transacciones y la experiencia de usuario en tareas separadas. GPT-6.2 Sol conecta los botones, acciones, tipos y contratos de cancelación. El coordinador integra los cambios, valida los destinatarios, dirige las pruebas y revisa los resultados. Cada cambio de comportamiento comienza con una prueba que reproduce el fallo. Las migraciones aplicadas conservan su contenido.

## Publicación posterior

- Identificar el proyecto de destino, sus funciones y las migraciones realmente aplicadas. Revisar por separado las dos migraciones de automatización de octubre. Verificar un respaldo completo y privado del destino antes de modificarlo.
- Preparar una compilación del mismo commit que las migraciones. Reservar una ventana sin solicitudes, aprobaciones ni cancelaciones durante el cambio de firmas. Aplicar en orden únicamente las migraciones pendientes de esta entrega, incluida la del 22 de diciembre si corresponde. Verificar las firmas disponibles y activar la aplicación compatible.
- Comprobar sesión, inicio, historial, listado, calendario y registros de correo. Si una comprobación falla, mantener las escrituras suspendidas. Corregir hacia adelante conservando los débitos registrados. Una reversión debe coordinar aplicación y base, y reconciliar cualquier operación posterior al respaldo.

## Ejecución local y evidencia

Las fases 1 a 4 se verificaron en `emb-app` local. Quedan fuera la publicación y la conciliación de descuentos históricos sin comprobante. Las propuestas aparecen en el inicio de administradores activos y el contador solo suma las de otros titulares. El aviso de coincidencias se calcula al editar o proponer con los periodos propios no cancelados disponibles al cargar la pantalla. Es orientativo y no reserva fechas.

- [Migración de saldos y cancelaciones](../../supabase/migrations/20261228030132_vacation_cancellation_revision_and_legacy_balance.sql) y [migración de historial y propuestas](../../supabase/migrations/20261228030241_vacation_change_history.sql) aplicadas en ese orden. Se verificaron las nuevas firmas y la ausencia de cancelaciones sin revisión. Las migraciones `20261015014736` y `20261015014840` siguen pendientes en local.
- Antes de las escrituras se verificaron los respaldos privados de las tres bases locales, Auth, roles, Storage sin objetos, funciones y configuración. Se comprobaron índices de archivo, lectura completa de los volcados y SHA-256. No se hizo una restauración de prueba.
- TDD reprodujo ocho fallos de contrato SQL, conflictos de revisión y reintentos en botones, doce fallos de interfaz y consultas, tres de destinatarios y dos de contadores. Tras los cambios pasaron las pruebas focalizadas y la suite completa de 471 unitarias. La integración de invitaciones, ajena a vacaciones, quedó omitida por su condición de ejecución.
- Con Node 24 y pnpm 10.34.7 pasaron `pnpm exec tsc --noEmit --incremental false`, `pnpm build`, `git diff --check`, los dos casos de `pnpm exec playwright test e2e/scenarios/smoke-test.spec.ts --project=unauthenticated`, `pnpm test:dashboard:local` y `pnpm test:vacations:local`. Este último incluyó los dos casos anónimos y el flujo autenticado. Se utilizó Chrome para vacaciones y Chromium para el panel y los casos anónimos independientes.
- El [flujo autenticado](../../e2e/scenarios/vacations-local.spec.ts) verificó saldo insuficiente, edición simultánea, revisión desactualizada, vencimiento inclusivo, traslado, rechazo, retirada, prohibición de la decisión propia, historial privado y cancelación simultánea. Un único reintegro devolvió el saldo heredado de 9 a 10. Las concesiones volvieron a sus saldos originales y la cancelación histórica sin comprobante no abonó días. No quedaron cuentas temporales en Auth ni en perfiles.
- [Captura móvil del historial con datos ficticios](assets/vacaciones-historial-movil.png).
