#!/usr/bin/env bash
# Variables comunes y PATH de herramientas instaladas con winget (Git Bash en Windows)
W="${LOCALAPPDATA:-}/Microsoft/WinGet/Packages"
export PATH="$PATH:$W/eksctl.eksctl_Microsoft.Winget.Source_8wekyb3d8bbwe:$W/Helm.Helm_Microsoft.Winget.Source_8wekyb3d8bbwe/windows-amd64:$W/Istio.Istio_Microsoft.Winget.Source_8wekyb3d8bbwe/istio-1.32.0/bin"
export CLUSTER="${CLUSTER:-eft-tienda}" AWS_REGION="${AWS_REGION:-us-east-1}" AWS_DEFAULT_REGION="${AWS_REGION:-us-east-1}"
export MSYS_NO_PATHCONV=1
