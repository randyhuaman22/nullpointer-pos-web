# NullPointer POS — Frontend Web Angular

Frontend independiente para Wendy's Food / NullPointer POS. Esta versión se alineó con el backend publicado en:

<https://github.com/randyhuaman22/NullPointer_POS_Backend_Final-master>

La web consume el API Gateway Spring Cloud y comparte información con Android a través de los mismos microservicios. No modifica ni reemplaza el backend ni el proyecto Android.

## Arquitectura

- **Web:** Angular 19 standalone, TypeScript, puerto `4200`.
- **Backend:** microservicios Spring Boot + Spring Cloud Gateway, puerto `8080`.
- **Persistencia:** PostgreSQL administrado exclusivamente por los microservicios. Cada servicio escribe en su base de datos propia.
- **Mensajería:** RabbitMQ para eventos entre pedidos, cocina, caja e inventario.
- **Autenticación:** `POST /api/v1/autenticacion/iniciar-sesion`; el frontend guarda el JWT en el navegador y adjunta `Authorization: Bearer <token>` a las llamadas REST.
- **Cocina:** REST para cargar comandas y WebSocket/STOMP (`/ws/cocina`) para recibir actualizaciones del tópico `/topic/cocina` y disponibilidad.

Angular **no** mantiene ni crea una base de datos propia y no debe conectarse directamente a PostgreSQL. Web y Android trabajan sobre la misma información mediante el backend.

## Requisitos

- Node.js `20.19+` o `22.12+`.
- npm `10+`.
- Backend actualizado levantado con Docker Compose y Gateway disponible en `http://localhost:8080`.

## Ejecutar en Windows

1. Descomprime el ZIP de la web en una carpeta separada de backend y Android.
2. Abre PowerShell dentro de `nullpointer-pos-web`.
3. Instala dependencias:

   ```powershell
   npm install
   ```

4. Inicia Angular:

   ```powershell
   npm start
   ```

5. Abre `http://localhost:4200`.
6. En el login deja `http://localhost:8080` como API Gateway, salvo que tu backend esté en otro host/puerto.

## Usuarios de prueba

Solo si el backend tiene una base recién inicializada con datos semilla:

| Código | Rol | PIN inicial |
|---|---|---|
| `ADM001` | Administrador | `1234` |
| `MOZ001` / `MOZ002` | Mozo | `1234` |
| `COC001` | Cocinero | `1234` |
| `CAJ001` | Cajero | `1234` |
| `ALM001` | Almacenero | `1234` |

Estas cuentas son de demostración local. El backend valida los permisos efectivos; ocultar un menú en Angular no reemplaza la autorización del servidor.

## Módulos alineados

- Resumen y consulta de salón.
- Administración de mesas: crear, editar, desactivar lógicamente, restaurar y controlar fuera de servicio.
- Unión de dos o más mesas, consulta de grupo y finalización.
- Catálogo filtrado por `POLLERIA`, `MENU`, `HELADERIA` y `JUGUERIA`.
- Administración de categorías, productos, estaciones y auditoría del catálogo.
- Configuración de opciones por producto (tamaño, sabores, extras, límites y recargos).
- Comandas: creación, envío a cocina, traslado, descuento con motivo y anulación con motivo.
- KDS: consulta REST, cambio de detalle a LISTO usando el identificador real `idDetallePedido` y suscripción WebSocket/STOMP para cocina.
- Caja: apertura, cobro en efectivo, pago digital, pago mixto, simulador de tarjeta de prueba, descuentos permitidos al cajero y cierre.
- Comprobantes: búsqueda/registro de cliente local, validación de datos, PDF de demostración, emisión SUNAT Beta, consulta por pago y descarga PDF/XML.
- Tickets PDF por WhatsApp, incluyendo reintento por ID de ticket.
- Inventario: insumos, ajustes, compras, mermas, recetas, alertas, movimientos y faltantes de venta.
- Personal: alta, edición, baja lógica, activar/desactivar y auditoría.
- Reportes por hora, platos populares y exportación Excel.

## Configuración de integraciones externas

La web solamente llama al backend. Las credenciales nunca deben escribirse en Angular:

- **SUNAT Beta:** el backend usa `SUNAT_CERTIFICADO_RUTA`, `SUNAT_CLAVE_CERTIFICADO`, `SUNAT_CERTIFICADO_ALIAS`, `SUNAT_RUC_EMISOR` y `SUNAT_RAZON_SOCIAL`. Configúralas en el entorno del backend y prueba primero en Beta.
- **WhatsApp PDF:** el backend documenta `GREENAPI_MEDIA_URL`, `GREENAPI_ID_INSTANCE` y `GREENAPI_API_TOKEN`. Sin credenciales, la API puede guardar el ticket y devolver `PENDIENTE_CONFIGURACION`.
- **DNI/RUC:** el directorio de prueba es local/ficticio; no se debe presentar como consulta real a RENIEC o SUNAT.
- **Imágenes del catálogo:** `urlImagen` guarda una URL. La API de este backend no implementa carga de archivos de imagen.

Yape/Plin registra una referencia declarada; el backend no verifica una transacción financiera con el proveedor. La emisión Beta y el envío real por WhatsApp dependen de credenciales y servicios externos válidos.

## Documentación de API

Consulta `INTEGRACION_API.md` para los endpoints, contratos JSON importantes, roles y notas de compatibilidad. La documentación del backend sigue siendo la fuente de verdad para rutas, DTO y permisos.

## Validación de esta entrega

Se realizó alineación estática contra los controladores, DTO y documentación del repositorio enlazado. No se pudo completar `npm install` ni ejecutar `ng build` en el entorno de preparación porque la descarga de dependencias desde npm no terminó; por eso **no se declara una compilación Angular verificada ni una prueba E2E completada**. Después de instalar dependencias en tu PC, ejecuta `npm install` y `npm run build`, y prueba los flujos con el backend levantado.
