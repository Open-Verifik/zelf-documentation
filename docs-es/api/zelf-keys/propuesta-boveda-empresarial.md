---
title: "Propuesta: Zelf Keys para empresas (conocimiento cero, auditoría y equipos)"
description: Propuesta de diseño para que Zelf Keys cifre y descifre en el dispositivo, proteja los metadatos, registre accesos, soporte bóvedas de equipo y políticas de licencia, e importe desde Keeper.
keywords: [zelf keys, gestor de contraseñas, conocimiento cero, aes-gcm, argon2id, auditoría, bóveda de equipo, iso 27001, soc 2, keeper]
image: /img/social-card.png
sidebar_label: "Propuesta: Zelf Keys empresarial"
---

# Propuesta: Zelf Keys para empresas

:::info Propuesta de diseño

Esta página es un diseño de producto e ingeniería. No describe una API en producción. Los endpoints, campos y códigos de error de esta página son propuestos y pueden cambiar en la revisión. Nada de esta propuesta borra registros, pines de IPFS ni datos existentes.

Repositorios involucrados: `ZelfOfficial/zelf-extension` (extensión), `ZelfOfficial/zelf-online-version` rama `v4` (backend v4) y `ZelfOfficial/zelf-dashboard` (dashboard). Esta página no incluye claves, credenciales ni datos de usuarios.

:::

## Objetivo

Que una empresa pueda usar Zelf Keys como gestor de contraseñas corporativo con controles que se puedan presentar como evidencia de ISO 27001 y SOC 2. El principio es simple: **la infraestructura de Zelf transporta y guarda datos cifrados, pero no los puede leer**. Las contraseñas, notas y secretos 2FA (zOTP) se cifran y descifran solo en el dispositivo del usuario.

La propuesta tiene siete partes, una por sección, y un plan de despliegue por fases al final:

1. Conocimiento cero: cifrado y descifrado en el dispositivo.
2. Cifrado de los metadatos (sitio web y usuario).
3. Registro de auditoría de accesos a la bóveda.
4. Bóvedas de equipo, roles, compartir dentro del equipo, baja de empleados y revocación.
5. Política de licencia o dominio: rostro + contraseña obligatorio y bloqueo automático.
6. Algoritmos, derivación de claves, respaldo y retención.
7. Importación desde Keeper.

## Contexto: modelo actual

Hoy cada registro de Zelf Keys se guarda como un ZelfProof generado por el motor autoalojado de Zelf a partir del rostro del usuario (y de la contraseña maestra cuando el registro usa protección `face_password`). El ZelfProof se fija en IPFS como un código QR y algunos datos descriptivos del registro (sitio, usuario, alias, carpeta) se guardan junto al pin para poder listar y autocompletar.

En ese modelo el cifrado de cada registro se completa del lado de la infraestructura de Zelf. Esta propuesta lo mueve al dispositivo, como una mejora de endurecimiento y privacidad, y deja al motor facial solo el papel de liberar un factor de desbloqueo.

## 1. Conocimiento cero: cifrado en el dispositivo

### Claves

| Clave | Qué es | Dónde vive |
| --- | --- | --- |
| `VK` (clave de bóveda) | 32 bytes aleatorios por usuario, generados en el dispositivo con `crypto.getRandomValues` | Solo en memoria del dispositivo mientras la bóveda está desbloqueada. En el servidor solo existe envuelta. |
| `KEK_pw` | Derivada de la contraseña maestra con Argon2id **en el dispositivo** | Nunca sale del dispositivo |
| `F` (factor facial) | 32 bytes aleatorios generados en el dispositivo y guardados dentro de un ZelfProof | El motor autoalojado de Zelf lo libera solo tras una verificación facial en vivo exitosa |
| `KEK` | `HKDF-SHA256(ikm = KEK_pw ‖ F, info = "zelf-keys/kek/v5")` | Solo en memoria |
| `RK` (clave de recuperación) | 32 bytes aleatorios mostrados una sola vez al usuario como código de recuperación | Solo la conserva el usuario |

El llavero (`keyring`) que guarda el servidor contiene solo material envuelto:

- `wrappedVK = AES-256-GCM(KEK, VK)`
- `wrappedVK_recovery = AES-256-GCM(HKDF(RK), VK)`
- `kdf = { alg: "argon2id", salt, m, t, p }`
- `faceFactorProof`: el ZelfProof que contiene `F`
- `version`, `createdAt`, `rotatedAt`

### Cifrado de cada registro

Cada contraseña, nota, tarjeta o secreto zOTP se cifra en el dispositivo:

- Algoritmo: **AES-256-GCM** con IV aleatorio de 96 bits y etiqueta de 128 bits (WebCrypto).
- Datos autenticados adicionales (AAD): `itemId ‖ ownerIndex ‖ type ‖ v`. Así un registro no se puede mover a otro dueño ni cambiar de tipo sin que falle el descifrado.
- El servidor recibe solo `{ ciphertext, iv, v: 5, type, ownerIndex, siteTag, createdAt }`.

Como el contenido ya viene cifrado, ya no se necesita un ZelfProof por registro. El motor facial interviene una sola vez por desbloqueo, no por cada registro.

### Desbloqueo

1. El usuario captura su rostro y escribe su contraseña maestra.
2. La extensión deriva `KEK_pw` localmente con Argon2id. La contraseña maestra no se envía para este fin.
3. La extensión envía la captura facial y una clave pública efímera de cliente. El motor verifica el rostro en vivo contra `faceFactorProof` y devuelve `F` cifrado hacia esa clave efímera.
4. La extensión calcula `KEK`, desenvuelve `VK` y descifra los registros en el dispositivo.
5. `VK` queda en memoria hasta el bloqueo automático (sección 5) y luego se borra.

### Por qué el servidor solo no puede descifrar

- Para obtener `KEK` hacen falta `F` **y** `KEK_pw`. `KEK_pw` sale de la contraseña maestra, que solo conoce el usuario.
- El backend v4 guarda `wrappedVK` y textos cifrados, pero nunca `VK`, `KEK_pw` ni la contraseña maestra.
- `F` viaja cifrado hacia una clave efímera del cliente. El backend solo lo retransmite.

Límite honesto: quien opere el motor facial ve `F` durante el desbloqueo, y quien obtenga una copia de la base de datos podría intentar adivinar contraseñas maestras débiles fuera de línea contra `wrappedVK`. Por eso Argon2id usa parámetros altos y la extensión exige una contraseña maestra robusta. Es el mismo límite que tienen los gestores de contraseñas con contraseña maestra.

### Registros solo con rostro

Un registro protegido solo con rostro no tiene un secreto que el usuario conozca. Si la clave sale solo de `F`, quien opere el motor podría reconstruirla. Por eso proponemos:

- **Opción A (recomendada para empresas):** no permitir solo rostro en registros de empresa. La política de la sección 5 lo hace obligatorio.
- **Opción B:** rostro + passkey. La extensión usa la extensión PRF de WebAuthn de una passkey del dispositivo en lugar de la contraseña. Es conocimiento cero, pero la clave queda atada al autenticador y la recuperación depende del código de recuperación.
- **Opción C:** mantener solo rostro como "protección asistida por servidor" y mostrarlo así en la interfaz. No cuenta como conocimiento cero.

### Recuperación en un dispositivo nuevo

- Con rostro + contraseña maestra: el llavero se descarga, el motor libera `F` tras la verificación facial y el dispositivo desenvuelve `VK`. No hace falta el dispositivo anterior.
- Si el usuario olvida la contraseña maestra: puede usar el código de recuperación (`RK`) junto con su rostro y definir una contraseña nueva. Eso genera un `wrappedVK` nuevo.
- Si el usuario pierde la contraseña maestra **y** el código de recuperación, los registros personales no se pueden recuperar. Es una consecuencia directa del conocimiento cero. Los registros de empresa se recuperan por la bóveda de equipo (sección 4).

### Transporte del rostro: retransmitir sin abrir

Meta adicional: que el backend v4 retransmita la captura facial al motor sin poder verla.

- La extensión cifra la captura hacia una clave pública **del motor**, no del backend.
- La clave pública del motor debe estar firmada con una clave de firma de Zelf fijada (pinned) dentro de la extensión. Si no, el backend podría entregar una clave suya y abrir la captura.
- El backend solo aplica sus controles (nonce, prueba de trabajo, bloqueos por intentos) sobre el mensaje cifrado y lo reenvía.
- El motor descifra, verifica en vivo y descarta la imagen.

Esto requiere un cambio en el motor autoalojado: aceptar un campo de rostro cifrado. Hasta que exista, la captura viaja cifrada en el canal hacia el backend y el backend la entrega al motor dentro de la infraestructura de Zelf. El motor siempre ve la imagen, porque tiene que compararla.

### Compatibilidad

- Los endpoints actuales de `/api/zelf-keys/*` siguen funcionando para versiones anteriores de la extensión y para el dashboard. Los registros nuevos usan `v: 5`.
- Endpoints nuevos propuestos en el backend v4:
  - `POST /api/zelf-keys/v5/keyring`, `GET /api/zelf-keys/v5/keyring`, `PUT /api/zelf-keys/v5/keyring` (rotación)
  - `POST /api/zelf-keys/v5/unlock` (verificación facial que libera `F` cifrado)
  - `POST /api/zelf-keys/v5/items`, `GET /api/zelf-keys/v5/items`, `PUT /api/zelf-keys/v5/items/:id`, `DELETE /api/zelf-keys/v5/items/:id`
- El backend rechaza en `/v5/items` cualquier cuerpo con campos en claro (`password`, `notes`, `setupKey`, `cardNumber`, `cvv`) con `ZK_PLAINTEXT_REJECTED`.

### Migración

1. **Al revelar:** cuando un usuario abre un registro antiguo, la extensión lo descifra por el camino actual, lo vuelve a cifrar en el dispositivo como `v: 5`, lo guarda y retira el registro anterior.
2. **Migración opcional en lote:** un botón "Proteger toda mi bóveda" migra todos los registros con una sola verificación facial.
3. **Fin del camino antiguo:** cuando la adopción de la versión nueva lo permita, el backend deja de aceptar escrituras nuevas por el camino antiguo con `ZK_LEGACY_WRITE_DISABLED`. La lectura de registros antiguos se mantiene hasta que estén migrados.

Las apps móviles actuales no llaman a los endpoints de Zelf Keys, así que no se rompen. Si una app móvil agrega Zelf Keys, debe usar el formato `v: 5` desde el inicio.

## 2. Cifrado de metadatos

Hoy el sitio, usuario, alias, carpeta y título acompañan al pin para poder listar y autocompletar. Propuesta:

- **Cabecera cifrada:** `website`, `username`, `alias`, `folder`, `title` y la marca de tiempo visible viajan dentro de un segundo bloque AES-256-GCM (`header`) cifrado con `VK`. La lista se descifra en el dispositivo después de desbloquear.
- **Índice para autocompletar:** `siteTag = HMAC-SHA256(K_index, eTLD+1)` truncado a 16 bytes, con `K_index = HKDF(VK, "zelf-keys/site-index/v5")`. La extensión calcula el mismo valor para la página abierta y busca coincidencias sin revelar el dominio.
- **Índice de dueño:** `ownerIndex = HMAC-SHA256(clave del servidor, nombre Zelf completo)`. El backend puede listar los registros del usuario autenticado, pero el proveedor de almacenamiento solo ve un valor opaco.
- **Lo que queda visible:** tipo de registro, tamaño aproximado, fechas de creación y la cantidad de registros por dueño. Se documenta como fuga residual.

## 3. Registro de auditoría

### Eventos

| Evento | Origen |
| --- | --- |
| `VAULT_UNLOCKED`, `VAULT_UNLOCK_FAILED`, `VAULT_LOCKED` | Backend (desbloqueo) y extensión (bloqueo) |
| `ITEM_CREATED`, `ITEM_UPDATED`, `ITEM_DELETED` | Backend |
| `ITEM_REVEALED`, `ITEM_COPIED`, `ITEM_AUTOFILLED` | Extensión (reportado por el cliente) |
| `VAULT_EXPORTED`, `VAULT_IMPORTED` | Extensión |
| `SHARE_LINK_CREATED`, `SHARE_LINK_VIEWED`, `SHARE_LINK_REVOKED` | Backend |
| `TEAM_MEMBER_ADDED`, `TEAM_MEMBER_REMOVED`, `TEAM_ROLE_CHANGED`, `TEAM_KEY_ROTATED` | Backend |
| `POLICY_CHANGED`, `KEYRING_ROTATED`, `RECOVERY_USED` | Backend |

Con descifrado en el dispositivo, el servidor no puede saber por sí solo qué registro se mostró en pantalla. Por eso `ITEM_REVEALED`, `ITEM_COPIED` e `ITEM_AUTOFILLED` los reporta la extensión, firmados con la clave del dispositivo. El informe lo indica como "reportado por el cliente".

### Campos

`eventId`, `type`, `occurredAt` (UTC), `actor` (nombre Zelf), `domain`, `teamId`, `itemId` (opaco), `deviceId` (hash), `appVersion`, `result`, `prevHash`, `hash`.

**Nunca se registran:** contraseñas, notas, secretos zOTP, números de tarjeta, sitios o usuarios en claro, imágenes faciales, contraseñas maestras, claves ni tokens.

### Almacenamiento y evidencia de manipulación

- Colección de solo inserción en el backend v4 (`vault_audit_events`). La API no expone actualización ni borrado.
- Cadena de hashes: `hash = SHA-256(prevHash ‖ evento canónico)` por dominio.
- Cada día se calcula una raíz Merkle de los eventos del día y se fija en IPFS. Opcionalmente se ancla en una red pública.
- El dashboard verifica la cadena al exportar y avisa con `AUDIT_CHAIN_BROKEN` si encuentra un hueco.

### Retención y exportación

- Retención propuesta: 13 meses en línea por defecto, configurable por licencia, con un mínimo de 12 meses.
- Exportación para administradores desde el dashboard en CSV y JSON, con filtros por fecha, usuario, equipo y evento, junto con la prueba de la cadena.
- Las exportaciones generan a su vez un evento `AUDIT_EXPORTED`.

## 4. Bóvedas de equipo, roles y baja

Refs ZelfOfficial/zelf-extension#155

### Claves de equipo

- Cada usuario tiene un par de claves X25519 generado en el dispositivo. La clave privada se guarda envuelta con `VK`. La clave pública se publica firmada por su Zelf ID.
- Cada bóveda de equipo tiene una clave `TK` (AES-256). Los registros del equipo se cifran con `TK`.
- `TK` se envuelve para cada miembro con HPKE (RFC 9180, X25519 + HKDF-SHA256 + AES-256-GCM).
- Una clave de recuperación de la organización (en manos de los dueños) también envuelve cada `TK`, para que la empresa no pierda acceso si un empleado se va.

### Roles

| Rol | Puede |
| --- | --- |
| `owner` | Todo, incluida la política de la licencia, la clave de recuperación de la organización y borrar el equipo |
| `admin` | Agregar y quitar miembros, cambiar roles (excepto `owner`), rotar `TK`, ver y exportar auditoría |
| `member` | Leer y escribir registros del equipo |
| `viewer` | Solo leer y autocompletar (propuesto, opcional) |

El backend v4 aplica los roles para escrituras, membresía y descarga de `TK` envuelta. El cifrado garantiza que nadie fuera del equipo pueda leer.

### Compartir dentro del equipo

- Mover o copiar un registro personal a una bóveda de equipo: el dispositivo lo descifra con `VK` y lo vuelve a cifrar con `TK`.
- Compartir con una persona del equipo: se envuelve una clave de registro hacia su clave pública.
- El enlace de un solo uso actual (AES-GCM con la clave en el fragmento de la URL) se mantiene para compartir con personas externas, limitado por la política de la licencia.

### Baja de un empleado y revocación forzada

1. Un administrador quita al miembro desde el dashboard o la extensión.
2. El backend borra de inmediato las copias de `TK` envueltas para esa persona, invalida sus sesiones y deja de entregarle registros del equipo. Se registra `TEAM_MEMBER_REMOVED`.
3. El dispositivo de un administrador genera `TK'`, vuelve a cifrar los registros del equipo y envuelve `TK'` para los miembros restantes. Se registra `TEAM_KEY_ROTATED`. Si la bóveda es grande, la rotación puede ser progresiva: los registros nuevos usan `TK'` desde el primer momento.
4. El dashboard genera una lista de **credenciales a cambiar** en los servicios de origen.

Límite honesto: ningún gestor de contraseñas puede hacer que una persona olvide una contraseña que ya vio, copió o guardó en otro lugar. La rotación de `TK` impide que el exempleado lea registros nuevos o cambiados, pero la única revocación real de una contraseña conocida es cambiarla en el servicio. Por eso el paso 4 es parte obligatoria del proceso de baja.

## 5. Política de licencia y bloqueo automático

Campos propuestos en la licencia o el dominio (`zelfKeysPolicy`), editables por `owner` y `admin` desde el dashboard:

| Campo | Valor por defecto propuesto | Efecto |
| --- | --- | --- |
| `requireFacePassword` | `true` para dominios de empresa | Los registros de empresa exigen rostro + contraseña maestra (o rostro + passkey si se aprueba la opción B) |
| `allowFaceOnly` | `false` | Rechaza registros solo con rostro con `POLICY_FACE_ONLY_NOT_ALLOWED` |
| `autoLockMinutes` | `15` (rango 1 a 60) | La extensión borra `VK` y `TK` de memoria tras ese tiempo de inactividad, y también al cerrar el navegador |
| `lockOnSystemIdle` | `true` | Bloquea cuando el sistema queda inactivo o se bloquea la pantalla |
| `allowPersonalExport` | `false` | Bloquea la exportación de registros de empresa con `POLICY_EXPORT_NOT_ALLOWED` |
| `shareLinkMaxExpirySeconds` | `86400` | Limita los enlaces de un solo uso |
| `minMasterPasswordScore` | `3` (escala 0 a 4) | Exige una contraseña maestra robusta |

La extensión aplica la política al desbloquear y el backend la vuelve a validar en cada escritura. Un registro que no cumpla responde `POLICY_FACE_PASSWORD_REQUIRED`.

La ventana de 10 minutos de la verificación biométrica para firmar transacciones no aplica a la bóveda. La bóveda usa su propio `autoLockMinutes`.

## 6. Algoritmos, respaldo y retención

### Algoritmos que publica Zelf

| Uso | Algoritmo y parámetros |
| --- | --- |
| Cifrado de registros, cabeceras y llavero | AES-256-GCM, IV de 96 bits aleatorio, etiqueta de 128 bits (WebCrypto) |
| Derivación desde la contraseña maestra | Argon2id, `m = 64 MiB`, `t = 3`, `p = 1`, sal aleatoria de 16 bytes, salida de 32 bytes. Los parámetros se guardan en el llavero para poder subirlos con el tiempo |
| Alternativa para dispositivos limitados | PBKDF2-HMAC-SHA256 con 600.000 iteraciones (solo si Argon2id no está disponible; se marca en el llavero) |
| Combinación de factores y subclaves | HKDF-SHA256 con etiquetas `info` por uso |
| Índices | HMAC-SHA256 |
| Claves de equipo | HPKE (RFC 9180): X25519, HKDF-SHA256, AES-256-GCM |
| Transporte del rostro y de `F` | OpenPGP (curve25519) hacia claves efímeras |
| Generación aleatoria | `crypto.getRandomValues` (CSPRNG del sistema) |

El factor facial lo verifica el **motor autoalojado de Zelf**. Su funcionamiento interno es propietario y esta página no lo describe. Para esta propuesta solo importa su contrato: guarda `F` dentro de un ZelfProof y lo libera tras una verificación facial en vivo exitosa.

### Respaldo

- Textos cifrados y llaveros: fijados en IPFS y replicados en Walrus, más la base de datos del backend con respaldos diarios cifrados.
- Como todo está cifrado en el dispositivo, los respaldos no exponen contenido aunque se filtren.
- Pruebas de restauración trimestrales documentadas como evidencia.

### Retención

- Registros borrados: quedan como "eliminados" 30 días para poder deshacer y luego se retiran los pines.
- Llaveros de cuentas cerradas: se borran 30 días después del cierre.
- Auditoría: según la sección 3.
- Enlaces de un solo uso: se borran al vencer o al agotar sus vistas.

## 7. Importación desde Keeper

La extensión ya importa desde LastPass, Bitwarden, 1Password, Chrome, Apple, KeePassXC y CSV genérico. Se agrega Keeper con ambos formatos de exportación:

- **CSV de Keeper:** sin fila de encabezado. Siete columnas fijas por posición (`Folder`, `Title`, `Login`, `Password`, `Website Address`, `Notes`, `Shared Folder`) y luego pares de nombre y valor de campos personalizados. Las subcarpetas usan `\`.
- **JSON de Keeper:** objeto con `shared_folders` y `records`. Cada registro trae `title`, `login`, `password`, `login_url`, `notes`, `custom_fields` y `folders` (con `folder` y `shared_folder`).

Mapeo propuesto:

- `$oneTimeCode` (URI `otpauth://`) se convierte en un zOTP.
- Las carpetas compartidas de Keeper se proponen como bóvedas de equipo, con confirmación del administrador.
- Los campos personalizados restantes van a las notas cifradas.
- El archivo se lee y se cifra en el dispositivo. Nunca se sube.
- Errores: `IMPORT_FORMAT_UNSUPPORTED`, `IMPORT_FILE_TOO_LARGE`.

Los errores conocidos de migración y 2FA (ZelfOfficial/zelf-extension#209, #213 y #217) se corrigen por separado en el código.

## Plan de despliegue por fases

| Fase | Contenido | Tamaño aproximado | Repositorios |
| --- | --- | --- | --- |
| 0 | Endurecimiento previo: revisión de logs y mensajes de error de las rutas de Zelf Keys, lista blanca estricta de campos | S | Backend v4 |
| 1 | Llavero, desbloqueo, cifrado `v: 5` en el dispositivo y cabecera cifrada (secciones 1 y 2) | L | Extensión, backend v4 |
| 2 | Migración al revelar y migración opcional en lote | M | Extensión, backend v4 |
| 3 | Política de licencia y bloqueo automático (sección 5) | M | Backend v4, dashboard, extensión |
| 4 | Registro de auditoría con cadena de hashes y exportación (sección 3) | M | Backend v4, extensión, dashboard |
| 5 | Bóvedas de equipo, roles, baja y rotación (sección 4) | L | Extensión, backend v4, dashboard |
| 6 | Importación desde Keeper (sección 7) | S | Extensión |
| 7 | Rostro retransmitido sin abrir hacia el motor | M | Motor autoalojado, backend v4, extensión |
| 8 | Fin de escrituras por el camino antiguo | S | Backend v4 |

La fase 6 se puede adelantar en paralelo, pero conviene después de la fase 1 para que lo importado ya quede con conocimiento cero.

## Riesgos que se mantienen

- **Actualización maliciosa de la extensión o de sus dependencias:** el código que corre en el dispositivo podría filtrar secretos antes de cifrarlos. Mitigación: revisión obligatoria de PR, compilaciones reproducibles, publicación protegida con 2FA en las tiendas y fijación de dependencias.
- **Actualización maliciosa del servidor:** no permite descifrar lo guardado, pero podría intentar servir claves públicas falsas. Mitigación: claves de equipo firmadas por Zelf ID y clave del motor fijada en la extensión.
- **Página de destino de los enlaces compartidos:** la sirve la web de Zelf y debe tratarse con el mismo cuidado que la extensión.
- **Dispositivo comprometido:** malware, portapapeles y autocompletado en páginas falsas quedan fuera del alcance de cualquier gestor de contraseñas.
- **Motor facial:** ve la imagen del rostro y `F` durante el desbloqueo. Para registros de empresa la contraseña maestra (o la passkey) sigue siendo necesaria.
- **Adivinación fuera de línea:** contraseñas maestras débiles contra una copia filtrada del llavero. Mitigación: Argon2id y `minMasterPasswordScore`.
- **Metadatos residuales:** tipo, tamaño, fechas y cantidad de registros.

## Códigos de error nuevos

`ZK_PLAINTEXT_REJECTED`, `ZK_LEGACY_WRITE_DISABLED`, `KEYRING_NOT_FOUND`, `KEYRING_ALREADY_EXISTS`, `KEYRING_VERSION_CONFLICT`, `UNLOCK_FACE_REQUIRED`, `POLICY_FACE_PASSWORD_REQUIRED`, `POLICY_FACE_ONLY_NOT_ALLOWED`, `POLICY_EXPORT_NOT_ALLOWED`, `TEAM_NOT_FOUND`, `TEAM_MEMBER_NOT_FOUND`, `TEAM_ROLE_FORBIDDEN`, `TEAM_KEY_ROTATION_REQUIRED`, `AUDIT_CHAIN_BROKEN`, `IMPORT_FORMAT_UNSUPPORTED`, `IMPORT_FILE_TOO_LARGE`.

## Decisiones pendientes

1. Registros solo con rostro: opción A (prohibir en empresa), B (rostro + passkey) o C (asistido por servidor, sin conocimiento cero).
2. Parámetros de Argon2id y si se permite PBKDF2 como alternativa.
3. Código de recuperación personal: obligatorio u opcional, y cómo se presenta.
4. Clave de recuperación de la organización: quién la custodia y cómo (dueños, división en partes).
5. Alcance del cifrado de metadatos y si `ownerIndex` se calcula con una clave del servidor.
6. Migración: solo al revelar, en lote opcional o forzada con fecha límite, y cuándo se cierran las escrituras antiguas.
7. Retención de auditoría (13 meses por defecto) y si se ancla en una red pública además de IPFS.
8. Valores por defecto de la política (`autoLockMinutes`, exportación, enlaces externos).
9. Si se agrega el rol `viewer`.
10. Si se pide al equipo del motor la entrada de rostro cifrado (fase 7) y con qué prioridad.
11. Cómo se cobra Zelf Keys para equipos frente a los límites actuales del plan gratuito.
