# SatuBox Workflow: Feature Development to Production

## Standard Git Workflow

This workflow ensures quality, testing, and safe deployment to production.

### Branch Strategy

```
main (production)
  ↑
develop (staging/integration) ← if you have one, or skip to main
  ↑
feature/xxx (feature development)
```

### Step-by-Step Process

#### 1. Create Feature Branch

```bash
# From main (or develop if it exists)
git checkout main
git pull origin main
git checkout -b feature/your-feature-name

# Branch naming convention:
# feature/api-uploader
# feature/payment-integration
# bugfix/storage-limit-issue
# hotfix/critical-bug
```

#### 2. Develop & Commit

```bash
# Make changes, commit frequently with clear messages
git add .
git commit -m "feat: implement API key authentication"
git commit -m "feat: add file upload endpoint"
git commit -m "test: add API upload integration tests"

# Commit message format:
# feat:    New feature
# fix:     Bug fix
# test:    Adding tests
# docs:    Documentation
# refactor: Code refactoring
# chore:   Build, dependencies
```

#### 3. Push to Remote

```bash
git push origin feature/your-feature-name
```

#### 4. Create Pull Request (PR)

- Go to GitHub → Create PR
- Set base branch: `main`
- Set compare branch: `feature/your-feature-name`
- Add description of changes
- Link any related issues

#### 5. CI/CD Checks

- GitHub Actions runs automatically:
  - ✅ Linting (ESLint)
  - ✅ Tests (Jest)
  - ✅ Build (Next.js)
  - ✅ Security scan (Trivy)
- All checks must pass before merge

#### 6. Code Review

- Team reviews code
- Request changes if needed
- Approve when satisfied

#### 7. Manual Testing (Staging)

- Deploy feature to staging environment manually:
  ```bash
  # On staging VPS:
  cd /opt/satubox-staging
  git fetch origin
  git checkout feature/your-feature-name
  pnpm install --frozen-lockfile
  pnpm build
  systemctl restart satubox-worker-staging
  ```
- Test all workflows:
  - API key generation/revocation
  - File uploads
  - URL uploads
  - Progress polling
  - Storage limits
  - Error handling

#### 8. Approval & Merge

- Once testing passes and reviews approved:
  ```bash
  # Merge PR (via GitHub UI or CLI)
  gh pr merge feature/your-feature-name --squash
  ```
- Branches are deleted after merge

#### 9. Production Deployment

- Merge to main triggers production deployment:
  ```bash
  git checkout main
  git pull origin main
  ```
- GitHub Actions deploys to:
  - Vercel web app
  - Production VPS worker
  - Runs final tests
  - Sends notifications

---

## Branching Rules

### Feature Branch Naming

- `feature/short-description` (new feature)
- `bugfix/issue-description` (fix bug)
- `hotfix/critical-issue` (urgent production fix)
- `refactor/what-was-refactored` (code refactoring)

### Do NOT

- ❌ Commit directly to `main`
- ❌ Force push to `main` or `develop`
- ❌ Skip testing/linting
- ❌ Merge without approval
- ❌ Leave branches unmerged for >2 weeks

---

## Local Development

### Setup

```bash
pnpm install
pnpm build
```

### Before Commit

```bash
# Run tests locally
pnpm test

# Run linting
pnpm lint

# Format code
pnpm format

# Build check
pnpm build
```

### Pre-commit Hooks (Automatic)

- Husky runs tests before commit
- Prettier formats code
- ESLint checks style
- Can bypass with `git commit --no-verify` (not recommended)

---

## Staging Environment

### Manual Deployment to Staging

```bash
# SSH to staging VPS
ssh deploy@staging-server

# Pull and deploy feature branch
cd /opt/satubox-staging
git fetch origin
git checkout feature/your-feature-name
pnpm install --frozen-lockfile
pnpm build
systemctl restart satubox-worker-staging

# Verify
systemctl status satubox-worker-staging
```

### Test Checklist (Staging)

- [ ] API key generation works
- [ ] API key list/revoke works
- [ ] File upload via API works
- [ ] URL upload queues correctly
- [ ] Progress polling works
- [ ] Storage limits enforced
- [ ] Error handling proper
- [ ] Logs look good

---

## Production Deployment

### Automatic (After PR Merge to main)

1. Push to `main` → GitHub Actions triggers
2. Runs full test suite
3. Builds Next.js app
4. Deploys to Vercel
5. Updates VPS worker
6. Runs smoke tests
7. Sends Slack notification

### Manual Emergency Rollback

```bash
git revert <commit-hash>
git push origin main
# GitHub Actions will automatically redeploy previous version
```

---

## Quick Reference

```bash
# Create feature branch
git checkout -b feature/api-uploader

# Make changes
git add .
git commit -m "feat: add upload API"

# Push
git push origin feature/api-uploader

# Create PR on GitHub
# → Wait for CI/CD
# → Test on staging
# → Merge PR
# → Auto-deploys to production

# After merge, clean up
git checkout main
git pull origin main
git branch -d feature/api-uploader
```

---

## Troubleshooting

### CI/CD Fails

1. Check GitHub Actions logs
2. Run locally: `pnpm test`, `pnpm lint`, `pnpm build`
3. Fix issues and push again

### Merge Conflict

```bash
git fetch origin
git rebase origin/main
# Resolve conflicts in editor
git add .
git rebase --continue
git push --force-with-lease origin feature/branch-name
```

### Lost Work on Branch

```bash
git reflog
git checkout <lost-commit-hash>
```

---

## Key Points

- **One feature per branch** - Easier to review and revert
- **Small, focused commits** - Easier to understand and debug
- **Write descriptive messages** - Future you will thank you
- **Test before pushing** - Catch bugs early
- **Code review matters** - Catch edge cases and security issues
- **Staging is important** - Find environment-specific bugs before production

---

## Ops Runbook: URL Upload Worker / M3U8 Conversion

- **Systemd unit**: `satubox-worker.service`; restart after config changes: `sudo systemctl daemon-reload && sudo systemctl restart satubox-worker`.
- **Env file**: `/etc/satubox-worker.env` (one `KEY=value` per line, no quotes/spaces, LF endings). Critical keys: `REDIS_URL`, optionally `FFMPEG_PATH=/usr/bin/ffmpeg` if using system ffmpeg. Ensure readable: `sudo chmod 644 /etc/satubox-worker.env && sudo chown root:root /etc/satubox-worker.env`.
- **Unit wiring**: service should include `EnvironmentFile=/etc/satubox-worker.env`. If env won’t load, add override with `Environment=REDIS_URL=...` and restart.
- **Verify env loaded**: `sudo systemctl show satubox-worker -p Environment | grep REDIS_URL`.
- **Logs**: `sudo journalctl -u satubox-worker -f` (live) or `-n 100` (recent).
- **Redis rate limits**: concurrency is 1 with a limiter to reduce Upstash requests; jobs still queue and drain sequentially.
- **FFmpeg**: if bundled `ffmpeg-static` segfaults, install system ffmpeg (`sudo apt-get install -y ffmpeg`) and set `FFMPEG_PATH` in the env file.
- **M3U8 in Drive**: place the `.m3u8` and all `.ts` segments in the same Drive folder; worker maps segments to Drive download URLs and merges via ffmpeg. External M3U8 URLs work directly.
