#!/usr/bin/env bash
# Limpieza completa de recursos del Learner Lab (ELB -> add-on -> clúster -> logs/dashboard/alarmas)
set -uo pipefail
cd "$(dirname "$0")/.." && source scripts/env.sh
kubectl delete ns trafico tienda-staging tienda-prod --ignore-not-found --wait=true
kubectl delete svc kiali-lb grafana-lb -n istio-system --ignore-not-found
istioctl uninstall --purge -y
kubectl delete ns istio-system --ignore-not-found
aws eks delete-addon --cluster-name "$CLUSTER" --addon-name amazon-cloudwatch-observability || true
sleep 60   # tiempo para que AWS elimine los balanceadores
eksctl delete cluster -f cluster/cluster.yaml --wait --disable-nodegroup-eviction
for lg in $(aws logs describe-log-groups --query "logGroups[?contains(logGroupName,'$CLUSTER')].logGroupName" --output text); do
  echo "Eliminando log group $lg"; aws logs delete-log-group --log-group-name "$lg"
done
aws cloudwatch delete-dashboards --dashboard-names TiendaPerritos-EFT || true
aws cloudwatch delete-alarms --alarm-names $(aws cloudwatch describe-alarms --alarm-name-prefix tienda- --query 'MetricAlarms[].AlarmName' --output text) 2>/dev/null || true
bash scripts/98-verificar-limpieza.sh
