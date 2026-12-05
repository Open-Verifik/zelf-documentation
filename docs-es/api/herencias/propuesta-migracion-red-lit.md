---
title: "Propuesta: sacar las herencias de Lit"
description: Propuesta de diseño para retirar Lit Protocol (Naga) de las herencias de Zelf, recuperar el texto cifrado existente y bloquear crear y reclamar hasta que exista un reemplazo con rostro y contraseña.
keywords: [herencia, zelf legacy, lit protocol, naga, vault registry, shamir, propuesta de migración]
image: /img/social-card.png
sidebar_label: "Propuesta: dejar Lit"
---

# Propuesta: sacar las herencias de Lit

:::info Propuesta de diseño

Esta página es el diseño de producto e ingeniería. No es una API en producción. La documentación pública hoy describe la herencia solo en el [Documento técnico](/docs-es/empezar/documento-tecnico) (una semilla cifrada con el rostro dentro del Zelf Name). El camino que realmente existe usa Lit Protocol, reparto Shamir, IPFS y un `VaultRegistry` en Avalanche. Esa red de Lit (Naga) ya no opera. Nada en esta propuesta borra un vault, un pin de IPFS ni una fila de correo.

Revisado contra `ZelfOfficial/zelf-online-version` rama `v3` (`Repositories/VaultLegacy`) y el WebView de herencias de Android en la rama `dev` (`tools/webview-bundle`). Ninguna clave privada, clave de API ni credencial va en esta página ni en tickets de QA.

:::

## Problema

Crear una herencia cifra el secreto con Lit antes de escribir el vault. Reclamar una herencia le pide a Lit que descifre ese texto. La red Naga de Lit ya no entrega las partes de descifrado, así que esas dos acciones fallan. El registro del vault, el CID del testamento y los pins del texto cifrado se pueden seguir leyendo.

El reemplazo debe alinearse con el resto de Zelf: el rostro del heredero más una contraseña, con la misma regla de "solo cuando el vault es reclamable" que hoy impone la condición de control de acceso de Lit. Hasta que ese reemplazo esté implementado y pase QA, las versiones nuevas de la app bloquean crear y reclamar y dejan todos los registros en su sitio.

## Uso actual de Lit

Lit corre en el bundle del WebView oculto (`LitManager` en `tools/webview-bundle/src/lit-manager.js`), no en el proceso de Koa. `Repositories/VaultLegacy/modules/vault-legacy.module.js` lo dice de forma explícita. El servidor guarda y retransmite. El WebView cifra y descifra.

### Qué se cifra

El secreto depende del flujo en `LegacyTestatorViewModel.createVault`:

| Flujo | Secreto que se reparte | Shamir |
|---|---|---|
| Un beneficiario | La contraseña de la herencia creada al armar el testamento (el cliente la describe como una contraseña de 128 bits) | 2 de 2: una parte para el beneficiario ("party") y una para el abogado |
| Varios beneficiarios | La mnemónica del testador, y después cada una de esas partes | Nivel 1: reparte la mnemónica en N partes con umbral K. Nivel 2: cada una de esas partes se reparte 2 de 2 (party + abogado) |

Las partes usan Shamir sobre el primo del campo secp256k1. Una parte es la cadena `x:hex(y)`. Combinar es local (`shamir.js` / `ShamirSecretSharing`) y no llama a Lit.

### Cómo Lit envuelve una parte

`LitManager` usa `@lit-protocol/lit-client` v8 y **deja fijos** la red de Lit `nagaDev` y la cadena EVM `fuji`.

El cifrado llama a `litClient.encrypt` con una condición de contrato EVM:

| Campo | Valor en el WebView actual |
|---|---|
| Contrato | `VAULT_REGISTRY_ADDRESS` (el proxy de Fuji con el que está armado el cliente `dev`) |
| Función | `isClaimable(bytes32 vaultId) returns (bool)` |
| Prueba | el valor de retorno es `true` |
| Cadena | `fuji` |

Lit devuelve `ciphertext` y `dataToEncryptHash`. Esos dos campos, más `shareName`, `vaultId` y una marca de tiempo, son el JSON de IPFS. El WebView cifra después el manifiesto de esos CID con la **misma** condición y sube también ese texto cifrado exterior. En cadena:

| Campo del vault | Contenido |
|---|---|
| `ipfsCid` | CID del testamento (`legacywillCID`). Este objeto es el testamento Zelf / ZelfProof. Lit no lo envuelve. |
| `ipfsCidValidator` | CID del manifiesto cifrado con Lit |

Un reclamo hace tres descifrados con Lit: el manifiesto, la parte del beneficiario y la parte del abogado. Shamir reconstruye entonces la contraseña (un beneficiario) o la parte de la mnemónica (varios beneficiarios).

### Qué no es Lit en este flujo

Las Programmable Key Pairs (PKP) no forman parte de este flujo. No hay mint de PKP, ni firma con PKP, ni Lit Action en el bundle de herencias.

Quien firma la sesión de Lit es una billetera distinta de la app (`LIT_AUTH_PRIVATE_KEY` en iOS, `lit_auth_private_key` en el build de Android). Al descifrar, el WebView arma una clave de sesión Ed25519 efímera y un mensaje SIWE (`domain: localhost`, `chainId: 1`, declaración `Lit Protocol Decryption for vault <vaultId>`) con la capacidad `AccessControlConditionDecryption` sobre el recurso `*`. Esa firma SIWE es el `authSig` de Lit. El valor de esa clave se queda en la configuración del build. No se copia a docs, logs ni tickets.

El `authSig` del beneficiario es otro objeto. El WebView lo comprueba en local con EIP-191 (`ethers.verifyMessage`) y con `isBeneficiary` en el registro **antes** de llamar a Lit. La condición de Lit no mira al beneficiario. Solo mira `isClaimable`.

### Dónde el servidor usa `authSig`

`POST {{ZELF_PUBLIC_API_ORIGIN}}/api/vault-legacy/sessions` con `{ identifier }` devuelve un JWT de 24 horas (`type: vault-legacy`). Las llamadas siguientes envían `Authorization: Bearer`.

Las escrituras en cadena van por el relayer. El servidor recupera un firmante EIP-191 y exige que el mensaje firmado empiece con un prefijo fijo:

| Acción | Prefijo del mensaje firmado |
|---|---|
| Crear vault | `ZelfLegacy create-vault <vaultId> <firstBeneficiary>` |
| Registrar correos | `ZelfLegacy register-emails <vaultId>` |
| Latido | `ZelfLegacy update-heartbeat <vaultId>` |
| Cancelar | `ZelfLegacy cancel-vault <vaultId>` |
| Cambiar abogado | `ZelfLegacy change-lawyer <vaultId> <newLawyer>` |
| Confirmar fallecimiento | `ZelfLegacy confirm-death <vaultId>` |
| Aceptar vault | `ZelfLegacy accept-vault <vaultId>` |
| Rechazar vault | `ZelfLegacy reject-vault <vaultId>` |
| Ejecutar vault | `ZelfLegacy execute-vault <vaultId>` |

El cliente de Android agrega un nonce en milisegundos después del prefijo. La comprobación del servidor es `startsWith`, así que el nonce sigue coincidiendo. Un desajuste responde **403** `VAULT_OWNER_MISMATCH` al registrar correos. Otras firmas inválidas responden **401**.

El relay (`/api/vault-legacy/relay/*`) es lo que llama el WebView para subir a IPFS, enviar la transacción ya armada, registrar correos y recoger partes. Las subidas a IPFS pasan por el servidor para que las credenciales de Pinata no viajen en el dispositivo. La lectura de un CID usa el gateway de Pinata.

### Cadena y registros que no dependen de Lit

`VaultRegistry` en Avalanche C-Chain (el cliente `dev` apunta a Fuji, chain id `43113`) guarda owner, beneficiarios, abogado, umbral, intervalo de latido, `lastPing`, `createdAt`, `activationDate`, los dos CID, `state` (`uint8`) y `executedCount`. El cliente trata el estado `4` como ejecutado. `isClaimable(vaultId)` es la vista que llama Lit. La acción del abogado `confirmDeath` es la que el cliente usa para pasar un vault a la condición reclamable después de la ventana de latido.

Mongo `VaultLegacy` guarda `vaultId`, correo del testador, correo del abogado, correos de beneficiarios, tag names de beneficiarios, `ownerAddress` y qué correos de aviso ya se enviaron. No guarda el secreto, el texto cifrado ni una clave de Lit.

Un esfuerzo aparte usa **Solana Light Protocol** (compresión ZK) en `Open-Verifik/zelf-legacy-backend` y la bandera del cliente `USE_LIGHT_PROTOCOL`. Eso no es Lit Protocol. El selector de cadena de herencias en `dev` es Avalanche. QA debe confirmar que Light Protocol no tiene vaults de producción y dejarlo fuera de esta migración.

## Impacto del retiro

| Sigue funcionando | Se rompe |
|---|---|
| Leer un vault, listar vaults de owner / beneficiario / abogado, estado de ejecución | `encryptShares` y `decryptShare` |
| Latido, cancelar, aceptar / rechazar del abogado, `confirmDeath`, `executeVault` (relayer + EIP-191). No llaman a Lit | Crear, porque crear cifra las partes antes de escribir en cadena |
| Registro de correos y estado de avisos | Reclamar, porque reclamar descifra el manifiesto y las dos partes, y luego las combina |
| Los objetos de IPFS siguen pineados (`ciphertext`, `dataToEncryptHash`) | Cualquier secreto que solo exista dentro de ese texto cifrado |
| El descifrado del Zelf ID del testador con rostro y contraseña. Ese camino no usa Lit | El auto-accept de demo. Esas rutas ya responden **410** `LEGACY_DEMO_REMOVED`, y el cliente `dev` todavía tiene `LEGACY_DEMO_MODE` activo |

### Datos en riesgo

El texto cifrado en IPFS está intacto y no se puede leer. Lit era quien podía soltar la clave simétrica, y solo cuando `isClaimable(vaultId)` ya era verdadero. Los vaults que no son reclamables nunca se pudieron descifrar con la condición publicada, tampoco mientras Naga estaba arriba.

- **Un beneficiario.** El valor dentro de Lit es la contraseña de la herencia. El testamento en `ipfsCid` sigue en IPFS. Abrirlo sigue necesitando el rostro del heredero y, si el ZelfProof se armó con contraseña, esa contraseña.
- **Varios beneficiarios.** El valor dentro de Lit es una parte Shamir de la mnemónica. El testador que todavía puede abrir su Zelf ID tiene la mnemónica en ese ZelfProof. Los herederos no.
- **Los correos y el registro on-chain** no son el secreto. Son el índice para encontrar cada vault. Se quedan.

No se borran pins, no se borran filas de Mongo y no se pasa un vault a reclamable para poder descifrar. `confirmDeath` cambia el estado legal de la herencia.

## Camino de recuperación

Zelf no tiene una copia de la clave de Lit. La recuperación es "volver a envolver desde un secreto que el testador todavía tiene" para todo vault que no sea ya reclamable. Un descifrado residual en Naga solo es candidato para vaults que ya son reclamables.

1. **Congelar lo destructivo.** Sin unpin, sin borrar vaults, sin borrar filas de correo, sin un script que pise `ipfsCid` o `ipfsCidValidator`.
2. **Inventario desde la cadena**, una fila por vault: `vaultId`, `state`, `isClaimable`, `ipfsCid`, `ipfsCidValidator`, owner, beneficiarios, abogado, `lastPing`. Confirmar que cada CID resuelve y que el JSON sigue teniendo `ciphertext` y `dataToEncryptHash`. Guardar el inventario donde se permiten secretos. No pegar texto en claro de una parte en este doc, en un ticket ni en un chat.
3. **El testador todavía tiene su Zelf ID.** Lo abre con rostro y contraseña, fuera de Lit. Después crea una herencia nueva con el esquema de [Recomendación](#recomendacion). El texto cifrado viejo sigue pineado hasta que el registro nuevo se haya leído de vuelta con éxito. Este es el camino para todo vault que no es reclamable, que es la condición de Lit que está publicada.
4. **El vault ya es reclamable.** Si algún endpoint de Naga todavía evalúa la misma condición `isClaimable`, corre un trabajo de una sola vez que descifra ese vault y lo vuelve a cifrar de inmediato con el esquema nuevo, y comprueba que el texto cifrado nuevo abre. Si Naga no responde, las partes se quedan como texto cifrado. No se asume que Lit guardó un depósito que ignora las condiciones de acceso.
5. **Partes en claro que ya tenemos.** Combinar Shamir sigue corriendo en local cuando las dos partes están en claro. El endpoint de relay `collect-share` guarda lo que envía el cliente (`partyShare`, `lawyerShare`) en memoria del proceso, y el módulo también puede persistir `data/collected_shares.json`. Hay que inventariar esos almacenes en producción. Un hallazgo es un secreto: se mueve al cifrado nuevo y después se borra la copia en claro. Si no hay hallazgo, no hay una segunda copia en el servidor.
6. **Herederos sin testador y con Lit apagado.** El CID del testamento permanece. La contraseña o la parte de la mnemónica dentro de Lit no vuelve. Soporte atiende esos vaults uno por uno después del inventario, usando el Zelf ID del testador cuando el testador todavía puede abrirlo.

La prueba de éxito del trabajo es un descifrado del registro **nuevo** con el rostro y la contraseña del heredero en staging, y con `isClaimable` todavía exigido. Hacer coincidir el texto viejo en claro dentro de un log es un trabajo fallido.

## Opciones de migración

| Opción | Cómo funciona | Contrapartida |
|---|---|---|
| **A. Rostro + contraseña, en el servidor, igual que Zelf ID** | El secreto del testamento es un ZelfProof (o una clave envuelta por un [certificado facial](/docs/api/face-certificates/overview)) para el rostro del heredero y una contraseña. El `POST` de descifrado lee el registro y corre solo cuando `isClaimable` es verdadero, y luego exige la prueba de vida y la contraseña. | Coincide con el documento técnico y con el resto de Zelf. Zelf opera la compuerta de descifrado como antes lo hacía la condición de Lit. La captura del rostro en el alta ya existe en el flujo del testamento. |
| **B. Mantener Shamir 2 de 2 y cifrar cada parte hacia un certificado facial** | La parte del beneficiario se cifra hacia el certificado del heredero. La parte del abogado se cifra hacia el certificado del abogado, purpose id = id del vault. La API suelta la parte del abogado solo cuando el vault es reclamable. | Mantiene un reparto criptográfico entre heredero y abogado. Dos certificados, dos purpose id y una API de liberación. Sigue habiendo una compuerta en el servidor para la parte del abogado, salvo que el abogado descifre solo en su dispositivo y la parte no vuelva a Zelf. |
| **C. Otra red descentralizada** | Reemplazar Naga por otra red MPC o de umbral y conservar la condición `isClaimable`. | El mismo modo de fallo de este incidente: la red puede apagarse y llevarse el camino de liberación de la clave. SDK nuevo, condición de cadena nueva, otra migración después. |

### Recomendación {#recomendacion}

**Opción A** para el primer reemplazo. El documento técnico ya dice que el rostro del heredero abre la herencia. El descifrado de ZelfProof y los certificados faciales son las primitivas que ya existen, en `{{ZELF_PUBLIC_API_ORIGIN}}` para la sesión y el proxy de certificados faciales, y en `https://v4.zelf.world` para Zelf ID. La regla de reclamable pasa a la API para que una comprobación de rostro no abra un vault antes de tiempo:

1. El heredero (o el abogado, para acciones solo del abogado) crea una sesión de vault-legacy.
2. La API lee `isClaimable(vaultId)`. Si es falso, responde **403** `INHERITANCE_NOT_CLAIMABLE` y no corre la prueba de vida.
3. La API corre la misma prueba de vida y la misma contraseña que usa Zelf ID, contra la prueba del heredero.
4. La respuesta es el secreto del testamento para esa solicitud. El servidor no escribe el texto en claro en Mongo, en logs ni en el almacén de partes.

La opción B es el seguimiento si el criterio legal exige que la parte del abogado no esté en Zelf hasta que el propio rostro del abogado la descifre. La opción C queda fuera del camino recomendado.

**Decisión (2026-12-05): opción A.** El heredero abre una herencia con rostro y contraseña. La API revisa primero `isClaimable` en la cadena y solo después corre liveness y la verificación de la contraseña. Ver la [pregunta 4](#preguntas-abiertas-antes-de-qa) para la regla que aplica hoy el código distribuido.

El texto cifrado nuevo debe llevar un campo `scheme` (`lit-naga-v1` para los blobs actuales, `face-password-v1` para el reemplazo) para que quien lee sepa qué descifrado usar. Los `ipfsCidValidator` viejos se quedan intactos hasta que el CID nuevo esté verificado.

## Plan interino

Las versiones nuevas de la app bloquean **crear** y **reclamar**. Conservan todos los registros. La compuerta es una bandera del servidor, no una migración de datos.

### Bandera

| Nombre | Valor por defecto mientras Lit está retirado | Significado |
|---|---|---|
| `INHERITANCES_ENABLED` | `false` | Crear y reclamar se aceptan solo cuando esto es `true`. Las lecturas, el latido, cancelar y aceptar / rechazar del abogado la ignoran. |

Lectura propuesta, sin autenticación, para que la app decida antes de una sesión:

```
GET {{ZELF_PUBLIC_API_ORIGIN}}/api/vault-legacy/status
```

```json
{
  "inheritancesEnabled": false,
  "createEnabled": false,
  "claimEnabled": false
}
```

`createEnabled` y `claimEnabled` siguen a `INHERITANCES_ENABLED` en este interino. Son campos separados para que una versión posterior pueda volver a encender crear antes que reclamar, o al revés, sin otro build del cliente.

### Qué rechaza el servidor

Con la bandera en falso:

| Llamada | HTTP | `code` |
|---|---|---|
| Crear vault (`POST /api/vault-legacy/avalanche/create-vault` y el create del WebView que termina ahí) | 403 | `INHERITANCES_CREATE_DISABLED` |
| Reclamar (el cliente no debe llamar a Lit; si se agrega una ruta de reclamo, o si el descifrado del WebView pasa por el servidor) | 403 | `INHERITANCES_CLAIM_DISABLED` |

```json
{
  "code": "INHERITANCES_CREATE_DISABLED",
  "error": "INHERITANCES_CREATE_DISABLED"
}
```

```json
{
  "code": "INHERITANCES_CLAIM_DISABLED",
  "error": "INHERITANCES_CLAIM_DISABLED"
}
```

Los códigos quedan en `UPPER_SNAKE`, igual que `LEGACY_DEMO_REMOVED`, `VAULT_OWNER_MISMATCH` y `TX_WAIT_TIMEOUT`.

Estas llamadas siguen disponibles con la bandera en falso:

- `GET` de vault, vaults del owner, vaults del beneficiario, vaults del abogado, estado de ejecución, manifiesto por CID (solo texto cifrado)
- Latido, cancelar, aceptar del abogado, rechazar del abogado
- Registro de correos de un vault que ya existe
- Las rutas demo retiradas, que siguen respondiendo **410** `LEGACY_DEMO_REMOVED`

`confirmDeath` y `executeVault` siguen disponibles para registros que ya están en ese proceso. No devuelven el secreto. Reclamar, el paso que descifraría, sigue apagado.

### Qué muestra la app

Al entrar a Herencias, la app llama al endpoint de estado.

- **Crear** y **Reclamar** quedan deshabilitados. La pantalla sigue listando las herencias existentes (nombre, rol, estado, fechas).
- Texto en inglés: "Inheritances are paused while we replace a retired network. Your record is still here. Nothing was deleted."
- Texto en español: "Las herencias están en pausa mientras reemplazamos una red que ya no opera. Tu registro sigue aquí. No se borró nada."
- La pantalla no ofrece borrar, reintentar contra Lit ni una acción de "recuperar ahora".
- Los builds que todavía contienen las llamadas Lit del WebView reciben una actualización obligatoria por la política existente de [versión de la app](/docs/api/app-version) (`forceUpdate` cuando `current` está por debajo de `minimumVersion`). La bandera gobierna el binario nuevo. La versión mínima gobierna el binario viejo, para que la gente no vea un error crudo de conexión a Lit.

El latido y cancelar siguen en la UI del testador, con el mismo texto de que el registro se conserva. Cancelar un vault es una acción explícita del testador y queda fuera de la pausa. La pausa en sí no cancela nada.

## Preguntas abiertas antes de QA

QA empieza cuando se responda la pregunta 9. La forma de la respuesta de la bandera, arriba, es el contrato que hay que congelar primero. Estado al 2026-12-05: las preguntas 1 a 8 y la 10 están respondidas abajo con revisiones de solo lectura de producción, del registro y de las fuentes de las apps. La pregunta 7 está decidida.

| # | Tema | Estado |
|---|---|---|
| 1 | Red del build de la tienda | Respondida |
| 2 | Paridad con iOS | Respondida |
| 3 | Números del inventario | Respondida (el trabajo de recuperación es pequeño) |
| 4 | Autenticación del testamento | Respondida, regla decidida |
| 5 | Almacenes de partes en claro | Respondida (vacío) |
| 6 | Cierre de Naga | Respondida (no hay ruta de descifrado) |
| 7 | Reparto del abogado | **Decidida: opción A** |
| 8 | Solana Light Protocol | Respondida |
| 9 | Textos y versión mínima | **Abierta** |
| 10 | Fixture de staging | Especificación propuesta |

1. **¿Qué red trae el build de la tienda?** Respondida. Avalanche Fuji (testnet), chain id `43113`, proxy del registro `0x9D262070DbEc668B74eE328397F7A217569C69E1`, en los tres lugares que importan:
   - API de producción: `LEGACY_VAULT_REGISTRY_ADDRESS` es esa dirección y `LEGACY_AVALANCHE_RPC_URL` es el RPC público de Fuji (`https://api.avax-test.network/ext/bc/C/rpc`).
   - Android, rama `v4` (última línea de releases): `INHERITANCE_BLOCKCHAIN = AVALANCHE`, el mismo RPC, chain id `43113` y la misma dirección del registro.
   - iOS, rama `v4`: los mismos valores por defecto (`inheritanceAvalancheRPCURL`, `vaultRegistryAddress`); los ajustes de build del registro y del RPC no están definidos en el archivo del proyecto, así que aplican los valores por defecto.

   `LEGACY_DEMO_MODE` es `true` en la API y en ambas apps (`Constants.kt` en Android, `Info.plist` en iOS). Es un dato para QA: la ruta de automatización demo existe en todos los builds. Esta propuesta no lo cambia. Ningún build apunta a un registro en mainnet, así que el inventario de abajo cubre todos los vaults que existen.

2. **Paridad con iOS.** Respondida, con un hueco. Por diseño, iOS no tiene `lit-manager.js` en su repositorio: `Zelf/Resources/InheritanceServer/README.txt` dice que `bundle.js` se compila desde `tools/webview-bundle` del repositorio de Android y se copia (en iOS está en `.gitignore`). El `index.html` de iOS es idéntico byte a byte al de Android. El puente en Swift llama los mismos tres métodos del WebView (`init`, `encryptShares`, `decryptShare`) y pasa por `Info.plist` el mismo ajuste del firmante de sesión de Lit. Por eso una sola compuerta cubre ambas apps. Hueco: el `bundle.js` compilado de iOS no está en el repositorio, así que no se puede comparar su commit desde el código. Antes de publicar el build de iOS con la compuerta, hay que registrar qué commit de `tools/webview-bundle` generó su bundle.

3. **Números del inventario.** Respondida a partir de los eventos `VaultCreated` del registro (80 eventos, 80 vaultIds únicos, todos con `exists == true`) y luego `getVault` e `isClaimable` de cada uno, solo lectura por el RPC público de Fuji. Contrastada con Mongo `VaultLegacy` (solo conteos).

   | Medida | Cantidad |
   |---|---|
   | Vaults en el registro | 80 (creados del 2026-02-20 al 2026-11-23) |
   | `isClaimable == true` | 73 |
   | `isClaimable == false` | 7 |
   | Estado numérico 0 / 1 / 3 / 4 / 5 / 6 | 16 / 20 / 5 / 32 / 2 / 5 |
   | Ejecutados (estado 4, el valor "ejecutado" del cliente) | 32 (`executedCount > 0` en 27 vaults) |
   | Vaults cuyo `ipfsCidValidator` es un CID de IPFS (manifiesto de Lit) | 36 |
   | Vaults con manifiesto, reclamables y no ejecutados (estados 0, 1, 3) | 12 |
   | Vaults con manifiesto ya ejecutados (estado 4) | 20 |
   | Vaults con manifiesto en estados 5 y 6 (`isClaimable == false`) | 4 |
   | Intervalo de heartbeat de 5 minutos o menos | 78 de 80 (los otros 2 son de 90 días) |
   | Filas `VaultLegacy` en Mongo | 24 (5 marcadas demo); 20 coinciden con un vault del registro, 4 no; 60 vaults del registro no tienen fila en Mongo |

   Qué significa para la recuperación:
   - Todos los vaults están en una testnet. Casi todos usan intervalos de heartbeat de prueba y todas las ventanas de heartbeat ya vencieron. `isClaimable` es true en los estados 0, 1, 3 y 4, y false en 5 y 6. La compuerta de la API debe llamar a `isClaimable` ella misma y no deducir la respuesta del `state`.
   - El trabajo del paso 4 es real pero pequeño: 12 vaults tienen manifiesto de Lit, son reclamables y nunca se ejecutaron. Los 20 vaults con manifiesto ya ejecutados pasaron por un reclamo, así que su secreto se liberó antes de que Naga se detuviera. Los otros 44 vaults guardan un nombre u otro valor que no es un CID en `ipfsCidValidator`, así que no hay manifiesto de Lit que recuperar.
   - "Cuántos testadores todavía pueden abrir su Zelf ID" no se puede medir desde el servidor, porque depende de cada dispositivo y de cada rostro. Usar los 12 vaults como lista de soporte. Ninguno de los 12 tiene fila `VaultLegacy` en Mongo, así que el registro de correos no da una vía de contacto. Soporte llegaría a esos testadores dentro de la app o por las direcciones de propietario en la cadena.

4. **Autenticación del testamento.** Respondida y decidida. Lo que exige el código actual, según los flujos de crear y reclamar de Android (el de iOS es equivalente):
   - Con un solo beneficiario, la configuración crea un tag ZNS `legacy_benN_<id>` (el testamento) con el selfie del heredero, con la frase del testador dentro y una **contraseña aleatoria de 16 caracteres** que el heredero nunca ve. Un segundo tag, `legacy_benN_val_<id>`, se crea con el mismo selfie y **sin contraseña**, y solo sirve para verificar la identidad al reclamar.
   - Abrir el testamento exige entonces el rostro del heredero **y** esa contraseña aleatoria. La contraseña solo existe como las partes Shamir 2 de 2 envueltas por Lit. El paso 3 del reclamo (solo rostro, sin contraseña) comprueba la identidad contra el tag validador. Luego la recuperación llama al descifrado de Zelf ID con el rostro más la contraseña recuperada de Lit.
   - En la cadena, `ipfsCid` guarda el nombre del tag ZNS del testamento en la app actual (54 de 80 vaults), no un CID de IPFS. Los vaults antiguos o de prueba usan otros nombres cortos.
   - Con varios beneficiarios no hay un tag de testamento por heredero. El tag validador de cada heredero comprueba su identidad y la frase del testador se reconstruye con las partes Shamir.
   - El "solo el rostro" del documento técnico no coincide con el código que se distribuye.

   **Decisión (opción A):** la regla de aquí en adelante es **rostro + contraseña**. La contraseña del heredero se elige o se genera al configurar y ya no la envuelve Lit.

5. **Almacenes de partes en claro.** Respondida. El archivo `Repositories/VaultLegacy/data/collected_shares.json` existe en producción, se escribió el 2026-11-11 y pesa 3 bytes: un objeto vacío (cero vaults). No está versionado en git. El endpoint `collect-share` del relay guarda su almacén solo en memoria del proceso, y el proceso de la API se reinició después de esa fecha, así que esa memoria ya no existe. No se encontró en el servidor ningún otro archivo con nombre relacionado con partes. Por eso el inventario del paso 5 de la recuperación está vacío. Hay que quitar ambos almacenes cuando salga el nuevo esquema para que nunca vuelvan a recolectarse partes en claro.

6. **Cierre de Naga.** Respondida: no. El anuncio de Lit fija el fin de la red Naga el 2026-03-25 y el cierre total el 2026-04-01. En una comprobación solo de red desde el entorno de build (sin descifrar datos reales), el RPC de la cadena de Lit (`yellowstone-rpc.litprotocol.com`) no respondió, y la misma configuración de `@lit-protocol/lit-client` y `nagaDev` que usa la app falló al conectar en su primera llamada. Ningún endpoint puede descifrar un vault reclamable. Por eso el trabajo del paso 4 no puede correr como "descifrar y volver a cifrar". Para los 12 vaults con manifiesto reclamables el secreto no vuelve de Lit, y la recuperación sigue el paso 3 o el paso 6.

7. **Reparto del abogado.** **Decidida: opción A.** La API primero revisa `isClaimable(vaultId)` en la cadena (403 `INHERITANCE_NOT_CLAIMABLE`, sin correr liveness) y luego corre la verificación de rostro y contraseña. La opción B queda como seguimiento solo si el criterio legal la exige más adelante.

8. **Solana Light Protocol.** Respondida: cero vaults de producción y no se pueden crear desde un build de tienda. Ambas apps seleccionan Avalanche (`INHERITANCE_BLOCKCHAIN = AVALANCHE` en Android, valor por defecto `avalanche` en iOS). Las rutas de código de Light Protocol y Solana no son alcanzables. La v4 de producción no tiene rutas de Light Protocol, ni ajustes de Light Protocol, ni rutas `inheritance/create` o `liveness/update`. El repositorio `zelf-legacy-backend` tuvo su último push el 2026-01-29 y ningún host suyo respondió. Los únicos registros de herencias en Mongo son las 24 filas `VaultLegacy` de arriba. Nota: la bandera `USE_LIGHT_PROTOCOL` sigue en `true` en `Constants.kt` de Android; conviene quitarla junto con la limpieza de Lit para evitar confusión.

9. **Textos y versión mínima.** **Abierta.** Falta la aprobación de las cadenas en inglés y en español de [Qué muestra la app](#qué-muestra-la-app). `minimumVersion` sugerido: los próximos releases de Android e iOS que incluyan el flujo con compuerta, es decir, los builds con el retiro de la llave de Lit (Android #718, iOS #646). Hay que confirmar los números cuando se generen esos builds.

10. **Fixture de staging.** Especificación propuesta. Crearlo solo en staging (una API de staging apuntada a Fuji, con la wallet de pruebas del relayer). No crear vaults en producción.
    - **Cuatro vaults**, uno por caso. Los intervalos de heartbeat cortos abaratan los casos reclamables, porque el registro acepta intervalos de pocos segundos.

      | Fixture | `state` objetivo | `isClaimable` | Propósito |
      |---|---|---|---|
      | F1 | activo, heartbeat vigente (intervalo largo) | false | Reclamar devuelve `INHERITANCE_NOT_CLAIMABLE` y no se llama a liveness |
      | F2 | heartbeat vencido | true | Reclamar funciona con el rostro y la contraseña correctos |
      | F3 | ejecutado (4) | true | Comportamiento de un vault ya ejecutado |
      | F4 | cancelado | false | Comportamiento de un vault cancelado |

    - **Contenido:** cada testamento es un tag ZNS creado en staging con una imagen de rostro de prueba del conjunto de imágenes de QA y una contraseña de QA conocida, guardada en el almacén de secretos de staging. El secreto de adentro es una cadena ficticia fija. El documento de IPFS de cada vault contiene solo texto cifrado y lleva `scheme: face-password-v1`.
    - **Archivo del fixture** (versionado en QA, sin secretos): `vaultId`, `state` esperado, `isClaimable` esperado y el resultado HTTP esperado por llamada. No contiene contraseña, frase, parte, imagen de rostro, correo ni wallet distinta de los vaultIds.
    - **Casos a automatizar:**
      1. Bandera apagada: crear devuelve 403 `INHERITANCES_CREATE_DISABLED`; reclamar devuelve 403 `INHERITANCES_CLAIM_DISABLED`; listar, heartbeat y cancelar siguen funcionando.
      2. Bandera encendida: F1 devuelve 403 `INHERITANCE_NOT_CLAIMABLE` y el servicio de rostro no registra ninguna llamada.
      3. Bandera encendida: F2 con el rostro y la contraseña correctos funciona; el rostro correcto con contraseña equivocada falla; el rostro equivocado con la contraseña correcta falla.
      4. La respuesta no escribe el secreto en Mongo, en logs ni en el almacén de recolección de partes.
