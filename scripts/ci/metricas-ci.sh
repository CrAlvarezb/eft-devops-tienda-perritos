#!/usr/bin/env bash
# Métricas de calidad y desempeño del CI -> resumen del run + CloudWatch (namespace TiendaPerritos/CICD)
#   DuracionCIMinutos, CoberturaPruebas (por servicio), EjecucionesCI (exito/fallo)
set -uo pipefail
INICIO=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID" --jq .run_started_at 2>/dev/null || date -u +%FT%TZ)
DUR=$(( ( $(date -u +%s) - $(date -u -d "$INICIO" +%s) ) ))
DUR_MIN=$(awk "BEGIN{printf \"%.2f\", $DUR/60}")
RAMA="${GITHUB_HEAD_REF:-${GITHUB_REF_NAME:-local}}"
RES=$([[ "${RESULTADO_CI:-success}" = success ]] && echo exito || echo fallo)

declare -A COB
for s in productos pedidos; do
  f="coverage-artifacts/cobertura-$s/lcov.info"
  if [[ -f "$f" ]]; then
    COB[$s]=$(awk -F: '/^LF:/{t+=$2} /^LH:/{h+=$2} END{if(t>0) printf "%.2f", 100*h/t; else print 0}' "$f")
  fi
done

{
  echo "## Métricas del pipeline"
  echo "| Métrica | Valor |"; echo "|---|---|"
  echo "| Rama | \`$RAMA\` |"
  echo "| Resultado CI | $RES |"
  echo "| Duración hasta métricas (min) | $DUR_MIN |"
  for s in "${!COB[@]}"; do echo "| Cobertura de líneas $s | ${COB[$s]} % |"; done
} >> "${GITHUB_STEP_SUMMARY:-/dev/stdout}"

if ! aws sts get-caller-identity >/dev/null 2>&1; then
  echo "::warning::Sin credenciales AWS: métricas solo en el resumen del run"; exit 0
fi
DATOS="[{\"MetricName\":\"DuracionCIMinutos\",\"Value\":$DUR_MIN,\"Unit\":\"None\"},"
DATOS+="{\"MetricName\":\"EjecucionesCI\",\"Dimensions\":[{\"Name\":\"Resultado\",\"Value\":\"$RES\"}],\"Value\":1,\"Unit\":\"Count\"}"
for s in "${!COB[@]}"; do
  DATOS+=",{\"MetricName\":\"CoberturaPruebas\",\"Dimensions\":[{\"Name\":\"Servicio\",\"Value\":\"$s\"}],\"Value\":${COB[$s]},\"Unit\":\"Percent\"}"
done
DATOS+="]"
aws cloudwatch put-metric-data --namespace TiendaPerritos/CICD --metric-data "$DATOS" \
  && echo "Métricas publicadas en CloudWatch: duración ${DUR_MIN} min, resultado $RES" \
  || echo "::warning::No se pudieron publicar métricas en CloudWatch"
exit 0
