#!/usr/bin/env bash
# Instala Istio (perfil demo: istiod + ingress/egress gateways) y el Gateway compartido de la Tienda
set -euo pipefail
cd "$(dirname "$0")/.." && source scripts/env.sh
istioctl x precheck
istioctl install --set profile=demo -y
kubectl apply -f k8s/plataforma/gateway.yaml
kubectl apply -f k8s/plataforma/sonda-disponibilidad.yaml      # sonda sintética -> CloudWatch
kubectl apply -f k8s/plataforma/generador-trafico.yaml         # tráfico continuo para Kiali/Grafana/CloudWatch
kubectl -n istio-system get pods,svc
istioctl version
