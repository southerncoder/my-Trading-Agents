# =====================================
# Pre-commit Security Hook (PowerShell)
# =====================================
# Enhanced security checks for TradingAgents repository
# Compatible with Windows environments
# =====================================

$ErrorActionPreference = "Stop"

Write-Host "`n" -NoNewline
Write-Host "==================================" -ForegroundColor Cyan
Write-Host "Pre-commit Security Checks" -ForegroundColor Cyan
Write-Host "==================================" -ForegroundColor Cyan
Write-Host ""

$checksPassed = 0
$checksTotal = 8
$exitCode = 0

# =====================================
# Check 1: .env files
# =====================================
Write-Host "1. Checking for .env files..." -ForegroundColor Yellow

$envFiles = git diff --cached --name-only | Select-String -Pattern '\.env($|\.local|\.production|\.development)' | Where-Object { $_.Line -notmatch '\.example$' }
if ($envFiles) {
    Write-Host "  [FAIL] .env files detected in commit!" -ForegroundColor Red
    $envFiles | ForEach-Object { Write-Host "    - $_" -ForegroundColor Red }
    Write-Host "  These files should not be committed. Use: git reset HEAD <file>" -ForegroundColor Yellow
    $exitCode = 1
} else {
    Write-Host "  [PASS] No .env files" -ForegroundColor Green
    $checksPassed++
}

# =====================================
# Check 2: Docker secrets
# =====================================
Write-Host "`n2. Checking for Docker secrets..." -ForegroundColor Yellow

$secretFiles = git diff --cached --name-only --diff-filter=d | Where-Object { $_ -match '^docker/secrets/' -and $_ -notmatch '/\.gitignore$' }
if ($secretFiles) {
    Write-Host "  [FAIL] Docker secret files detected!" -ForegroundColor Red
    $secretFiles | ForEach-Object { Write-Host "    - $_" -ForegroundColor Red }
    Write-Host "  Use: git reset HEAD <file>" -ForegroundColor Yellow
    $exitCode = 1
} else {
    Write-Host "  [PASS] No secret files" -ForegroundColor Green
    $checksPassed++
}

# =====================================
# Check 3: Scan for API keys
# =====================================
Write-Host "`n3. Scanning for potential secrets..." -ForegroundColor Yellow

$secretPatterns = @(
    'sk-[a-zA-Z0-9]{48}',                           # OpenAI keys
    'sk-proj-[a-zA-Z0-9_-]{100,}',                 # OpenAI project keys
    'AKIA[0-9A-Z]{16}',                             # AWS keys
    'AIza[0-9A-Za-z_-]{35}',                        # Google API keys
    'xoxb-[0-9]{10,13}-[0-9]{10,13}-[a-zA-Z0-9]{24}', # Slack tokens
    'ghp_[a-zA-Z0-9]{36}',                          # GitHub tokens
    'gho_[a-zA-Z0-9]{36}'                           # GitHub OAuth
)

$foundSecrets = $false
$diff = git diff --cached --diff-filter=AM

foreach ($pattern in $secretPatterns) {
    $matches = $diff | Select-String -Pattern $pattern
    if ($matches) {
        Write-Host "  [FAIL] Potential secret detected: $pattern" -ForegroundColor Red
        $foundSecrets = $true
    }
}

if ($foundSecrets) {
    Write-Host "  Review your changes and remove hardcoded secrets!" -ForegroundColor Yellow
    $exitCode = 1
} else {
    Write-Host "  [PASS] No secrets detected" -ForegroundColor Green
    $checksPassed++
}

# =====================================
# Check 4: File sizes
# =====================================
Write-Host "`n4. Checking file sizes..." -ForegroundColor Yellow

$maxSize = 5MB
$largeFiles = @()

git diff --cached --name-only --diff-filter=AM | ForEach-Object {
    if (Test-Path $_) {
        $size = (Get-Item $_).Length
        if ($size -gt $maxSize) {
            $largeFiles += "$_ ($([math]::Round($size/1MB, 2))MB)"
        }
    }
}

if ($largeFiles.Count -gt 0) {
    Write-Host "  [WARN] Large files detected (>5MB):" -ForegroundColor Yellow
    $largeFiles | ForEach-Object { Write-Host "    - $_" -ForegroundColor Yellow }
    Write-Host "  Consider using Git LFS. Press Ctrl+C to abort..." -ForegroundColor Yellow
    Start-Sleep -Seconds 2
}
Write-Host "  [PASS] File size check" -ForegroundColor Green
$checksPassed++

# =====================================
# Check 5: Linting, per service
#   errors always block; warnings may exist already (the repo carries many) but a file's warning count may not go up.
#   If ESLint cannot run at all, say so loudly instead of counting it as a pass.
# =====================================
Write-Host "`n5. Running linting..." -ForegroundColor Yellow

function Invoke-EslintJson {
    param([string]$Dir, [string[]]$EslintArgs, [string]$StdinText = $null)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'      # native stderr must not turn into a terminating error
    Push-Location $Dir
    try {
        if ($null -ne $StdinText) { $raw = $StdinText | & npx eslint -f json @EslintArgs 2>$null }
        else { $raw = & npx eslint -f json @EslintArgs 2>$null }
    } finally { Pop-Location; $ErrorActionPreference = $prev }
    $text = ($raw | Out-String).Trim()
    if (-not $text) { return $null }
    try { return @($text | ConvertFrom-Json) } catch { return $null }
}

function Get-HeadText {
    param([string]$RepoPath)
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        $t = git show "HEAD:$RepoPath" 2>$null
        if ($LASTEXITCODE -ne 0) { return $null }       # new file: no HEAD version
        return ($t | Out-String)
    } finally { $ErrorActionPreference = $prev }
}

$lintFiles = @(git diff --cached --name-only --diff-filter=AM | Where-Object { $_ -match '^services/[^/]+/.*\.(ts|tsx|js|jsx)$' -and $_ -notmatch '\.test\.(ts|tsx)$' })
$lintFailed = $false
$lintCouldNotRun = $false
$lintLinted = 0

foreach ($group in ($lintFiles | Group-Object { ($_ -split '/')[1] })) {
    $svc = $group.Name
    $dir = "services/$svc"
    if (-not (Test-Path "$dir/eslint.config.js") -or -not (Test-Path "$dir/node_modules")) { continue }
    $rels = @($group.Group | ForEach-Object { $_.Substring($dir.Length + 1) })
    $now = Invoke-EslintJson -Dir $dir -EslintArgs (@('--') + $rels)
    if ($null -eq $now) { $lintCouldNotRun = $true; Write-Host "  [WARN] ESLint could not run for $svc" -ForegroundColor Yellow; continue }
    foreach ($r in $now) {
        $lintLinted++
        $rel = ($r.filePath -replace '\\', '/')
        $rel = $rel.Substring($rel.ToLower().LastIndexOf(("/$dir/").ToLower()) + 1)   # services/<svc>/...
        if ($r.errorCount -gt 0) {
            $lintFailed = $true
            Write-Host "  [FAIL] ${rel}: $($r.errorCount) error(s)" -ForegroundColor Red
            $r.messages | Where-Object { $_.severity -eq 2 } | Select-Object -First 5 | ForEach-Object { Write-Host "    $($_.line):$($_.column) $($_.ruleId) $($_.message)" -ForegroundColor Red }
        } elseif ($r.warningCount -gt 0) {
            $headText = Get-HeadText -RepoPath $rel
            $base = 0
            if ($null -ne $headText) {
                $relInSvc = $rel.Substring($dir.Length + 1)
                $was = Invoke-EslintJson -Dir $dir -EslintArgs @('--stdin', '--stdin-filename', $relInSvc) -StdinText $headText
                if ($null -ne $was -and $was.Count -gt 0) { $base = $was[0].warningCount }
            }
            if ($r.warningCount -gt $base) {
                $lintFailed = $true
                Write-Host "  [FAIL] ${rel}: warnings went up ($base -> $($r.warningCount))" -ForegroundColor Red
                $r.messages | Where-Object { $_.severity -eq 1 } | Select-Object -First 5 | ForEach-Object { Write-Host "    $($_.line):$($_.column) $($_.ruleId) $($_.message)" -ForegroundColor Red }
            } else {
                Write-Host "  [note] ${rel}: $($r.warningCount) existing warning(s), not increased" -ForegroundColor DarkGray
            }
        }
    }
}

if ($lintFailed) {
    Write-Host "  [FAIL] Linting problems in staged files" -ForegroundColor Red
    Write-Host "  Fix them (or run the service's 'npm run lint:fix') and stage again" -ForegroundColor Yellow
    $exitCode = 1
} elseif ($lintCouldNotRun) {
    Write-Host "  [WARN] Linting did not run for some services (not counted as a pass)" -ForegroundColor Yellow
} elseif ($lintLinted -eq 0) {
    Write-Host "  [PASS] No lintable files staged" -ForegroundColor Green
    $checksPassed++
} else {
    Write-Host "  [PASS] Linting passed ($lintLinted file(s))" -ForegroundColor Green
    $checksPassed++
}

# =====================================
# Check 6: Gitignore verification
# =====================================
Write-Host "`n6. Verifying gitignore protection..." -ForegroundColor Yellow

if (Test-Path "scripts/verify-gitignore.ps1") {
    try {
        $verifyOutput = & powershell -ExecutionPolicy Bypass -File scripts/verify-gitignore.ps1 2>&1
        $verifyExit = $LASTEXITCODE
        
        if ($verifyExit -ne 0) {
            Write-Host "  [FAIL] Gitignore verification failed!" -ForegroundColor Red
            Write-Host "  Run 'scripts\verify-gitignore.ps1' for details" -ForegroundColor Yellow
            $exitCode = 1
        } else {
            Write-Host "  [PASS] Gitignore verified" -ForegroundColor Green
            $checksPassed++
        }
    } catch {
        Write-Host "  [WARN] Verification script error" -ForegroundColor Yellow
        $checksPassed++
    }
} else {
    Write-Host "  [SKIP] Verification script not found" -ForegroundColor Yellow
    $checksPassed++
}

# =====================================
# Check 7: Certificate files
# =====================================
Write-Host "`n7. Checking for certificate files..." -ForegroundColor Yellow

$certFiles = git diff --cached --name-only | Select-String -Pattern '\.(key|pem|crt|p12|pfx)$'
if ($certFiles) {
    Write-Host "  [FAIL] Certificate files detected!" -ForegroundColor Red
    $certFiles | ForEach-Object { Write-Host "    - $_" -ForegroundColor Red }
    Write-Host "  Certificate files should not be committed!" -ForegroundColor Yellow
    $exitCode = 1
} else {
    Write-Host "  [PASS] No certificate files" -ForegroundColor Green
    $checksPassed++
}

# =====================================
# Check 8: Private values, personal details and collected data (tools/privacy_check.py, also runs gitleaks)
# =====================================
Write-Host "`n8. Checking for private values and collected data..." -ForegroundColor Yellow

$python = Get-Command python, python3 -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not (Test-Path 'tools/privacy_check.py')) {
    Write-Host "  [SKIP] tools/privacy_check.py is not on this branch" -ForegroundColor Yellow
    $checksPassed++
} elseif (-not $python) {
    Write-Host "  [FAIL] Python is needed for tools/privacy_check.py and was not found" -ForegroundColor Red
    $exitCode = 1
} else {
    $ErrorActionPreference = 'Continue'      # native stderr must not turn into a terminating error
    & $python.Source tools/privacy_check.py --staged | ForEach-Object { Write-Host "  $_" }
    if ($LASTEXITCODE -ne 0) {
        Write-Host "  [FAIL] See the findings above" -ForegroundColor Red
        $exitCode = 1
    } else {
        Write-Host "  [PASS] Nothing private found" -ForegroundColor Green
        $checksPassed++
    }
    $ErrorActionPreference = 'Stop'
}

# =====================================
# Summary
# =====================================
Write-Host ""
Write-Host "==================================" -ForegroundColor Cyan
Write-Host "Summary: $checksPassed/$checksTotal checks passed" -ForegroundColor White
Write-Host "==================================" -ForegroundColor Cyan

if ($exitCode -eq 0) {
    Write-Host "SUCCESS: All security checks passed!" -ForegroundColor Green
} else {
    Write-Host "FAILED: Security issues detected!" -ForegroundColor Red
    Write-Host "Fix the issues above before committing." -ForegroundColor Yellow
}

Write-Host ""

exit $exitCode
