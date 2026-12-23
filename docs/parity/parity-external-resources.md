# External resources for paired comparison

The snapshot was taken on September 23, 2026, read only. The full machine manifest is
[`docs/parity/parity-external-resources.json`](parity-external-resources.json); the tool is `tools/parity-external-resources.mjs`.
It uses the standard path resolution of `tools/paths.mjs` and the gateway's working functions
`fingerprintDbc` / `fingerprintArchives`. To repeat it:

```powershell
& .\.runtime\node\node.exe --import ./tools/register-test-sources.mjs tools/parity-external-resources.mjs --output docs/parity/parity-external-resources.json
```

The original client `F:\Circle` and the dataset
`F:\tswowRoot\tswow-install\modules\default\datasets\dataset` were selected. The client path in
`CLIENT_PACK_DIR`, if set, is recorded separately and does not replace the source of the
original. The standard `tools/env.mjs` loads `.env` to resolve the paths,
but its contents are neither printed nor saved; the realm configuration is not read.

| Input | Contents / fingerprint |
| --- | --- |
| `Wow.exe` | SHA-256 `203b4b111ddc2d71612054d7aaf627fa6a7c929ed4f57e81b3c58df8284854a4` |
| The dataset's DBC directory | 247 files (246 `.dbc` and 1 `.txt`), 124305679 bytes; full SHA-256 over names, sizes and contents `8114d3ed0c08f62db4830f012ab2574509425a11fe4c8d437e50e10d25ca011f`; gateway metadata SHA-1 `32a5622b09bc0ed01e283e2e0472f233e47bb40e` |
| The client's chain | 30 sources in the actual lookup order: 23 MPQs, 6 patch directories, `Interface/AddOns`; SHA-1 of the contents and the order rule `1fe4b547dab0e7af09bf2fec4569692214097433`; metadata SHA-1 `097f53b9211a541a878fa78f37a2e705dbc63559`; 1299 tracked files, 0 MPQs that failed to open |
| Loose patches and AddOns | 1738 files, 325951546 bytes; a full SHA-256 for each of the 7 sources separately in the JSON |
| Small MPQs | 6 archives of at most 32 MiB are fully hashed; the hash and the threshold are in the JSON |
| Resolved files of the chain | SHA-256, size and the winning source for 4 DBCs, `Constants.lua`, `AccountLogin.lua`, `GlueXML.toc`; all 7 found. The four DBCs match the selected dataset byte for byte. `GameObjectDisplayInfo.dbc` is actually won by `patch-ruRU-E.MPQ`, although the dataset and `patch-ruRU-A.MPQ` now hold the same version |
| The rest of the dataset | `maps`: 5744 files/291014951 bytes; `vmaps`: 14120/1477169568; `luaxml/Interface`: 559/13880263. This is an inventory, not a hash of the contents |

Two consecutive runs gave a **byte-for-byte identical** manifest,
SHA-256 `CFE0111999E3D4C5606F2F94139355C44378C430DE9A74441F13A2E04B331A9C`.
The narrow test `tests/parity-external-resources.test.mjs` passed (1/1): the hash notices
replaced bytes with the same length and modification time, and also a rename.
The tool compares the gateway metadata before and after reading and rejects the snapshot
if the tracked inputs changed while it was running.

Limitations: the large MPQs were not hashed in full (that is tens of gigabytes).
Their size/mtime and the selected files do not prove that the other textures,
models and sounds are identical. The maps, vmaps and the extracted Interface are only counted. A resource
snapshot does not prove that the running realm uses this very installation,
and it does not replace paired frames or a live pass through the game scenarios.
