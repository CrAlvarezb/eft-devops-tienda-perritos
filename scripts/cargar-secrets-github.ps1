# Carga los secrets y variables que necesita el pipeline en GitHub Actions.
# Lo ejecuta el estudiante (los valores nunca quedan en el repositorio ni en la terminal).
# Uso (PowerShell, desde la raíz del repo):
#   .\scripts\cargar-secrets-github.ps1            -> pide todo
#   .\scripts\cargar-secrets-github.ps1 -SoloAws   -> solo renueva las credenciales del Learner Lab (expiran cada ~4 h)
param([switch]$SoloAws)

$repo = "CrAlvarezb/eft-devops-tienda-perritos"

function Leer-Secreto([string]$texto) {
    $s = Read-Host -AsSecureString $texto
    return [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}

# --- AWS Learner Lab: se leen desde ~/.aws/credentials (perfil default) ---
$cred = Get-Content "$HOME\.aws\credentials" -Raw
foreach ($par in @(
        @("AWS_ACCESS_KEY_ID", "aws_access_key_id"),
        @("AWS_SECRET_ACCESS_KEY", "aws_secret_access_key"),
        @("AWS_SESSION_TOKEN", "aws_session_token"))) {
    if ($cred -match "(?m)^\s*$($par[1])\s*=\s*(\S+)") {
        $Matches[1] | gh secret set $par[0] --repo $repo
    } else {
        Write-Warning "No se encontró $($par[1]) en ~/.aws/credentials"
    }
}
if ($SoloAws) {
    Write-Host "Credenciales AWS actualizadas en GitHub. Lanzando el pipeline en main..."
    gh workflow run CI-CD --ref main --repo $repo
    exit 0
}

# --- Integraciones opcionales (Enter vacío = omitir) ---
$usuario = Read-Host "Usuario de Docker Hub en minúsculas (Enter para omitir)"
if ($usuario) {
    gh variable set DOCKERHUB_USERNAME --body $usuario.ToLower() --repo $repo
    $t = Leer-Secreto "Docker Hub Access Token (Account settings > Personal access tokens, Read & Write)"
    if ($t) { $t | gh secret set DOCKERHUB_TOKEN --repo $repo }
}
$t = Leer-Secreto "Snyk token (app.snyk.io > Account settings > Auth Token) - Enter para omitir"
if ($t) { $t | gh secret set SNYK_TOKEN --repo $repo }
# SonarCloud ya analiza cada PR con su app de GitHub (análisis automático). Para analizar desde Actions
# con cobertura: cargar el token y desactivar "Automatic Analysis" en SonarCloud > Administration > Analysis Method.
$t = Leer-Secreto "SonarCloud token (opcional, Enter para omitir)"
if ($t) { $t | gh secret set SONAR_TOKEN --repo $repo }

gh secret list --repo $repo
gh variable list --repo $repo
Write-Host "Listo. Secrets cargados (los valores no se muestran). Lanzando el pipeline en main..."
gh workflow run CI-CD --ref main --repo $repo
