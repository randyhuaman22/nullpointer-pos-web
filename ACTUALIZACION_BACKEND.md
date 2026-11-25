# Actualización web contra backend revisado

Fecha de alineación: 25 de noviembre de 2026.

## Cambios principales incorporados

- Añadidas secciones de grupos de mesas, categorías, estaciones, opciones configurables, compras, recetas, mermas/movimientos y comprobantes.
- Implementadas las rutas para alta/edición/baja lógica/restauración de usuarios, mesas, categorías, productos y estaciones.
- Añadidas acciones de mesa fuera de servicio/habilitar, unión y finalización de grupos, traslado de pedidos, descuentos con motivo y anulación con motivo.
- Añadidas recetas mediante el contrato real del controlador: el PUT envía una lista JSON directa de ingredientes.
- Añadidos ajustes de stock, compras, mermas, alertas, movimientos y faltantes de venta.
- Añadidos pagos mixtos, consulta/registro de clientes, validación de comprobantes, PDF demostrativo, emisión SUNAT Beta, descarga PDF/XML y reintento.
- Añadido ticket PDF por WhatsApp y reintento por ID.
- Añadida conexión STOMP del KDS a `/ws/cocina?token=...` y suscripción a `/topic/cocina` y `/topic/cocina/disponibilidad`; el marcado como listo usa `idDetallePedido` de la respuesta real.
- Adaptado el inicio del panel por rol para consultar mesas (administrador/mozo), KDS (cocinero), pendientes de cobro (cajero) o alertas (almacenero), evitando llamadas 403 desde roles sin permiso.
- Añadido el simulador de tarjeta con el DTO real (`numeroTarjeta`, vencimiento, CVV y titular); el resultado prellena la referencia para el cobro digital posterior.
- Añadida acción de descuento en caja para el rol CAJERO, conforme al permiso del servicio de pedidos.
- Ajustadas las solicitudes de validación y PDF demostrativo de comprobantes para enviar únicamente los campos de sus DTO respectivos.
- Adaptada la navegación por roles y los cuerpos JSON a los DTO del backend actualizado.
- Los errores del backend se presentan usando los mensajes y estados recibidos; un 404/409 de negocio no se interpreta como un problema de autenticación.

## Fuentes usadas para el contrato

- README del repositorio backend.
- `CAMBIOS_REVISION_ACTUAL.md`.
- `CAMBIOS_CORRECCION_401_CAJERO.md`.
- `documentacion/ADMINISTRACION_COMPLETA_Y_AREAS_NEGOCIO.md`.
- Controladores y DTO Java de autenticación, productos, pedidos, caja e inventario disponibles en la revisión local del backend.

## Limitaciones verificadas

- Este entorno no pudo terminar `npm install` por indisponibilidad/tiempo de respuesta del registro de paquetes, así que no se pudo ejecutar `ng build`.
- No se levantaron Docker, PostgreSQL ni los microservicios; no se completó una prueba real extremo a extremo.
- Las integraciones externas requieren credenciales del backend: SUNAT Beta y Green-API.
- El backend no proporciona una operación de listado general para grupos de mesas; la web permite crear, consultar por ID y finalizar.
