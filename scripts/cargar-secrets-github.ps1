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
if ($SoloAws) { Write-Host "Credenciales AWS actualizadas en GitHub."; exit 0 }

# --- Docker Hub ---
$usuario = Read-Host "Usuario de Docker Hub (en minúsculas)"
gh variable set DOCKERHUB_USERNAME --body $usuario.ToLower() --repo $repo
(Leer-Secreto "Docker Hub Access Token (Account settings > Personal access tokens, permiso Read & Write)") | gh secret set DOCKERHUB_TOKEN --repo $repo

# --- SonarCloud y Snyk ---
(Leer-Secreto "SonarCloud token (My Account > Security > Generate token)") | gh secret set SONAR_TOKEN --repo $repo
(Leer-Secreto "Snyk token (Account settings > Auth Token)") | gh secret set SNYK_TOKEN --repo $repo

gh secret list --repo $repo
gh variable list --repo $repo
Write-Host "Listo. Secrets cargados (los valores no se muestran)."
