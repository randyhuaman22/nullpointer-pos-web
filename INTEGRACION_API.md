# Integración Web ↔ Backend ↔ Android

## Base de la integración

Repositorio revisado: <https://github.com/randyhuaman22/NullPointer_POS_Backend_Final-master>

- La web y Android usan el mismo API Gateway: `http://localhost:8080`.
- El login es `POST /api/v1/autenticacion/iniciar-sesion` con `{ "codigoTrabajador": "ADM001", "clave": "1234" }`.
- La respuesta entrega `token` y `usuario`. El interceptor adjunta `Authorization: Bearer <token>` a solicitudes REST.
- El backend es el único que se conecta a PostgreSQL. No configurar JDBC, credenciales de base de datos ni consultas SQL en Angular.
- Los servicios conservan sus bases de datos separadas. El intercambio entre servicios se realiza mediante sus contratos HTTP y eventos RabbitMQ.

## Rutas del Gateway

| Prefijo | Servicio destino | Uso web |
|---|---|---|
| `/api/v1/autenticacion/**`, `/api/v1/administracion/**` | Autenticación | Login y usuarios |
| `/api/v1/menu/**` | Productos | Áreas, catálogo, disponibilidad y administración |
| `/api/v1/mesas/**`, `/api/v1/pedidos/**`, `/api/v1/cocina/**`, `/api/v1/reportes/**`, `/api/v1/auditoria/**` | Pedidos | Salón, comandas, KDS REST, reportes y auditoría |
| `/api/v1/caja/**`, `/api/v1/clientes/**`, `/api/v1/tickets/**`, `/api/v1/comprobantes/**` | Caja | Turnos, cobros, clientes, tickets y comprobantes |
| `/api/v1/inventario/**` | Inventario | Insumos, compras, recetas, mermas y movimientos |
| `/ws/cocina` | Cocina | WebSocket/STOMP |

## Operaciones implementadas en la web

### Autenticación y personal

| Método | Endpoint | Uso |
|---|---|---|
| POST | `/api/v1/autenticacion/iniciar-sesion` | Login |
| GET | `/api/v1/administracion/usuarios` | Listado |
| GET | `/api/v1/administracion/usuarios/{id}` | Detalle |
| POST | `/api/v1/administracion/usuarios` | Alta |
| PUT | `/api/v1/administracion/usuarios/{id}` | Editar nombre, correo, rol y opcionalmente PIN |
| DELETE | `/api/v1/administracion/usuarios/{id}` | Baja lógica |
| PATCH | `/api/v1/administracion/usuarios/{id}/activar` | Reactivar |
| PATCH | `/api/v1/administracion/usuarios/{id}/desactivar` | Desactivar |
| GET | `/api/v1/administracion/usuarios/auditoria` | Auditoría |

Cuerpo para actualizar usuario: `{ "nombreCompleto": "...", "correo": "...", "rol": "MOZO", "nuevaClave": null }`. `nuevaClave: null` conserva el PIN.

### Mesas y grupos

| Método | Endpoint | Uso |
|---|---|---|
| GET | `/api/v1/mesas` | Consulta operativa |
| GET | `/api/v1/mesas/administracion?incluirInactivas=true` | Vista administrativa |
| POST | `/api/v1/mesas/administracion` | Crear mesa |
| PUT | `/api/v1/mesas/administracion/{idMesa}` | Editar mesa |
| DELETE | `/api/v1/mesas/administracion/{idMesa}` | Desactivar lógicamente |
| PATCH | `/api/v1/mesas/administracion/{idMesa}/restaurar` | Restaurar |
| PATCH | `/api/v1/mesas/administracion/{idMesa}/fuera-servicio` | Marcar fuera de servicio |
| PATCH | `/api/v1/mesas/administracion/{idMesa}/habilitar` | Habilitar |
| POST | `/api/v1/mesas/grupos` | Unir mesas libres |
| GET | `/api/v1/mesas/grupos/{idGrupo}` | Consultar grupo |
| PATCH | `/api/v1/mesas/grupos/{idGrupo}/finalizar` | Finalizar unión |
| PUT | `/api/v1/mesas/trasladar` | Trasladar pedido |

Crear mesa: `{ "codigoMesa": "M01", "nombreArea": "SALON", "capacidad": 4 }`.

Unir mesas: `{ "idsMesas": [1, 2], "idMesaPrincipal": 1 }`. La API no publica un listado general de grupos en esta versión; por ello la web permite consultar un grupo cuando ya se conoce su ID.

### Catálogo por áreas

Las áreas válidas son `POLLERIA`, `MENU`, `HELADERIA` y `JUGUERIA`.

| Método | Endpoint | Uso |
|---|---|---|
| GET | `/api/v1/menu/areas` | Áreas de negocio |
| GET | `/api/v1/menu/categorias?area=POLLERIA` | Categorías del POS |
| GET | `/api/v1/menu/productos?area=POLLERIA` | Productos del POS |
| GET | `/api/v1/menu/administracion/categorias?area=POLLERIA&incluirInactivas=true` | Administración de categorías |
| POST / PUT / DELETE | `/api/v1/menu/administracion/categorias[/{idCategoria}]` | Crear, editar y desactivar |
| PATCH | `/api/v1/menu/administracion/categorias/{idCategoria}/restaurar` | Restaurar categoría |
| GET | `/api/v1/menu/administracion/productos?area=POLLERIA&incluirInactivos=true` | Catálogo administrativo |
| POST / PUT / DELETE | `/api/v1/menu/administracion/productos[/{idProducto}]` | Crear, editar y desactivar |
| PATCH | `/api/v1/menu/administracion/productos/{idProducto}/restaurar` | Restaurar producto |
| GET / PUT | `/api/v1/menu/administracion/productos/{idProducto}/opciones` | Consultar y guardar grupos configurables |
| GET / POST | `/api/v1/menu/administracion/estaciones` | Listar y crear estaciones |
| PUT / DELETE | `/api/v1/menu/administracion/estaciones/{idEstacion}` | Editar y desactivar estación |
| PATCH | `/api/v1/menu/administracion/estaciones/{idEstacion}/restaurar` | Restaurar estación |
| GET | `/api/v1/menu/administracion/auditoria` | Auditoría del catálogo |
| PATCH | `/api/v1/menu/disponibilidad` | Cambiar disponibilidad |

Cuerpo de producto alineado al DTO `SolicitudProducto`:

```json
{
  "codigoProducto": "POL-001",
  "nombre": "Producto de ejemplo",
  "descripcion": "Descripción",
  "urlImagen": null,
  "precioUnitario": 25.00,
  "idCategoria": 1,
  "idEstacionCocina": 1,
  "tiempoPreparacionMinutos": 15,
  "disponible": true,
  "destacado": false,
  "ordenVisualizacion": 1
}
```

Cuerpo de categoría:

```json
{
  "nombre": "Jugos especiales",
  "descripcion": "Combinaciones de frutas",
  "areaNegocio": "JUGUERIA",
  "idCategoriaPadre": null,
  "ordenVisualizacion": 5
}
```

Guardar opciones usa `{ "grupos": [...] }`. Cada grupo contiene `nombre`, `obligatorio`, `seleccionMinima`, `seleccionMaxima`, `ordenVisualizacion` y `opciones`; cada opción contiene `nombre`, `precioAdicional` y `ordenVisualizacion`.

### Pedidos y cocina

| Método | Endpoint | Uso |
|---|---|---|
| POST | `/api/v1/pedidos` | Crear pedido |
| GET | `/api/v1/pedidos/salon-activos` | Pedidos activos |
| GET | `/api/v1/pedidos/pendientes-cobro` | Pedidos para caja |
| GET | `/api/v1/pedidos/{idPedido}` | Consultar pedido |
| PUT | `/api/v1/pedidos/{idPedido}/detalles` | Modificar detalles del pedido |
| POST | `/api/v1/pedidos/{idPedido}/enviar-cocina` | Enviar a cocina |
| PATCH | `/api/v1/pedidos/detalle/{id}` | Cambiar estado de detalle |
| PATCH | `/api/v1/pedidos/{idPedido}/descuento` | Aplicar descuento con motivo |
| POST | `/api/v1/pedidos/{idPedido}/anular` | Anular con motivo |
| GET | `/api/v1/cocina/pedidos` | KDS REST |

Crear pedido: `{ "idMesa": 1, "observaciones": "", "detalles": [{ "idProducto": 1, "cantidad": 2, "observaciones": "", "opciones": [] }] }`.

La selección de opciones debe enviar IDs de opción y cantidad; el backend valida pertenencia, vigencia y límites y calcula los recargos. No calcular precios finales en Angular.

El KDS utiliza `idDetallePedido` de cada detalle para marcar un plato listo mediante PATCH. La cocina se suscribe al endpoint WebSocket `ws://localhost:8080/ws/cocina?token=<JWT>` usando STOMP y escucha `/topic/cocina` y `/topic/cocina/disponibilidad`. El Gateway exige un JWT válido y solo acepta el rol `COCINERO` o `ADMINISTRADOR` para el WebSocket.

### Caja, cliente y comprobantes

| Método | Endpoint | Uso |
|---|---|---|
| GET / POST | `/api/v1/caja/turno-abierto`, `/api/v1/caja/apertura` | Consultar y abrir turno |
| POST | `/api/v1/caja/cobrar` | Pago en efectivo |
| POST | `/api/v1/caja/cobrar-digital` | Yape, Plin o tarjeta |
| POST | `/api/v1/caja/simulador-tarjeta` | Validar tarjeta ficticia en el simulador |
| POST | `/api/v1/caja/cobrar-mixto` | Pago con partes |
| POST | `/api/v1/caja/cierre` | Cerrar turno |
| GET / PUT | `/api/v1/clientes/{tipoDocumento}/{numeroDocumento}` y `/api/v1/clientes` | Consultar y guardar cliente local |
| POST | `/api/v1/comprobantes/datos-cliente/validar` | Validar datos del comprador |
| POST | `/api/v1/comprobantes/demostracion/pdf` | PDF de vista previa sin valor tributario |
| POST | `/api/v1/comprobantes/emitir` | Emisión hacia SUNAT Beta desde backend |
| GET | `/api/v1/comprobantes/por-pago/{idPago}` | Consultar comprobante |
| GET | `/api/v1/comprobantes/{idComprobante}/pdf` | Descargar PDF |
| GET | `/api/v1/comprobantes/{idComprobante}/xml` | Descargar XML |
| POST | `/api/v1/comprobantes/{idComprobante}/reenviar` | Reintentar envío SUNAT |
| POST | `/api/v1/tickets/whatsapp` | Crear y enviar ticket PDF |
| POST | `/api/v1/tickets/{idTicket}/reintentar` | Reintentar ticket |

Pago efectivo: `{ "idPedido": 1, "importeRecibido": 50, "idempotencia": "clave-unica" }`.

Pago digital: `{ "idPedido": 1, "metodo": "YAPE", "numeroOperacion": "123456", "ultimosCuatroDigitos": "0000", "idempotencia": "clave-unica" }`.

Simulador de tarjeta (usar exclusivamente datos ficticios): `{ "numeroTarjeta": "4111111111111111", "mesVencimiento": 12, "anioVencimiento": 2030, "cvv": "123", "titular": "CLIENTE DE PRUEBA" }`. La respuesta simulada incluye `numeroOperacion` y `ultimosCuatroDigitos`; la web los coloca en el formulario de pago. La simulación no registra ni confirma por sí sola un cobro.

Pago mixto: `{ "idPedido": 1, "idempotencia": "clave-unica", "partes": [{ "metodo": "EFECTIVO", "importe": 10 }] }`.

La aplicación web no almacena certificados ni secretos SUNAT/Green-API. Configura las credenciales únicamente en el backend. El envío de WhatsApp responde `PENDIENTE_CONFIGURACION` si no está configurado Green-API. La consulta DNI/RUC local puede devolver datos ficticios de demostración; no es una conexión con RENIEC.

### Inventario

| Método | Endpoint | Uso |
|---|---|---|
| GET / POST | `/api/v1/inventario/insumos` | Listar y crear insumos |
| PUT | `/api/v1/inventario/insumos/{idInsumo}` | Editar datos maestros, sin cambiar stock actual |
| PATCH | `/api/v1/inventario/insumos/{idInsumo}/activar` o `/desactivar` | Activar/desactivar |
| POST | `/api/v1/inventario/insumos/{idInsumo}/ajustes` | Ajustar stock contado con motivo |
| GET / POST | `/api/v1/inventario/compras` | Consultar y registrar compras |
| POST | `/api/v1/inventario/mermas` | Registrar merma |
| GET / PUT | `/api/v1/inventario/recetas/{idProducto}` | Consultar y guardar receta |
| GET | `/api/v1/inventario/alertas` | Alertas de stock |
| GET | `/api/v1/inventario/movimientos` | Movimientos |
| GET | `/api/v1/inventario/faltantes-venta` | Faltantes registrados por venta |
| GET | `/api/v1/inventario/auditoria-insumos` | Auditoría de insumos |

**Contrato importante de recetas:** `PUT /api/v1/inventario/recetas/{idProducto}` recibe directamente un arreglo JSON, no un objeto con propiedad `ingredientes`:

```json
[
  { "idInsumo": 1, "cantidadPorPlato": 0.25 },
  { "idInsumo": 2, "cantidadPorPlato": 0.10 }
]
```

Compra recibe `{ "proveedor": "...", "documento": "...", "observacion": "...", "items": [{ "idInsumo": 1, "cantidad": 2, "costoUnitario": 12.5 }] }`. Merma recibe `{ "idInsumo": 1, "cantidad": 0.5, "motivo": "..." }`. Ajuste recibe `{ "nuevoStock": 4, "motivo": "Conteo físico" }`.

## Roles y permisos de pantalla

La navegación muestra módulos según el rol recibido en `usuario.rol`: `ADMINISTRADOR`, `MOZO`, `COCINERO`, `CAJERO` o `ALMACENERO`. Los servicios siguen siendo la autoridad: si la API niega una operación, la web muestra el mensaje devuelto por Spring.

## Nota sobre los 401 del nuevo backend

El backend incorpora manejadores globales en Caja e Inventario y permite despachos internos `/error` para evitar que una excepción de negocio se convierta en un falso 401. Por ello, un `404` por no tener turno de caja o un `409` por operación duplicada debe mostrarse como tal y no interpretarse como sesión expirada.
