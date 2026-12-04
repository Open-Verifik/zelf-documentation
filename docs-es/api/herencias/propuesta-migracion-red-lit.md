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

QA empieza cuando estas preguntas tengan respuesta. La forma de la respuesta de la bandera, arriba, es el contrato que hay que congelar primero.

1. **¿Qué red trae el build de la tienda?** `dev` deja fijos Lit `nagaDev`, cadena `fuji`, chain id `43113` y `LEGACY_DEMO_MODE = true`. Hay que confirmar el binario de producción y `LEGACY_AVALANCHE_RPC_URL` / `LEGACY_VAULT_REGISTRY_ADDRESS` antes de inventariar el registro equivocado.
2. **Paridad con iOS.** El error de init del WebView nombra un ajuste de build de iOS `LIT_AUTH_PRIVATE_KEY`. El árbol `development` de `zelf-ios-offline` no tiene `tools/webview-bundle/src/lit-manager.js`. Hay que confirmar que el bundle de herencias de iOS coincide con Android antes de escribir una sola compuerta.
3. **Números del inventario.** Cuántos vaults hay, cuántos tienen `isClaimable == true`, cuántos testadores todavía pueden abrir su Zelf ID. Eso decide si el paso 4 de la recuperación es un trabajo real o un conjunto vacío.
4. **Autenticación del testamento.** ¿El ZelfProof en `ipfsCid` exige la contraseña de la herencia además del rostro del heredero? El documento técnico describe solo el rostro. El cliente también reparte una contraseña. Los fixtures de QA necesitan la regla real.
5. **Almacenes de partes en claro.** ¿Producción tiene `collected_shares.json` o un equivalente? Si sí, se trata como material secreto y entra en la recuperación. Si no, se anota así en las notas de QA.
6. **Cierre de Naga.** ¿Algún endpoint todavía descifra un vault reclamable con la condición actual? El trabajo de recuperación corre solo si la respuesta es sí. No hay un plan B que ignore `isClaimable`.
7. **Reparto del abogado.** ¿Alcanza una comprobación de `isClaimable` en el servidor (opción A), o el criterio legal exige la opción B antes de migrar herederos?
8. **Solana Light Protocol.** Confirmar cero vaults de producción en ese demo para que QA no lo mezcle con Lit.
9. **Textos y versión mínima.** Quién firma las cadenas en inglés y en español, y qué versiones de iOS y Android pasan a ser `minimumVersion` cuando exista el build con la compuerta.
10. **Fixture de staging.** Un vault cuyo documento de IPFS sea solo texto cifrado, con `vaultId`, `state` e `isClaimable` conocidos, y sin texto en claro en el archivo del fixture. QA usa ese fixture para mostrar que crear y reclamar devuelven los códigos de arriba y que listar, el latido y cancelar siguen teniendo éxito.
