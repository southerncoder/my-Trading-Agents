# Pulls the local models this stack uses and creates the alias graphiti needs.
# Ollama stays on its default port (11434).
# The models come from the memory graph's part of the model profile (tools/model-profile.ps1).
param(
    [string]$ChatModel,
    [string]$EmbeddingModel
)
. (Join-Path $PSScriptRoot 'model-profile.ps1')
$before = @{}; foreach ($n in Get-ModelEnvNames) { $before[$n] = [Environment]::GetEnvironmentVariable($n) }
$prof = Use-ModelProfile; Restore-ModelEnv $before
if (-not $ChatModel) { $ChatModel = $prof.Memory }
if (-not $EmbeddingModel) { $EmbeddingModel = $prof.Embedding }
$ErrorActionPreference = 'Stop'
foreach ($m in @($ChatModel, $EmbeddingModel)) {
    if (-not (ollama list | Select-String -SimpleMatch $m)) { ollama pull $m }
}
# graphiti 0.31.2 hard-codes the embedder model name `text-embedding-3-small`; alias it to the local model.
ollama cp $EmbeddingModel text-embedding-3-small
"Models ready: $ChatModel, $EmbeddingModel (alias text-embedding-3-small)"
