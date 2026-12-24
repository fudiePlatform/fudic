# @fudic/cloudflare

Deploys a fudic app to Cloudflare: its files from Cloudflare's cache, and a Worker only for what is
not a file.

```sh
fudic add cloudflare   # installs this package and Wrangler, and writes wrangler.jsonc
fudic build            # prepares the Worker and the folder of files
fudic deploy           # publishes them, with your Wrangler session
```

`wrangler.jsonc` is yours: routes, variables and bindings go there. `fudic deploy --dry-run` says
what would be published and publishes nothing.

Guide: https://fudic.dev/docs/deploy/connectors/cloudflare
