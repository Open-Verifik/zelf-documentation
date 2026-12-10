---
title: "Proposal: Zelf Keys for companies (zero knowledge, audit and teams)"
description: Design proposal for Zelf Keys to encrypt and decrypt on the device, protect metadata, log vault access, support team vaults and license policies, and import from Keeper.
keywords: [zelf keys, password manager, zero knowledge, aes-gcm, argon2id, audit log, team vault, iso 27001, soc 2, keeper]
image: /img/social-card.png
sidebar_label: "Proposal: enterprise Zelf Keys"
---

# Proposal: Zelf Keys for companies

:::info Design proposal

This page is a product and engineering design. It does not describe a production API. Endpoints, fields and error codes on this page are proposed and may change in review. Nothing in this proposal deletes records, IPFS pins or existing data.

Repositories involved: `ZelfOfficial/zelf-extension` (extension), `ZelfOfficial/zelf-online-version` branch `v4` (v4 backend) and `ZelfOfficial/zelf-dashboard` (dashboard). No keys, credentials or user data are on this page. The Spanish page (`docs-es/api/zelf-keys/propuesta-boveda-empresarial.md`) is the reference version.

:::

## Goal

Let a company use Zelf Keys as its corporate password manager, with controls that can be presented as ISO 27001 and SOC 2 evidence. The principle: **Zelf infrastructure carries and stores encrypted data but cannot read it.** Passwords, notes and 2FA secrets (zOTP) are encrypted and decrypted only on the user's device.

Seven parts, one per section, plus a phased rollout plan:

1. Zero knowledge: encryption and decryption on the device.
2. Metadata encryption (website and username).
3. Vault access audit log.
4. Team vaults, roles, in-team sharing, off-boarding and revocation.
5. License or domain policy: required face + password and auto-lock.
6. Algorithms, key derivation, backup and retention.
7. Keeper import.

## Context: current model

Today each Zelf Keys record is stored as a ZelfProof produced by Zelf's self-hosted engine from the user's face (plus the master password when the record uses `face_password` protection). The ZelfProof is pinned to IPFS as a QR code, and some descriptive fields (site, username, alias, folder) travel with the pin for listing and autofill.

In that model, encryption of each record is completed on the Zelf infrastructure side. This proposal moves it to the device as a hardening and privacy improvement, and leaves the face engine with one job: releasing an unlock factor.

## 1. Zero knowledge: on-device encryption

### Keys

| Key | What it is | Where it lives |
| --- | --- | --- |
| `VK` (vault key) | 32 random bytes per user, generated on the device with `crypto.getRandomValues` | Device memory only, while unlocked. The server only holds it wrapped. |
| `KEK_pw` | Derived from the master password with Argon2id **on the device** | Never leaves the device |
| `F` (face factor) | 32 random bytes generated on the device and stored inside a ZelfProof | Released by Zelf's self-hosted engine only after a successful live face match |
| `KEK` | `HKDF-SHA256(ikm = KEK_pw ‖ F, info = "zelf-keys/kek/v5")` | Memory only |
| `RK` (recovery key) | 32 random bytes shown once to the user as a recovery code | Kept only by the user |

The server-side `keyring` holds only wrapped material: `wrappedVK = AES-256-GCM(KEK, VK)`, `wrappedVK_recovery = AES-256-GCM(HKDF(RK), VK)`, `kdf = { alg: "argon2id", salt, m, t, p }`, `faceFactorProof` (the ZelfProof holding `F`), `version`, `createdAt`, `rotatedAt`.

### Per-record encryption

- **AES-256-GCM**, random 96-bit IV, 128-bit tag (WebCrypto).
- AAD: `itemId ‖ ownerIndex ‖ type ‖ v`, so a record cannot be moved to another owner or retyped without failing decryption.
- The server receives only `{ ciphertext, iv, v: 5, type, ownerIndex, siteTag, createdAt }`.

Because content arrives encrypted, a ZelfProof per record is no longer needed. The face engine is involved once per unlock, not per record.

### Unlock

1. The user captures their face and types the master password.
2. The extension derives `KEK_pw` locally with Argon2id. The master password is not sent for this purpose.
3. The extension sends the face capture and an ephemeral client public key. The engine verifies the live face against `faceFactorProof` and returns `F` encrypted to that ephemeral key.
4. The extension computes `KEK`, unwraps `VK` and decrypts records on the device.
5. `VK` stays in memory until auto-lock (section 5) and is then wiped.

### Why the server alone cannot decrypt

- `KEK` needs both `F` **and** `KEK_pw`. `KEK_pw` comes from the master password, which only the user knows.
- The v4 backend stores `wrappedVK` and ciphertext, never `VK`, `KEK_pw` or the master password.
- `F` travels encrypted to an ephemeral client key. The backend only relays it.

Honest limit: whoever operates the face engine sees `F` during unlock, and anyone holding a database copy could try to guess weak master passwords offline against `wrappedVK`. Hence high Argon2id parameters and a required strong master password. This is the same limit every master-password manager has.

### Face-only records

A face-only record has no secret the user knows. If the key comes only from `F`, the engine operator could rebuild it. Options:

- **Option A (recommended for companies):** no face-only on company records. Enforced by the section 5 policy.
- **Option B:** face + passkey, using the WebAuthn PRF extension of a device passkey instead of the password. Zero knowledge, but tied to the authenticator; recovery relies on the recovery code.
- **Option C:** keep face-only as "server-assisted protection" and label it that way in the UI. It does not count as zero knowledge.

### Recovery on a new device

- Face + master password: download the keyring, the engine releases `F` after the face match, the device unwraps `VK`. The old device is not needed.
- Forgotten master password: recovery code (`RK`) + face, then set a new password (new `wrappedVK`).
- Lost master password **and** recovery code: personal records cannot be recovered. That is a direct consequence of zero knowledge. Company records are recovered through the team vault (section 4).

### Face transport: relay without opening

Additional goal: the v4 backend relays the face capture to the engine without being able to see it.

- The extension encrypts the capture to a public key **of the engine**, not of the backend.
- The engine public key must be signed by a Zelf signing key pinned inside the extension; otherwise the backend could hand out its own key and open the capture.
- The backend applies its controls (nonce, proof of work, attempt lockouts) to the encrypted message and forwards it.
- The engine decrypts, checks liveness, matches, and discards the image.

This needs a change in the self-hosted engine: accepting an encrypted face field. Until then the capture is encrypted on the channel to the backend, and the backend hands it to the engine inside Zelf infrastructure. The engine always sees the image, because it has to match it.

### Compatibility

- Current `/api/zelf-keys/*` endpoints keep working for older extension versions and the dashboard. New records use `v: 5`.
- Proposed v4 endpoints: `POST|GET|PUT /api/zelf-keys/v5/keyring`, `POST /api/zelf-keys/v5/unlock`, `POST|GET /api/zelf-keys/v5/items`, `PUT|DELETE /api/zelf-keys/v5/items/:id`.
- `/v5/items` rejects any body with plaintext fields (`password`, `notes`, `setupKey`, `cardNumber`, `cvv`) with `ZK_PLAINTEXT_REJECTED`.

### Migration

1. **On reveal:** when a user opens an old record, the extension decrypts it through the current path, re-encrypts it on the device as `v: 5`, stores it and retires the old record.
2. **Opt-in bulk:** a "Protect my whole vault" button migrates all records with one face check.
3. **Legacy write cutoff:** once adoption allows, the backend refuses new writes on the old path with `ZK_LEGACY_WRITE_DISABLED`. Reading old records stays until they are migrated.

The current mobile apps do not call the Zelf Keys endpoints, so they do not break. If a mobile app adds Zelf Keys, it should use `v: 5` from the start.

## 2. Metadata encryption

- **Encrypted header:** `website`, `username`, `alias`, `folder`, `title` and the visible timestamp go inside a second AES-256-GCM block (`header`) under `VK`, decrypted on the device after unlock.
- **Autofill index:** `siteTag = HMAC-SHA256(K_index, eTLD+1)` truncated to 16 bytes, `K_index = HKDF(VK, "zelf-keys/site-index/v5")`. The extension computes the same value for the open page and matches without revealing the domain.
- **Owner index:** `ownerIndex = HMAC-SHA256(server key, full Zelf name)`. The backend can list the authenticated user's records; the storage provider only sees an opaque value.
- **Still visible:** record type, approximate size, creation dates and record count per owner. Documented as residual leakage.

## 3. Audit log

### Events

| Event | Source |
| --- | --- |
| `VAULT_UNLOCKED`, `VAULT_UNLOCK_FAILED`, `VAULT_LOCKED` | Backend (unlock) and extension (lock) |
| `ITEM_CREATED`, `ITEM_UPDATED`, `ITEM_DELETED` | Backend |
| `ITEM_REVEALED`, `ITEM_COPIED`, `ITEM_AUTOFILLED` | Extension (client-reported) |
| `VAULT_EXPORTED`, `VAULT_IMPORTED` | Extension |
| `SHARE_LINK_CREATED`, `SHARE_LINK_VIEWED`, `SHARE_LINK_REVOKED` | Backend |
| `TEAM_MEMBER_ADDED`, `TEAM_MEMBER_REMOVED`, `TEAM_ROLE_CHANGED`, `TEAM_KEY_ROTATED` | Backend |
| `POLICY_CHANGED`, `KEYRING_ROTATED`, `RECOVERY_USED`, `AUDIT_EXPORTED` | Backend |

With on-device decryption the server cannot tell on its own which record was shown on screen, so reveal, copy and autofill events are reported by the extension, signed with the device key, and labelled "client-reported" in reports.

Fields: `eventId`, `type`, `occurredAt` (UTC), `actor` (Zelf name), `domain`, `teamId`, `itemId` (opaque), `deviceId` (hash), `appVersion`, `result`, `prevHash`, `hash`.

**Never logged:** passwords, notes, zOTP secrets, card numbers, plaintext sites or usernames, face images, master passwords, keys or tokens.

Storage and tamper evidence: an insert-only collection in the v4 backend (`vault_audit_events`) with no update or delete API; a per-domain hash chain `hash = SHA-256(prevHash ‖ canonical event)`; a daily Merkle root pinned to IPFS (optionally anchored on a public chain); the dashboard verifies the chain on export and flags gaps with `AUDIT_CHAIN_BROKEN`.

Retention and export: 13 months online by default, configurable per license with a 12-month minimum. Admin export from the dashboard in CSV and JSON, filtered by date, user, team and event, with the chain proof.

## 4. Team vaults, roles and off-boarding

Refs ZelfOfficial/zelf-extension#155

- Each user has an X25519 key pair generated on the device; the private key is wrapped with `VK`, the public key is published signed by their Zelf ID.
- Each team vault has a key `TK` (AES-256). Team records are encrypted with `TK`, which is wrapped per member with HPKE (RFC 9180: X25519, HKDF-SHA256, AES-256-GCM).
- An organization recovery key held by the owners also wraps each `TK`, so the company keeps access when someone leaves.

| Role | Can |
| --- | --- |
| `owner` | Everything, including license policy, the organization recovery key and deleting the team |
| `admin` | Add and remove members, change roles (except `owner`), rotate `TK`, view and export audit |
| `member` | Read and write team records |
| `viewer` | Read and autofill only (optional, proposed) |

The v4 backend enforces roles for writes, membership and wrapped `TK` downloads. Encryption guarantees nobody outside the team can read.

In-team sharing: moving or copying a personal record into a team vault (decrypt with `VK`, re-encrypt with `TK` on the device), or sharing with one teammate by wrapping a record key to their public key. The existing one-time link (AES-GCM, key in the URL fragment) stays for external recipients, bounded by license policy.

Off-boarding and forced revocation:

1. An admin removes the member from the dashboard or extension.
2. The backend deletes that person's wrapped `TK` copies, invalidates their sessions and stops serving team records. `TEAM_MEMBER_REMOVED` is logged.
3. An admin device generates `TK'`, re-encrypts team records and wraps `TK'` to the remaining members. `TEAM_KEY_ROTATED` is logged. Large vaults can rotate progressively; new records use `TK'` immediately.
4. The dashboard produces a list of **credentials to change** at the source services.

Honest limit: no password manager can make someone forget a password they already saw, copied or saved elsewhere. Rotating `TK` stops the former employee from reading new or changed records, but the only real revocation of a known password is changing it at the service. Step 4 is therefore a mandatory part of off-boarding.

## 5. License policy and auto-lock

Proposed `zelfKeysPolicy` fields on the license or domain, editable by `owner` and `admin` in the dashboard:

| Field | Proposed default | Effect |
| --- | --- | --- |
| `requireFacePassword` | `true` for company domains | Company records require face + master password (or face + passkey if option B is approved) |
| `allowFaceOnly` | `false` | Rejects face-only records with `POLICY_FACE_ONLY_NOT_ALLOWED` |
| `autoLockMinutes` | `15` (1 to 60) | The extension wipes `VK` and `TK` from memory after that idle time and when the browser closes |
| `lockOnSystemIdle` | `true` | Locks when the system goes idle or the screen locks |
| `allowPersonalExport` | `false` | Blocks export of company records with `POLICY_EXPORT_NOT_ALLOWED` |
| `shareLinkMaxExpirySeconds` | `86400` | Caps one-time links |
| `minMasterPasswordScore` | `3` (0 to 4) | Requires a strong master password |

The extension applies the policy at unlock and the backend re-checks it on every write. A non-compliant record gets `POLICY_FACE_PASSWORD_REQUIRED`. The 10-minute biometric window used for transaction signing does not apply to the vault; the vault uses its own `autoLockMinutes`.

## 6. Algorithms, backup and retention

| Use | Algorithm and parameters |
| --- | --- |
| Records, headers and keyring | AES-256-GCM, random 96-bit IV, 128-bit tag (WebCrypto) |
| Master password derivation | Argon2id, `m = 64 MiB`, `t = 3`, `p = 1`, random 16-byte salt, 32-byte output. Parameters are stored in the keyring so they can be raised over time |
| Fallback for constrained devices | PBKDF2-HMAC-SHA256, 600,000 iterations (only when Argon2id is unavailable; flagged in the keyring) |
| Factor combination and subkeys | HKDF-SHA256 with per-use `info` labels |
| Indexes | HMAC-SHA256 |
| Team keys | HPKE (RFC 9180): X25519, HKDF-SHA256, AES-256-GCM |
| Face and `F` transport | OpenPGP (curve25519) to ephemeral keys |
| Randomness | `crypto.getRandomValues` (system CSPRNG) |

The face factor is verified by **Zelf's self-hosted engine**. Its internals are proprietary and not described here. For this proposal only its contract matters: it stores `F` inside a ZelfProof and releases it after a successful live face match.

Backup: ciphertext and keyrings pinned to IPFS and replicated to Walrus, plus encrypted daily backups of the backend database. Since everything is encrypted on the device, backups expose no content if leaked. Quarterly restore tests are documented as evidence.

Retention: deleted records are kept as "deleted" for 30 days to allow undo, then unpinned; keyrings of closed accounts are deleted 30 days after closure; audit as in section 3; one-time links are deleted when they expire or run out of views.

## 7. Keeper import

The extension already imports from LastPass, Bitwarden, 1Password, Chrome, Apple, KeePassXC and generic CSV. Keeper is added in both export formats:

- **Keeper CSV:** no header row. Seven fixed columns by position (`Folder`, `Title`, `Login`, `Password`, `Website Address`, `Notes`, `Shared Folder`), then custom field name and value pairs. Subfolders use `\`.
- **Keeper JSON:** an object with `shared_folders` and `records`. Each record has `title`, `login`, `password`, `login_url`, `notes`, `custom_fields` and `folders` (with `folder` and `shared_folder`).

Mapping: `$oneTimeCode` (`otpauth://` URI) becomes a zOTP; Keeper shared folders are proposed as team vaults with admin confirmation; remaining custom fields go to encrypted notes. The file is read and encrypted on the device and never uploaded. Errors: `IMPORT_FORMAT_UNSUPPORTED`, `IMPORT_FILE_TOO_LARGE`.

Known migration and 2FA bugs (ZelfOfficial/zelf-extension#209, #213 and #217) are being fixed separately in code.

## Phased rollout

| Phase | Scope | Rough size | Repositories |
| --- | --- | --- | --- |
| 0 | Pre-hardening: review logs and error messages on Zelf Keys routes, strict field allow-list | S | v4 backend |
| 1 | Keyring, unlock, on-device `v: 5` encryption and encrypted header (sections 1 and 2) | L | Extension, v4 backend |
| 2 | Migration on reveal and opt-in bulk migration | M | Extension, v4 backend |
| 3 | License policy and auto-lock (section 5) | M | v4 backend, dashboard, extension |
| 4 | Hash-chained audit log and export (section 3) | M | v4 backend, extension, dashboard |
| 5 | Team vaults, roles, off-boarding and rotation (section 4) | L | Extension, v4 backend, dashboard |
| 6 | Keeper import (section 7) | S | Extension |
| 7 | Face relayed unopened to the engine | M | Self-hosted engine, v4 backend, extension |
| 8 | Legacy write cutoff | S | v4 backend |

Phase 6 can run in parallel, but is better after phase 1 so imported data is zero-knowledge from day one.

## Remaining risks

- **Malicious extension or dependency update:** device code could leak secrets before encryption. Mitigation: mandatory PR review, reproducible builds, 2FA-protected store publishing, pinned dependencies.
- **Malicious server update:** cannot decrypt stored data, but could try to serve fake public keys. Mitigation: team keys signed by Zelf ID and an engine key pinned in the extension.
- **Share link landing page:** served by the Zelf website and must be treated with the same care as the extension.
- **Compromised device:** malware, clipboard and autofill on fake pages are out of scope for any password manager.
- **Face engine:** sees the face image and `F` during unlock. For company records the master password (or passkey) is still required.
- **Offline guessing:** weak master passwords against a leaked keyring copy. Mitigation: Argon2id and `minMasterPasswordScore`.
- **Residual metadata:** type, size, dates and record count.

## New error codes

`ZK_PLAINTEXT_REJECTED`, `ZK_LEGACY_WRITE_DISABLED`, `KEYRING_NOT_FOUND`, `KEYRING_ALREADY_EXISTS`, `KEYRING_VERSION_CONFLICT`, `UNLOCK_FACE_REQUIRED`, `POLICY_FACE_PASSWORD_REQUIRED`, `POLICY_FACE_ONLY_NOT_ALLOWED`, `POLICY_EXPORT_NOT_ALLOWED`, `TEAM_NOT_FOUND`, `TEAM_MEMBER_NOT_FOUND`, `TEAM_ROLE_FORBIDDEN`, `TEAM_KEY_ROTATION_REQUIRED`, `AUDIT_CHAIN_BROKEN`, `IMPORT_FORMAT_UNSUPPORTED`, `IMPORT_FILE_TOO_LARGE`.

## Open decisions

1. Face-only records: option A (banned for companies), B (face + passkey) or C (server-assisted, not zero knowledge).
2. Argon2id parameters and whether PBKDF2 is allowed as a fallback.
3. Personal recovery code: required or optional, and how it is presented.
4. Organization recovery key: who holds it and how (owners, split into shares).
5. Metadata encryption scope and whether `ownerIndex` uses a server key.
6. Migration: on reveal only, opt-in bulk or forced with a deadline, and when legacy writes close.
7. Audit retention (13 months by default) and whether to anchor on a public chain besides IPFS.
8. Policy defaults (`autoLockMinutes`, export, external links).
9. Whether to add the `viewer` role.
10. Whether to ask the engine team for encrypted face input (phase 7) and its priority.
11. How Zelf Keys for teams is priced against current free-plan limits.
