---
title: "Proposal: Move inheritances off Lit"
description: Design proposal for retiring Lit Protocol (Naga) from Zelf inheritances, recovering existing ciphertext, and gating create and claim until a face-and-password replacement is ready.
keywords: [inheritance, zelf legacy, lit protocol, naga, vault registry, shamir, migration proposal]
image: /img/social-card.png
sidebar_label: "Proposal: Leave Lit"
---

# Proposal: Move inheritances off Lit

:::info Design proposal

This page is the product and engineering design. It is not a live API. Public docs today describe inheritance only in the [Lite Paper](/docs/getting-started/lite-paper) (a face-encrypted seed inside the Zelf Name). The path that actually ships uses Lit Protocol, Shamir sharing, IPFS, and an Avalanche `VaultRegistry`. That Lit network (Naga) is retired. Nothing in this proposal deletes a vault, an IPFS pin, or an email row.

Reviewed against `ZelfOfficial/zelf-online-version` branch `v3` (`Repositories/VaultLegacy`) and the Android inheritance WebView on branch `dev` (`tools/webview-bundle`). No private keys, API keys, or credentials belong in this page or in QA tickets.

:::

## Problem

Creating an inheritance encrypts the secret with Lit before the vault is written. Claiming an inheritance asks Lit to decrypt that ciphertext. Lit's Naga network no longer releases decryption shares, so those two actions fail. The vault record, the will document CID, and the ciphertext pins can still be read.

The replacement should match the rest of Zelf: the heir's face plus a password, with the same "only once the vault is claimable" rule the Lit access-control condition enforces today. Until that replacement is implemented and QA'd, new app versions block create and claim and leave every record in place.

## Current Lit usage

Lit runs in the hidden WebView bundle (`LitManager` in `tools/webview-bundle/src/lit-manager.js`), not in the Koa process. `Repositories/VaultLegacy/modules/vault-legacy.module.js` says this explicitly. The server stores and relays. The WebView encrypts and decrypts.

### What gets encrypted

The secret depends on the flow in `LegacyTestatorViewModel.createVault`:

| Flow | Secret that is split | Shamir |
|---|---|---|
| Single beneficiary | The inheritance password from will setup (described in the client as a 128-bit password) | 2-of-2: one share for the beneficiary ("party"), one for the lawyer |
| Several beneficiaries | The testator's mnemonic, then each of those shares | Level 1: split the mnemonic into N shares with threshold K. Level 2: each of those shares is split 2-of-2 (party + lawyer) |

Shares use Shamir over the secp256k1 field prime. A share string is `x:hex(y)`. Combine is local (`shamir.js` / `ShamirSecretSharing`) and does not call Lit.

### How Lit wraps a share

`LitManager` uses `@lit-protocol/lit-client` v8 and **hardcodes** the Lit network `nagaDev` and the EVM chain `fuji`.

Encryption calls `litClient.encrypt` with one EVM contract condition:

| Field | Value in the current WebView |
|---|---|
| Contract | `VAULT_REGISTRY_ADDRESS` (the Fuji proxy the `dev` client is built with) |
| Function | `isClaimable(bytes32 vaultId) returns (bool)` |
| Test | return value equals `true` |
| Chain | `fuji` |

Lit returns `ciphertext` and `dataToEncryptHash`. Those two fields, plus `shareName`, `vaultId`, and a timestamp, are the IPFS JSON document. The WebView then encrypts the manifest of those CIDs with the **same** condition and uploads that outer ciphertext too. On chain:

| Vault field | Contents |
|---|---|
| `ipfsCid` | Will document CID (`legacywillCID`). This object is the Zelf will / ZelfProof. Lit does not wrap it. |
| `ipfsCidValidator` | CID of the Lit-encrypted manifest |

So a claim has three Lit decrypts: the manifest, the party share, the lawyer share. Shamir then rebuilds the password (single beneficiary) or the mnemonic share (multi-party).

### What Lit is not

Programmable Key Pairs (PKPs) are not part of this flow. There is no PKP mint, no PKP signing, and no Lit Action in the inheritance bundle.

Lit's session signer is a separate app wallet (`LIT_AUTH_PRIVATE_KEY` on iOS, `lit_auth_private_key` in the Android build). On decrypt, the WebView builds an ephemeral Ed25519 session key and a SIWE message (`domain: localhost`, `chainId: 1`, statement `Lit Protocol Decryption for vault <vaultId>`) with the capability `AccessControlConditionDecryption` on resource `*`. That SIWE signature is the Lit `authSig`. The value of that key stays in the build config. Do not copy it into docs, logs, or tickets.

The beneficiary's own `authSig` is a different object. The WebView checks it locally with EIP-191 (`ethers.verifyMessage`) and `isBeneficiary` on the registry **before** calling Lit. Lit's condition does not check the beneficiary. It only checks `isClaimable`.

### Where the server uses `authSig`

`POST {{ZELF_PUBLIC_API_ORIGIN}}/api/vault-legacy/sessions` with `{ identifier }` returns a 24-hour JWT (`type: vault-legacy`). Later calls send `Authorization: Bearer`.

Chain writes are relayed. The server recovers an EIP-191 signer and requires the signed message to start with a fixed prefix:

| Action | Signed-message prefix |
|---|---|
| Create vault | `ZelfLegacy create-vault <vaultId> <firstBeneficiary>` |
| Register emails | `ZelfLegacy register-emails <vaultId>` |
| Heartbeat | `ZelfLegacy update-heartbeat <vaultId>` |
| Cancel | `ZelfLegacy cancel-vault <vaultId>` |
| Change lawyer | `ZelfLegacy change-lawyer <vaultId> <newLawyer>` |
| Confirm death | `ZelfLegacy confirm-death <vaultId>` |
| Accept vault | `ZelfLegacy accept-vault <vaultId>` |
| Reject vault | `ZelfLegacy reject-vault <vaultId>` |
| Execute vault | `ZelfLegacy execute-vault <vaultId>` |

The Android client appends a millisecond nonce after the prefix. The server check is `startsWith`, so the nonce still matches. A mismatch returns **403** `VAULT_OWNER_MISMATCH` on email registration. Other bad signatures return **401**.

The relay (`/api/vault-legacy/relay/*`) is what the WebView calls for IPFS upload, sending the pre-built transaction, registering emails, and collecting shares. IPFS uploads go through the server so Pinata credentials stay off the device. Reads of a CID use the Pinata gateway.

### Chain and records that are independent of Lit

`VaultRegistry` on Avalanche C-Chain (the `dev` client points at Fuji, chain id `43113`) stores owner, beneficiaries, lawyer, threshold, heartbeat interval, `lastPing`, `createdAt`, `activationDate`, both CIDs, `state` (`uint8`), and `executedCount`. The client treats state `4` as executed. `isClaimable(vaultId)` is the view Lit calls. The lawyer action `confirmDeath` is what the client uses to move a vault into the claimable condition after the heartbeat window.

Mongo `VaultLegacy` stores `vaultId`, testator email, lawyer email, beneficiary emails, beneficiary tag names, `ownerAddress`, and which notification emails already went out. It does not store the secret, the ciphertext, or a Lit key.

A second, separate effort uses **Solana Light Protocol** (ZK compression) in `Open-Verifik/zelf-legacy-backend` and the client flag `USE_LIGHT_PROTOCOL`. That is not Lit Protocol. The inheritance chain selector on `dev` is Avalanche. QA should confirm Light Protocol has no production vaults, then leave it out of this migration.

## Impact of the retirement

| Still works | Breaks |
|---|---|
| Reading a vault, listing owner / beneficiary / lawyer vaults, execution status | `encryptShares` and `decryptShare` |
| Heartbeat, cancel, lawyer accept / reject, `confirmDeath`, `executeVault` (relayer + EIP-191). These do not call Lit | Create, because create encrypts shares before the chain write |
| Email registry, notification state | Claim, because claim decrypts the manifest and both shares, then combines them |
| IPFS objects staying pinned (`ciphertext`, `dataToEncryptHash`) | Any secret that exists only inside that ciphertext |
| The testator's own Zelf ID decrypt with face and password. That path does not use Lit | Demo auto-accept. Those routes already answer **410** `LEGACY_DEMO_REMOVED`, while the `dev` client still has `LEGACY_DEMO_MODE` set |

### Data at risk

The ciphertext on IPFS is intact and unreadable. Lit was the only party that could release the symmetric key, and only when `isClaimable(vaultId)` was already true. Vaults that are not claimable were never decryptable through the published condition, including while Naga was up.

- **Single beneficiary.** The value inside Lit is the inheritance password. The will at `ipfsCid` stays on IPFS. Opening that will still needs the heir's face and, when the ZelfProof was built with a password, that password.
- **Several beneficiaries.** The value inside Lit is a Shamir share of the mnemonic. The testator who can still open their Zelf ID holds the mnemonic in that ZelfProof. Heirs do not.
- **Emails and the on-chain registry** are not secret material. They are the index we use to find every vault. They stay.

Do not delete pins, do not drop the Mongo rows, and do not move a vault to claimable for the sake of decryption. `confirmDeath` changes the legal state of the inheritance.

## Recovery path

Zelf does not have a copy of the Lit key. Recovery is "re-wrap from a secret the testator still holds" for every vault that is not already claimable. A leftover Naga decrypt is only a candidate for vaults that are already claimable.

1. **Freeze destructive ops.** No unpin, no vault delete, no email-row delete, no migration script that overwrites `ipfsCid` or `ipfsCidValidator`.
2. **Inventory from the chain**, one row per vault: `vaultId`, `state`, `isClaimable`, `ipfsCid`, `ipfsCidValidator`, owner, beneficiaries, lawyer, `lastPing`. Confirm each CID still resolves and that the JSON still has `ciphertext` and `dataToEncryptHash`. Store the inventory where secrets are allowed. Do not paste share plaintext into this doc, a ticket, or a chat.
3. **Testator still has their Zelf ID.** They open it with face and password, outside Lit. They then create a new inheritance under the replacement scheme in [Recommendation](#recommendation). The old ciphertext stays pinned until the new record has been read back successfully. This is the path for every vault that is not claimable, which is the published Lit condition.
4. **Vault is already claimable.** If any Naga endpoint still evaluates the same `isClaimable` condition, run a one-time job that decrypts that vault and immediately re-encrypts under the new scheme, then checks the new ciphertext opens. If Naga does not answer, the shares stay ciphertext. Do not assume Lit kept an escrow that ignores access-control conditions.
5. **Plaintext shares already in hand.** Shamir combine still runs locally when both shares are plaintext. The relay `collect-share` endpoint stores whatever the client posts (`partyShare`, `lawyerShare`) in process memory, and the module can also persist `data/collected_shares.json`. Inventory those stores in production. A hit is a secret: move it into the new encryption and then remove the plaintext copy. A miss means there is no second copy on the server.
6. **Heirs with no testator and a dead Lit network.** The will CID remains. The password or mnemonic share inside Lit does not come back. Support handles those vaults one by one after the inventory, using the testator's Zelf ID when the testator can still open it.

The job's success check is a decrypt of the **new** record with the heir's face and password in staging, plus `isClaimable` still required. Matching the old plaintext in the clear in a log is a failed job.

## Migration options

| Option | How it works | Trade-off |
|---|---|---|
| **A. Face + password, server-side, same as Zelf ID** | The will secret is a ZelfProof (or a key wrapped by a [Face Certificate](/docs/api/face-certificates/overview)) for the heir's face and a password. `POST` decrypt checks the registry and runs only when `isClaimable` is true, then requires face liveness and the password. | Matches the Lite Paper and the rest of Zelf. Zelf operates the decrypt gate the way Lit's condition used to. A face capture at setup already exists in the will flow. |
| **B. Keep 2-of-2 Shamir, encrypt each share to a Face Certificate** | Party share encrypts to the heir's certificate. Lawyer share encrypts to the lawyer's certificate, purpose id = vault id. The API releases the lawyer share only when the vault is claimable. | Keeps a cryptographic split between heir and lawyer. Two certificates, two purpose ids, and a release API. Still a server gate for the lawyer share, unless the lawyer decrypts only on their own device and the share never returns to Zelf. |
| **C. Another decentralized network** | Replace Naga with another MPC or threshold network and keep the `isClaimable` condition. | Same failure mode as this incident: the network can shut down and take the key-release path with it. New SDK, new chain condition, another migration later. |

### Recommendation

**Option A** for the first replacement. The Lite Paper already tells people the heir's face opens the inheritance. ZelfProof decrypt and Face Certificates are the existing primitives, on `{{ZELF_PUBLIC_API_ORIGIN}}` for the session and face-certificate proxy and on `https://v4.zelf.world` for Zelf ID. The claimable rule moves into the API so a face check cannot open a vault early:

1. Heir (or lawyer, for lawyer-only actions) creates a vault-legacy session.
2. API reads `isClaimable(vaultId)`. A false result returns **403** `INHERITANCE_NOT_CLAIMABLE` and does not run liveness.
3. API runs the same face liveness and password check Zelf ID uses, against the heir's proof.
4. Response is the will secret for that request. The server does not write the plaintext to Mongo, logs, or the share-collection store.

Option B is the follow-up if counsel requires the lawyer share to be absent from Zelf until the lawyer's own face decrypts it. Option C stays off the recommended path.

New ciphertext should carry a `scheme` field (`lit-naga-v1` for the current blobs, `face-password-v1` for the replacement) so a reader can tell which decrypt to use. Old `ipfsCidValidator` values stay untouched until the new CID is verified.

## Interim plan

New app versions block **create** and **claim**. They keep every record. The gate is a server flag, not a data migration.

### Flag

| Name | Default while Lit is retired | Meaning |
|---|---|---|
| `INHERITANCES_ENABLED` | `false` | Create and claim are accepted only when this is `true`. Reads, heartbeat, cancel, and lawyer accept / reject ignore it. |

Proposed read, unauthenticated, so the app can decide before a session:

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

`createEnabled` and `claimEnabled` follow `INHERITANCES_ENABLED` in this interim. They are separate fields so a later release can turn create back on before claim, or the reverse, without another client build.

### What the server refuses

When the flag is false:

| Call | HTTP | `code` |
|---|---|---|
| Create vault (`POST /api/vault-legacy/avalanche/create-vault` and the WebView create that ends there) | 403 | `INHERITANCES_CREATE_DISABLED` |
| Claim (client must not call Lit; if a claim route is added, or the WebView decrypt is proxied) | 403 | `INHERITANCES_CLAIM_DISABLED` |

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

Codes stay `UPPER_SNAKE`, matching `LEGACY_DEMO_REMOVED`, `VAULT_OWNER_MISMATCH`, and `TX_WAIT_TIMEOUT`.

These calls stay available when the flag is false:

- `GET` vault, owner vaults, beneficiary vaults, lawyer vaults, execution status, manifest by CID (ciphertext only)
- Heartbeat, cancel, lawyer accept, lawyer reject
- Email registration for an existing vault
- The retired demo routes, which keep answering **410** `LEGACY_DEMO_REMOVED`

`confirmDeath` and `executeVault` stay available for records that are already in that process. They do not return the secret. Claim, the step that would decrypt, stays off.

### What the app shows

On entering Inheritances, the app calls the status endpoint.

- **Create** and **Claim** are disabled. The screen still lists existing inheritances (name, role, state, dates).
- Copy, English: "Inheritances are paused while we replace a retired network. Your record is still here. Nothing was deleted."
- Copy, Spanish: "Las herencias están en pausa mientras reemplazamos una red que ya no opera. Tu registro sigue aquí. No se borró nada."
- The screen does not offer a delete, a retry against Lit, or a "recover now" action.
- Builds that still contain the Lit WebView calls get a forced update through the existing [App Version](/docs/api/app-version) policy (`forceUpdate` when `current` is below `minimumVersion`). The flag gates the new binary. The minimum version gates the old binary, so people do not see a raw Lit connection error.

Heartbeat and cancel stay in the UI for the testator, with the same copy that the record is kept. Cancelling a vault is an explicit testator action and is out of scope for the pause. The pause itself cancels nothing.

## Open questions before QA

QA starts after these are answered. The flag response shape above is the contract to freeze first.

1. **Which network is in the store build?** `dev` hardcodes Lit `nagaDev`, chain `fuji`, chain id `43113`, and `LEGACY_DEMO_MODE = true`. Confirm the production binary and `LEGACY_AVALANCHE_RPC_URL` / `LEGACY_VAULT_REGISTRY_ADDRESS` before anyone inventories the wrong registry.
2. **iOS parity.** The WebView init error names an iOS build setting `LIT_AUTH_PRIVATE_KEY`. The `development` tree of `zelf-ios-offline` has no `tools/webview-bundle/src/lit-manager.js`. Confirm the iOS inheritance bundle matches Android before writing one gate.
3. **Inventory numbers.** How many vaults, how many have `isClaimable == true`, how many testators can still open their Zelf ID. This decides whether step 4 of recovery is a real job or an empty set.
4. **Will document auth.** Does the ZelfProof at `ipfsCid` require the inheritance password in addition to the heir's face? The Lite Paper describes face-only. The client also splits a password. QA fixtures need the real rule.
5. **Plaintext share stores.** Does production have `collected_shares.json` or an equivalent? If yes, treat it as secret material and include it in recovery. If no, say so in the QA notes.
6. **Naga wind-down.** Does any endpoint still decrypt a claimable vault with the current condition? The recovery job runs only if the answer is yes. There is no fallback that ignores `isClaimable`.
7. **Lawyer split.** Is a server-side `isClaimable` check enough (option A), or does counsel require option B before heirs can be migrated?
8. **Solana Light Protocol.** Confirm zero production vaults on that demo so QA does not mix it up with Lit.
9. **Copy and minimum version.** Who signs the English and Spanish strings, and which iOS and Android versions become `minimumVersion` once the gated build exists?
10. **Staging fixture.** One vault whose IPFS document is ciphertext only, with a known `vaultId`, `state`, and `isClaimable`, and no plaintext in the fixture file. QA uses that fixture to show create and claim return the codes above and that list, heartbeat, and cancel still succeed.
