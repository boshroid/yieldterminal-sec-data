# Compare two TJX outlook statements locally

**The former hosted OpenBB Workspace redirects to a [coming-soon page](https://workspace.brightquery.com/). Use the local JSON response directly. No Workspace account is required.**

Download [openbb_tjx.py](openbb_tjx.py), run `python openbb_tjx.py` with Python 3.10 or newer and open [the comparison](http://127.0.0.1:7779/guidance). Press Ctrl+C to stop. No packages or API key are required. Each request reads YieldTerminal Pro's public TJX sample.

Compare `old_text` and `new_text` for the same fiscal period. Check the two excerpts in context using `prev_source_url` and `source_url`. An HTTP 502 means the sample was unavailable or incomplete.

The local server also provides `/widgets.json` and `/apps.json` for developers who already have a compatible client. Browser access defaults to its own loopback origin. For a local client only, set `OPENBB_ORIGIN` to `http://localhost:3000` or `http://127.0.0.1:3000` before launch. No hosted integration or Workspace rendering has been verified.

[YieldTerminal Pro data terms](https://yieldterminalpro.com/terms) apply to the data. The repository license covers code.
