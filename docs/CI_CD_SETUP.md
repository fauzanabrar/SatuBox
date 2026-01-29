# CI/CD Pipeline Setup

This project uses Husky for pre-commit hooks and GitHub Actions for continuous integration and deployment.

## Pre-Commit Hooks

### What runs before commit:

- **ESLint** - Check code style
- **Prettier** - Format code
- **lint-staged** - Only check staged files

### What runs before push:

- **Jest Tests** - Run all tests to ensure no regressions

### Manual commands:

```bash
# Run tests before pushing
pnpm test

# Run linting
pnpm lint

# Format code
pnpm format

# Run tests in watch mode during development
pnpm test:watch
```

## GitHub Actions Workflows

### 1. CI Pipeline (`.github/workflows/ci.yml`)

Runs on:

- Push to `main` or `develop`
- Pull requests to `main` or `develop`

**Jobs:**

1. **Lint & Test** (Node 18.x and 20.x)
   - Install dependencies
   - Lint code
   - Run tests with coverage
   - Build application
   - Upload coverage to Codecov

2. **Code Quality**
   - Check code formatting
   - Type checking via build

3. **Security**
   - Trivy vulnerability scanner
   - Upload results to GitHub Security tab

### 2. Deploy Pipeline (`.github/workflows/deploy.yml`)

Runs on:

- Push to `main` branch
- After successful CI pipeline completion

**Jobs:**

1. **Test Results**
   - Download test artifacts
   - Run full test suite
   - Comment on PR with coverage stats

2. **Slack Notifications**
   - Notify on success/failure
   - Show commit info

## Setup Requirements

### GitHub Secrets

Add these to your GitHub repository settings (Settings → Secrets and variables):

```
SLACK_WEBHOOK_URL  # Optional: For Slack notifications
```

### Local Development

```bash
# Install dependencies (includes husky setup)
pnpm install

# Tests run automatically before commit/push
# To bypass hooks (not recommended):
git commit --no-verify
git push --no-verify
```

## Test Coverage

Coverage reports are generated and uploaded to Codecov automatically.

View coverage:

```bash
pnpm test:coverage

# Open coverage report
open coverage/lcov-report/index.html
```

## Workflow Status

Check workflow status:

- GitHub Actions tab: `https://github.com/YourOwner/SatuBox/actions`
- PRs show workflow status before merge

## Best Practices

1. **Always run tests locally first**

   ```bash
   pnpm test:watch
   ```

2. **Format code before committing**

   ```bash
   pnpm format
   ```

3. **Commit messages should be clear**
   - Explain what changed and why
   - Reference issue numbers if applicable

4. **Run full CI before pushing**
   - Tests will run automatically
   - Fix any failures before push

## Troubleshooting

### Hooks not running?

```bash
# Reinstall husky
rm -rf .husky
pnpm install
```

### Tests failing in CI but passing locally?

- Check Node version (CI uses 18.x and 20.x)
- Ensure dependencies are same: `pnpm ci`
- Check environment variables in GitHub secrets

### Coverage not uploading?

- Verify Codecov integration is enabled
- Check workflow permissions in GitHub Actions

## Disable Hooks (Emergency Only)

```bash
# Temporarily disable husky
mv .husky .husky.disabled

# Re-enable
mv .husky.disabled .husky
```

## Dependencies

- **husky** 9.1.7 - Git hooks
- **lint-staged** 16.2.7 - Run linters on staged files
- **jest** 30.2.0 - Testing framework
- **eslint** - Code linting
- **prettier** - Code formatting
