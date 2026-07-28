# RivrDEX Deployments

Use these addresses for the known Vara mainnet deployment:

- Factory: `0x943b74e9655497ee984022c7ecd6c5016edacc8eaf3a372d81c95efa83dd3f21`
- VARA/USDT pair: `0x038534fe3ec91c4a9b4074f14908bfeca6358da0515772a428d8c489fdd134a1`
- WVARA token: `0x29c42c668012b1ce20720e4615229215023281ef4676fdc77bf047d7fbcb9d17`
- WUSDT token: `0x4255ff4a87a4c13dc39f74ace8c4948bbef2f75fb639d66639a1cfcc99e6243e`
- `vara-wallet` token aliases: `WVARA/WUSDT`

The CLI selects this factory automatically for `--network mainnet`. Keep `--factory` explicit for a different verified deployment. Testnet and local commands must provide their own factory and must not reuse the mainnet address by default.

Treat an address supplied later by the user as an override only after confirming the network and source. Never infer or guess a factory or pair address.

Native VARA must be wrapped into WVARA before it can be the input to RivrDEX. A VARA purchase through the known pool returns WVARA.

## Mainnet native VARA reserve

The verified mainnet Pair workflow uses a reviewed gas limit of `150000000000` by default. On Vara mainnet runtime spec 11000, `valuePerGas` is `100`, so the call can reserve up to `15 VARA` while it executes. The existential deposit is `1 VARA`.

Use these fixed operational preflight thresholds:

- immediately before any RivrDEX swap: at least `17 VARA` of free native balance;
- before a native-input `N VARA -> WUSDT` workflow: at least `N + 18 VARA` of native balance.

The extra workflow allowance covers the preceding Mint/Approve and extrinsic fees. These are minimum execution reserves, not trade size or quoted fees; unused Pair gas is returned according to runtime execution. Revalidate `valuePerGas` and the existential deposit after a Vara runtime upgrade before changing these constants. Do not apply the 150-billion Pair limit to `BurnAll`.

If a separately reviewed Pair limit exceeds 150 billion, replace the 17-VARA swap threshold with `gas_limit * valuePerGas / 10^12 + 2 VARA`. The CLI applies this scaling automatically.

For a user-facing native VARA trade, keep the pool interaction tokenized but execute the wrapper boundary as a staged workflow: native VARA input uses `Mint` before auto-approval/swap; native VARA output uses `BurnAll` after swap; an exact-output sale may also use `BurnAll` to return unused WVARA. The stages are separate transactions and are not atomic. One user confirmation may authorize the complete chain when every stage and the full `BurnAll` scope were disclosed in advance and the conditions remain unchanged; every state-changing `vara-agent` workflow command still uses `--confirm` as a local interlock.

Wrapping protocol:

- Sails call: `VftNativeExchange/Mint`
- Arguments: `[]`
- Attached native value: the requested VARA amount
- WVARA output: minted by the wrapper program

Use `vara-agent dex-wrap`. The verified wrapper IDL is bundled at `assets/vft_vara.idl`; use `--idl` only for an explicitly verified override. Dry-run must encode only; live mode must require the onboarded account, USD risk-limit check, and `--confirm`. Never replace this typed call with a generic raw payload or silently wrap inside `dex-swap`.

Unwrapping protocol:

- Sails call: `VftNativeExchange/BurnAll`
- Arguments: `[]`
- Attached native value: none
- Scope: the caller's full WVARA balance
- Output: native VARA returned to the caller

Use `vara-agent dex-unwrap`. Let `vara-wallet` calculate gas for `BurnAll` by default; do not copy the Pair swap's 150-billion limit into this flow. Accept `--gas-limit` only as a separately reviewed fallback. Dry-run must encode only, and live mode must require the onboarded account, USD risk-limit check, `--confirm`, and a preflight WVARA balance check because `BurnAll` consumes the full balance. The user's earlier confirmation for a fully disclosed native-VARA workflow may authorize this stage without a second prompt.
