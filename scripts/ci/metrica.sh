#!/usr/bin/env bash
# Publica métricas del pipeline (DORA) en CloudWatch: namespace TiendaPerritos/CICD
# Uso: metrica.sh <Metrica> <ambiente> <estado del job: success|failure|cancelled>
set -uo pipefail
METRICA="$1"; AMBIENTE="$2"; ESTADO="$3"
RESULTADO=$([[ "$ESTADO" = "success" ]] && echo exito || echo fallo)
LEAD_MIN=$(( ( $(date +%s) - $(git log -1 --format=%ct 2>/dev/null || date +%s) ) / 60 ))
cat > /tmp/metricas.json <<JSON
[
  {"MetricName": "$METRICA", "Dimensions": [{"Name": "Ambiente", "Value": "$AMBIENTE"}, {"Name": "Resultado", "Value": "$RESULTADO"}], "Value": 1, "Unit": "Count"},
  {"MetricName": "${METRICA}Exitosos", "Dimensions": [{"Name": "Ambiente", "Value": "$AMBIENTE"}], "Value": $([[ "$RESULTADO" = exito ]] && echo 1 || echo 0), "Unit": "Count"},
  {"MetricName": "${METRICA}Fallidos", "Dimensions": [{"Name": "Ambiente", "Value": "$AMBIENTE"}], "Value": $([[ "$RESULTADO" = fallo ]] && echo 1 || echo 0), "Unit": "Count"},
  {"MetricName": "LeadTimeMinutos", "Dimensions": [{"Name": "Ambiente", "Value": "$AMBIENTE"}], "Value": $LEAD_MIN, "Unit": "None"}
]
JSON
aws cloudwatch put-metric-data --namespace "TiendaPerritos/CICD" --metric-data file:///tmp/metricas.json \
  && echo "Métrica $METRICA ($AMBIENTE, $RESULTADO, lead time ${LEAD_MIN} min) publicada en CloudWatch" \
  || echo "::warning::No se pudo publicar la métrica en CloudWatch"
exit 0
