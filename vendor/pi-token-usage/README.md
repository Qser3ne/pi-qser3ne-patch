# Pure collector + read-only global query snapshot

Source: Qser3ne/pi-token-usage (same author/project family). File hashes and provenance are in `upstream.json`. This package uses the full upstream commit `5c5d148ba2ddd801f23d9074d5b49691d2752b21`, without a development marker. The 13 pure-module hashes are verified against that commit.

Only the fixed collector/scanner and remote protocol/configuration/time/transport/query graph is copied unchanged. No extension entry, commands, uploader, runtime, server or SQLite module is included. The source repository declares no standalone license; this is the author's private source snapshot, not a third-party relicense.

Development regeneration (source checkout is never a runtime dependency):

```sh
node scripts/vendor-token-usage.mjs --working-tree /path/to/pi-token-usage
```

Default pinned mode uses `git show <complete-commit>:src/<file>` and refuses source drift before modifying the target. Regenerate a release snapshot without `--working-tree` after updating the generator's full SHA to an already-published upstream commit. The explicit working-tree mode remains development-only (`commit:null`, `snapshot:"development"`) and must not be published. Verify hashes/tests before publishing this package and parent submodule pointers.

Remote queries never register/upload or initialize SQLite. Optional credential-free identity metadata written by the independent uploader is read only to reject a replaced statistics server.
