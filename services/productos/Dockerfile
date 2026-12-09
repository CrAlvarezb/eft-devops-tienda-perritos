# syntax=docker/dockerfile:1
# Imagen multi-etapa del microservicio "productos":
#   - etapa "test": instala dependencias de desarrollo y ejecuta lint + pruebas unitarias DENTRO del contenedor
#   - etapa "runtime": solo dependencias de producción, usuario sin privilegios (node, uid 1000)
FROM node:22-alpine AS base
# Parches de seguridad del sistema base y eliminación de npm/yarn globales no usados en ejecución
RUN apk upgrade --no-cache
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS test
ENV NODE_ENV=test
RUN npm ci --no-audit --no-fund --ignore-scripts
COPY eslint.config.js ./
COPY src/ ./src/
COPY test/ ./test/
RUN chown -R node:node /app
USER node
CMD ["sh", "-c", "npm run lint && npm run test:coverage"]

FROM base AS runtime
ENV NODE_ENV=production PORT=3001
RUN npm ci --omit=dev --no-audit --no-fund --ignore-scripts && npm cache clean --force \n    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn* /usr/local/bin/yarn*
COPY src/ ./src/
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=3s --retries=3   CMD node -e "require('http').get('http://127.0.0.1:3001/api/productos/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"
CMD ["node", "src/server.js"]
