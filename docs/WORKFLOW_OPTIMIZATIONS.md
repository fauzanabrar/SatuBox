# Workflow Optimizations

## Changes Made

### ✂️ **Removed Redundancy**

- ❌ Removed Node 18.x (EOL, redundant with 20.x)
- ❌ Removed separate `code-quality` job (merged into lint-and-test)
- ❌ Removed artifact download logic (not needed)

### ⚡ **Performance Improvements**

| Optimization               | Impact                 | Time Saved |
| -------------------------- | ---------------------- | ---------- |
| Single Node version        | -50% runner time       | ~2 min     |
| Job parallelization        | Build after tests pass | ~1 min     |
| Security scan on main only | Skip on PRs            | ~0.5 min   |
| Concurrency limits         | Cancel old runs        | N/A        |
| Merged linting             | Single setup           | ~0.5 min   |

**Total: ~4 minutes → ~1-2 minutes per run**

### 🎯 **Workflow Structure**

```
├─ lint-and-test (parallel)
│  ├─ Lint
│  ├─ Tests + Coverage
│  └─ Upload to Codecov
│
├─ build (waits for lint-and-test)
│  └─ Build application
│
└─ security (main branch only)
   └─ Trivy scan
```

### 🔄 **Concurrency Control**

```yaml
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
```

**Benefit:** If you push 3 commits quickly, only the latest one runs. Older runs are cancelled automatically. Saves minutes and money.

### 🚨 **Security Scan Optimization**

```yaml
if: github.event_name == 'push' && github.ref == 'refs/heads/main'
```

**Only runs on:**

- Pushes to `main` branch
- NOT on PRs
- NOT on `develop` branch

**Result:** Security scan runs ~1x/day instead of on every PR

---

## Estimated Cost Savings

### Before

- 2 Node versions × 2 minutes = 4 min/run
- Security scan on every PR
- No concurrency limit
- ~20 PRs/month = **~80 minutes**

### After

- 1 Node version × 1 minute = 1 min/run
- Security scan only on main
- Concurrency cancels redundant runs
- ~20 PRs/month = **~20 minutes**

**Saved: ~60 minutes/month (75% faster)**

---

## Files Updated

- `.github/workflows/ci.yml` - Optimized CI
- `.github/workflows/deploy.yml` - Simplified deploy

## Testing

Run locally first:

```bash
pnpm test
pnpm lint
pnpm build
```

Then push - GitHub will run optimized workflow.
