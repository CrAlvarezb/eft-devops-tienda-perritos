#!/usr/bin/env bash
# Instala Istio (perfil demo: istiod + ingress/egress gateways) y el Gateway compartido de la Tienda
set -euo pipefail
cd "$(dirname "$0")/.." && source scripts/env.sh
istioctl x precheck
istioctl install --set profile=demo -y
kubectl apply -f k8s/plataforma/gateway.yaml
kubectl -n istio-system get pods,svc
istioctl version
