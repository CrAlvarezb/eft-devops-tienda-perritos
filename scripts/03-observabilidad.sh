#!/usr/bin/env bash
# Prometheus + Grafana + Kiali (addons de Istio). Kiali y Grafana se exponen con LoadBalancer.
set -euo pipefail
cd "$(dirname "$0")/.." && source scripts/env.sh
kubectl apply -f k8s/observabilidad/prometheus.yaml
kubectl apply -f k8s/observabilidad/grafana.yaml
kubectl apply -f k8s/observabilidad/kiali.yaml
kubectl apply -f k8s/observabilidad/kiali-lb.yaml
kubectl apply -f k8s/observabilidad/grafana-lb.yaml
true
kubectl -n istio-system rollout status deploy/prometheus deploy/grafana deploy/kiali --timeout=300s 2>/dev/null || \
  for d in prometheus grafana kiali; do kubectl -n istio-system rollout status deploy/$d --timeout=300s; done
ESQUEMA="${ESQUEMA:-http}"   # los ELB del Learner Lab no tienen certificado TLS
echo "Kiali:   $ESQUEMA://$(kubectl -n istio-system get svc kiali-lb -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')/kiali"
echo "Grafana: $ESQUEMA://$(kubectl -n istio-system get svc grafana-lb -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')/"

# Dashboard personalizado de Grafana (métricas de Istio + métricas de negocio de los microservicios)
kubectl -n istio-system port-forward svc/grafana 3000:3000 >/dev/null 2>&1 &
PF=$!; sleep 5
curl -fsS -X POST -H 'Content-Type: application/json' --data-binary @grafana/tienda-dashboard.json http://127.0.0.1:3000/api/dashboards/db && echo
kill $PF
