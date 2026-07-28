# List RivrDEX Pairs

Read `../references/rivrdex-deployments.md`, then run this read-only command for mainnet:

```bash
vara-agent dex-pairs --network mainnet --limit "{{limit}}"
```

Do not infer that a token is safe from its presence in the pair list.
For another network or deployment, add its explicitly verified `--factory`.
