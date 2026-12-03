# Fact-check: <topic>

Date: YYYY-MM-DD · Scope: <what was read> · Legend: ✅ confirmed · ✏️ corrected · ⚠️ unverified · n/a not a factual claim

- **Totals:** 0 rows: 0 ✅ confirmed, 0 ✏️ corrected, 0 ⚠️ unverified, 0 not factual claims.

| # | Claim | Verdict | Source and reason |
|---|---|---|---|
| <todo id>-1 | "X supports Y since v2" | ✅ | docs, "Changelog", v2.0.0, read YYYY-MM-DD |

Keep exactly one Totals line, and let `node scripts/check-fact-log.mjs --write` rewrite it after every merge. Never renumber a row; correct a wrong claim in place and give the correction its own row. A claim taken from a teammate's message or from an abstract stays ⚠️ until someone reads the source.
