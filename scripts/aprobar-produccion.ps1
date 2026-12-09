# Aprueba (como revisor del environment "production") el despliegue a produccion que esta esperando.
# Lo ejecuta una persona revisora: equivale al boton "Review deployments" > "Approve and deploy" de GitHub.
$repo = "CrAlvarezb/eft-devops-tienda-perritos"
$envId = gh api "repos/$repo/environments/production" --jq ".id"
$run = gh run list --repo $repo --workflow CI-CD --status waiting --limit 1 --json databaseId,displayTitle --jq ".[0]" | ConvertFrom-Json
if (-not $run) { Write-Host "No hay despliegues esperando aprobacion."; exit 0 }
Write-Host "Run esperando aprobacion: $($run.databaseId) - $($run.displayTitle)"
$respuesta = Read-Host "Aprobar el despliegue a PRODUCCION? (s/n)"
if ($respuesta -ne "s") { Write-Host "No aprobado."; exit 0 }
gh api -X POST "repos/$repo/actions/runs/$($run.databaseId)/pending_deployments" -F "environment_ids[]=$envId" -f state=approved -f comment="Aprobado por el revisor del environment production" --jq ".[0].environment"
Write-Host "Aprobado. Sigue el despliegue en: https://github.com/$repo/actions/runs/$($run.databaseId)"
