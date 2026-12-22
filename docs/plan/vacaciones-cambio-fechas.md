# Cambiar las fechas de una solicitud de vacaciones

## Estado local al 22 de diciembre de 2026

Implementado y probado en Supabase local `emb-app`. El titular puede editar una pendiente o proponer un traslado de vacaciones aprobadas futuras con los mismos días. El panel de Vacaciones permite retirar la propuesta o, a otro administrador, aceptarla o rechazarla. Las decisiones quedan en `private.vacation_changes`. Solo se modifica el periodo aprobado al aceptar. Se mantienen los consumos originales.

Quedan fuera de esta entrega la edición de solicitudes ajenas, el cambio de cantidad tras la aprobación y una regla nueva de solapamientos. El editor usa campos de fecha nativos independientes del formulario de alta. Las propuestas se revisan en Vacaciones, por separado de las solicitudes iniciales del inicio.

Se verificaron edición concurrente, aprobación desactualizada, saldo heredado, consumo por vencimiento inclusivo en Tokio, aceptación, rechazo, retirada y captura de correo. Capturas de prueba en móvil [editar](assets/vacaciones-editar.png) y [proponer](assets/vacaciones-proponer.png).

Para publicar, respaldar y verificar el destino y coordinar la [migración](../../supabase/migrations/20261222000000_vacation_date_changes.sql) con la versión de la aplicación. Cambia la firma de aprobación. En local quedaron sin aplicar las dos migraciones de automatización de octubre que ya estaban pendientes. Revisar su estado por separado antes de sincronizar.

## Plan original

## Experiencia propuesta

En **Vacaciones**, abrir **Cambiar fechas** junto a una solicitud pendiente. Mostrar el periodo actual y precargar inicio, fin y días solicitados. Antes de guardar, comparar ambos periodos y confirmar los días que se descontarán al aprobar. Por ejemplo, mover del 8–10 al 15–17 de marzo de 2027 conserva los tres días y el mismo número de solicitud. La aprobación sigue pendiente y el saldo queda intacto.

| Estado | Quién podría cambiarlo | Resultado |
| --- | --- | --- |
| Pendiente | Titular activo. También un administrador activo si se autoriza la corrección de solicitudes ajenas | Mantener ID, titular y fecha de solicitud. Registrar la modificación. |
| Aprobada y futura | En una segunda fase, el titular propone y un administrador decide | Conservar el periodo aprobado hasta que se acepte el cambio. |
| Aprobada en curso o terminada | Fuera del flujo ordinario propuesto | Conservar el histórico y revisar cualquier corrección por separado. |
| Cancelada | Nadie | Impedir la edición incluso mediante llamada directa. |

Decisiones propuestas para la primera entrega, sujetas a confirmación

- Habilitar inicialmente al titular. Para editar como administrador en nombre de otra persona, pedir motivo y avisar al titular. Mantener separados los permisos de administrador y superadministrador.
- Mantener los días como campo manual de 1 a 30, como en el alta. Si cambia el periodo, exigir que se confirme la cantidad. No deducir jornadas laborables de la diferencia de fechas. Acordar si se bloquearán solapamientos con otras solicitudes propias, excluyendo la fila editada y las canceladas.

## Hallazgos que condicionan la implementación

- [Alta](../../actions/add-vacations.ts) crea la solicitud y avisa a los aprobadores. [UpdateVacations](../../actions/updateVacations.ts) aprueba y consume saldo. No utilizar ninguna de las dos para guardar una edición.
- El [listado](../../actions/list-vacation-records.ts) filtra por propietario o administrador, pero su consulta compartida no excluye explícitamente las canceladas. Revisar también el historial en `/vacaciones/[id]`, donde el parámetro identifica al usuario y ya existen controles de cancelación.
- La [política de actualización](../../supabase/migrations/20260730065923_fix_rls_privilege_escalation.sql) limita la escritura directa a administradores activos. La [RPC de aprobación](../../supabase/migrations/20260730065942_fix_approve_vacation_with_grants.sql) recibe días y titular del cliente y no compara el periodo revisado con el vigente. Una pestaña antigua podría aprobar otras fechas por la misma cantidad de días.

## Orden de implementación

1. **Preparar y verificar el entorno.** Antes de modificar Supabase o ejecutar pruebas con escrituras, identificar el destino y verificar un respaldo completo fuera de Git, incluidos datos, roles, Auth, Storage, funciones y configuración. Empezar en Supabase local `emb-app` (API 55421, Postgres 55422). Detenerse si falta cobertura. Repetir por entorno. Verificar las funciones, políticas y tipos efectivos.
2. **Proteger la aprobación antes de habilitar la edición.** Añadir por migración una versión entera inicial 0 a cada solicitud. Llevarla desde la consulta de pendientes hasta las tarjetas móviles y la tabla de escritorio. En la RPC de aprobación, bloquear la solicitud con `FOR UPDATE`, exigir la versión vista, verificar estado, titular y días desde la fila y mantener el consumo atómico y la protección contra duplicados. Conservar el orden por vencimiento y el saldo heredado. Coordinar la retirada de la firma antigua para evitar aprobaciones sin versión. Actualizar los tipos y contratos de las acciones.
3. **Guardar en una transacción.** Crear una acción de servidor y una RPC específica con ID de solicitud, versión esperada, fechas y días. Verificar sesión y cuenta activa en servidor y autorización mediante `auth.uid()` en SQL. Restringir ejecución a autenticados, fijar el esquema de búsqueda y conservar RLS. Bloquear la misma fila que aprobación y cancelación. Exigir titular autorizado, versión vigente, `approve_request` falso o nulo, `approved_date` y `cancelled_at` nulos y ausencia de consumos. Actualizar únicamente fechas, días y versión. Registrar actor, instante y valores anteriores y nuevos en un historial restringido dentro de la transacción. Evitar escrituras directas que eludan el control de versión.
4. **Compartir el formulario.** Extraer los campos de [vacation-form.tsx](../../app/%28dashboard%29/%28routes%29/vacaciones/new/_components/vacation-form.tsx). Usar [fechas de vacaciones](../../lib/vacations/dates.ts) y valores de calendario YYYY-MM-DD. Validar fechas reales, inicio desde hoy en Tokio y fin inclusivo igual o posterior, en interfaz, servidor y SQL. Desactivar el doble envío. En conflicto, mostrar «La solicitud cambió. Revisa los datos actuales antes de guardar» y recargar la fila.
5. **Actualizar las vistas y avisar.** Añadir la acción al listado y al historial. Excluir cancelaciones de pendientes, indicadores y registros editables. Refrescar inicio, listado, historial y calendario, conservando filtros y paginación. Si el cambio deja la fila fuera del filtro, indicarlo. Usar Sonner y enviar el antes y después a los aprobadores con `sendOrCaptureEmail` tras confirmar la transacción. Un fallo de correo no debe provocar una segunda edición.

## Segunda fase para solicitudes aprobadas

Guardar una propuesta vinculada a la solicitud y a su versión. Rechazarla o retirarla deja intactos fechas y saldo. Al aceptarla, bloquear solicitud y saldos, validar vigencia y recalcular la imputación según la política aplicable. Definir antes qué fecha rige la elegibilidad de los días asignados y cómo tratar asignaciones vencidas y saldo heredado. Revisar la [restauración existente](../../supabase/migrations/20260902071930_restore_vacation_grants_on_force_cancel.sql). Restaurar y volver a consumir dentro de una sola transacción cuando corresponda. Si falta saldo, revertir todo y conservar la aprobación original. Verificar calendario, informes, historial y avisos. Evitar cancelar primero la solicitud aprobada porque se perdería el periodo confirmado si falla el reemplazo.

## Criterios de aceptación

- Titular activo edita una pendiente una sola vez. Otro usuario, una cuenta inactiva y una llamada directa sin permisos fallan. Verificar pendientes falsas y nulas, aprobadas y canceladas.
- Probar un día, fin anterior, cambio de mes o año, 29 de febrero, medianoche en Tokio con navegador en Los Ángeles, y cantidades 0, 1, 30 y 31.
- Abrir dos pestañas. Editar en una y aprobar desde la otra con las fechas antiguas y los mismos días debe exigir recarga. Si primero se aprueba o cancela, la edición falla. Dos ediciones simultáneas dejan una única revisión válida.
- Comprobar que el saldo no cambia al editar, que la aprobación posterior descuenta exactamente una vez y que el aviso incluye ambos periodos. Simular fallo de correo. Comprobar filtros, contadores y calendario en móvil y escritorio.
- Ejecutar pruebas focalizadas, `pnpm test --run`, `pnpm exec tsc --noEmit`, `pnpm build` y `pnpm exec playwright test e2e/scenarios/smoke-test.spec.ts --project=unauthenticated`. Ampliar `pnpm test:vacations:local` con los escenarios autenticados y de concurrencia, con respaldo verificado y correo capturado.
