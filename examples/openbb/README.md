# What changed in TJX guidance?

[Download the Python backend](openbb_tjx.py) and run `python openbb_tjx.py` with Python 3.10 or newer. No packages or API key are required. Only the public TJX sample is queried. This is a comparison of historical filings, not a real-time feed.

1. In a compatible [OpenBB Workspace](https://docs.openbb.co/workspace/developers/data-integration), add a custom backend at `http://127.0.0.1:7779`. Allow local network access if the browser asks.
2. Search for **TJX guidance changes**. Compare `old_text` with `new_text` for the same metric and period. Read both sentences and follow the two SEC links for context.
3. Stop the local server with Ctrl+C when finished.

The default browser origin is `https://pro.openbb.co`. For a local Workspace, set `OPENBB_ORIGIN` to `http://localhost:3000` or `http://127.0.0.1:3000` before starting. The backend listens on loopback only.

Without Workspace, open [/guidance](http://127.0.0.1:7779/guidance) directly. The backend also serves [/widgets.json](http://127.0.0.1:7779/widgets.json) and [/apps.json](http://127.0.0.1:7779/apps.json). A 502 means the upstream sample is unavailable or has no complete pair. Local HTTP and source validation tested. Workspace rendering is unverified.

Data from [YieldTerminal Pro](https://yieldterminalpro.com/earnings-api/try?preset=guidance). The repository license covers code. Check the provider's terms before redistributing data.
