#!/usr/bin/env bash
# Ejecuta una consulta de CloudWatch Logs Insights y muestra el resultado en tabla
# Uso: logs_insights.sh <log-group> <minutos> "<consulta>"
source "$(dirname "$0")/../env.sh"
END=$(date +%s); START=$((END - $2*60))
QID=$(aws logs start-query --log-group-name "$1" --start-time $START --end-time $END --query-string "$3" --query queryId --output text)
for i in $(seq 1 30); do
  ST=$(aws logs get-query-results --query-id "$QID" --query status --output text)
  [[ "$ST" = "Complete" ]] && break; sleep 2
done
aws logs get-query-results --query-id "$QID" --output json | python -I -c '
import json,sys
d=json.load(sys.stdin); rows=[{f["field"]:f["value"] for f in r if not f["field"].startswith("@ptr")} for r in d["results"]]
print("estado:", d["status"], "| registros escaneados:", int(d["statistics"]["recordsScanned"]), "| resultados:", len(rows))
for r in rows: print(" | ".join(str(v)[:150] for v in r.values()))'
