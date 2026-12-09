# Frontend estático servido por NGINX sin privilegios (usuario 101, puerto 8080)
FROM nginxinc/nginx-unprivileged:mainline-alpine AS runtime

# Parches de seguridad del sistema base (Trivy corta el pipeline con CVE HIGH/CRITICAL corregibles)
USER root
RUN apk upgrade --no-cache

ENV PRODUCTOS_URL=http://productos:3001 \
    PEDIDOS_URL=http://pedidos:3002 \
    NGINX_ENVSUBST_FILTER="_URL$"

COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY public/ /usr/share/nginx/html/
# Archivos copiados quedan de root (solo lectura para el usuario 101 que ejecuta NGINX)

USER 101
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
