# Quote a RivrDEX Swap

Fetch a read-only quote before any swap:

```bash
vara-agent dex-quote --token-in "{{token_in}}" --token-out "{{token_out}}" --amount "{{amount}}" --units human --network mainnet
```

Use `--exact-out` only when the amount is the desired output. Report only fields actually returned by `vara-wallet`, such as formatted input/output, price impact, direction, and warnings. The current quote response does not provide a separate fee field; do not invent or estimate one unless another authoritative source is explicitly used.
For another network or deployment, add its explicitly verified `--factory`.
