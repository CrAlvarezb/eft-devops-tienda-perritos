#!/usr/bin/env bash
# AWS CloudWatch: Container Insights (métricas + logs con Fluent Bit), filtro de métricas de errores,
# dashboard personalizado "TiendaPerritos-EFT" y alarmas.
set -euo pipefail
cd "$(dirname "$0")/.." && source scripts/env.sh

# 1) Add-on administrado de EKS (usa los permisos del LabRole de los nodos)
if ! aws eks describe-addon --cluster-name "$CLUSTER" --addon-name amazon-cloudwatch-observability >/dev/null 2>&1; then
  aws eks create-addon --cluster-name "$CLUSTER" --addon-name amazon-cloudwatch-observability
fi
aws eks wait addon-active --cluster-name "$CLUSTER" --addon-name amazon-cloudwatch-observability
kubectl get pods -n amazon-cloudwatch

# Los log groups aparecen cuando Fluent Bit envía el primer evento
for i in $(seq 1 30); do
  aws logs describe-log-groups --log-group-name-prefix "/aws/containerinsights/$CLUSTER/application" --query 'logGroups[0].logGroupName' --output text | grep -q application && break
  sleep 10
done
for lg in application dataplane host performance; do
  aws logs put-retention-policy --log-group-name "/aws/containerinsights/$CLUSTER/$lg" --retention-in-days 7 2>/dev/null || true
done

# 2) Métrica a partir de logs: errores de aplicación en producción (logs JSON de los microservicios)
aws logs put-metric-filter \
  --log-group-name "/aws/containerinsights/$CLUSTER/application" \
  --filter-name tienda-prod-errores \
  --filter-pattern '{ ($.kubernetes.namespace_name = "tienda-prod") && ($.log = "*\"level\":\"error\"*") }' \
  --metric-transformations metricName=ErroresAplicacion,metricNamespace=TiendaPerritos/Aplicacion,metricValue=1,defaultValue=0

# 3) Alarmas
alarma() { # nombre descripcion namespace metrica estadistica umbral comparacion dims...
  local n=$1 d=$2 ns=$3 m=$4 s=$5 u=$6 c=$7; shift 7
  aws cloudwatch put-metric-alarm --alarm-name "$n" --alarm-description "$d" --namespace "$ns" --metric-name "$m" \
    --statistic "$s" --period 60 --evaluation-periods 3 --datapoints-to-alarm 2 --threshold "$u" \
    --comparison-operator "$c" --treat-missing-data notBreaching ${1:+--dimensions "$@"}
}
for svc in productos pedidos; do
  alarma "tienda-prod-$svc-cpu-alta" "CPU del pod $svc > 80% del límite" ContainerInsights pod_cpu_utilization_over_pod_limit Average 80 GreaterThanThreshold \
    Name=ClusterName,Value=$CLUSTER Name=Namespace,Value=tienda-prod Name=PodName,Value=$svc
  alarma "tienda-prod-$svc-reinicios" "Reinicios de contenedores de $svc" ContainerInsights pod_number_of_container_restarts Maximum 2 GreaterThanThreshold \
    Name=ClusterName,Value=$CLUSTER Name=Namespace,Value=tienda-prod Name=PodName,Value=$svc
done
alarma tienda-prod-errores-aplicacion "Más de 10 errores de aplicación por minuto en producción" TiendaPerritos/Aplicacion ErroresAplicacion Sum 10 GreaterThanThreshold
alarma tienda-prod-disponibilidad "Algún servicio de producción no respondió a la sonda sintética" TiendaPerritos/Disponibilidad Disponible Minimum 1 LessThanThreshold Name=Servicio,Value=productos
alarma tienda-cicd-aceptacion-fallida "Fallaron las pruebas de aceptación en staging" TiendaPerritos/CICD PruebasAceptacionFallidos Sum 0 GreaterThanThreshold Name=Ambiente,Value=staging
aws cloudwatch describe-alarms --alarm-name-prefix tienda- --query 'MetricAlarms[].[AlarmName,StateValue]' --output table
# 4) Dashboard personalizado (incluye el widget con las alarmas)
ARNS=$(aws cloudwatch describe-alarms --alarm-name-prefix tienda- --query 'MetricAlarms[].AlarmArn' --output json | tr -d '\n ')
sed -e "s/__CLUSTER__/$CLUSTER/g" -e "s/__REGION__/$AWS_REGION/g" -e "s|\"alarms\": \[\]|\"alarms\": $ARNS|" cloudwatch/dashboard.json > .dashboard.tmp.json
aws cloudwatch put-dashboard --dashboard-name TiendaPerritos-EFT --dashboard-body file://.dashboard.tmp.json
rm -f .dashboard.tmp.json

echo "Dashboard: https://$AWS_REGION.console.aws.amazon.com/cloudwatch/home?region=$AWS_REGION#dashboards/dashboard/TiendaPerritos-EFT"
