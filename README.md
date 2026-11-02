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
