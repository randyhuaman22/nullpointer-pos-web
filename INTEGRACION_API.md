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
