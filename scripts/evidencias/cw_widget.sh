#!/usr/bin/env bash
# Genera un PNG de un widget de CloudWatch con la API get-metric-widget-image
# Uso: cw_widget.sh <salida.png> '<json del widget>'
set -euo pipefail
echo "$2" > .widget.tmp.json
aws cloudwatch get-metric-widget-image --metric-widget file://.widget.tmp.json --output-format png \
  --query MetricWidgetImage --output text | tr -d '\r\n' | base64 -d > "$1"
rm -f .widget.tmp.json
echo "widget: $1 ($(wc -c < "$1") bytes)"
