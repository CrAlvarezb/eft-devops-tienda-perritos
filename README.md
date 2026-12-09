# Tienda Perritos · Evaluación Final Transversal · Ingeniería DevOps (DOY0101)

**Integrantes:** Cristian Alvarez B. (`CrAlvarezb`) · Cristian Caceres G. (`cristianzintro`)

Tienda Perritos es una aplicación de **microservicios** (catálogo de productos y pedidos) con su ciclo de vida DevOps automatizado de punta a punta:
**Git Flow** con PRs protegidos → **CI** en GitHub Actions (pruebas, SonarCloud, Snyk, Gitleaks, Trivy, CodeQL) → **imágenes Docker** publicadas en Amazon ECR (y Docker Hub si está configurado) → **CD** a **Amazon EKS** con **Istio** (staging → pruebas de aceptación → aprobación → producción) → **observabilidad** con Kiali, Prometheus, Grafana y **AWS CloudWatch**.

📄 Informe técnico con evidencias: [docs/INFORME.md](docs/INFORME.md) · 🌿 Estrategia de ramas y convenciones: [docs/ESTRATEGIA-RAMAS.md](docs/ESTRATEGIA-RAMAS.md) · 🔐 [SECURITY.md](SECURITY.md)

## Arquitectura

```mermaid
flowchart LR
  dev[Desarrollador] -->|feature/* hotfix/*| gh[(GitHub<br/>main · develop)]
  gh -->|push develop / PR a main| ci[GitHub Actions CI<br/>tests · SonarCloud · Snyk · Gitleaks · Trivy · CodeQL]
  ci -->|imágenes :sha| reg[(Amazon ECR<br/>Docker Hub)]
  reg --> cd[CD: staging → aceptación → aprobación → producción]
  cd --> eks
  subgraph eks[Amazon EKS · eft-tienda · Istio mTLS STRICT]
    ing[Istio Ingress Gateway<br/>ELB] --> fe[frontend<br/>NGINX]
    ing --> prod[productos<br/>Node 22]
    ing --> ped[pedidos<br/>Node 22]
    ped -->|descontar stock| prod
    prod --> db[(MySQL 8.4)]
    ped --> db
  end
  eks --> obs[Kiali · Prometheus · Grafana]
  eks --> cw[CloudWatch<br/>Container Insights · Logs · Dashboard · Alarmas]
  ci -->|métricas DORA / cobertura| cw
```

| Componente | Tecnología | Función |
|---|---|---|
| `services/productos` | Node.js 22, Express 5, mysql2, prom-client | Catálogo, búsqueda, stock bajo y descuento atómico de stock. `/metrics` y logs JSON. |
| `services/pedidos` | Node.js 22, Express 5 | Crea pedidos llamando a productos (servicio a servicio vía Istio) y calcula el total. |
| `services/frontend` | NGINX mainline sin privilegios (uid 101) | Interfaz web con CSP y cabeceras de seguridad. |
| MySQL 8.4 | Imagen oficial | Persistencia (`db/init.sql`). |

## Estructura del repositorio

```
services/{productos,pedidos,frontend}/   Código, pruebas unitarias y Dockerfile multi-etapa (test / runtime)
db/init.sql                              Esquema y datos iniciales
docker-compose.yml                       Entorno local completo con hardening
tests/aceptacion/                        Pruebas end-to-end (se ejecutan en staging antes de producción)
k8s/base, k8s/overlays/{staging,production}  Kustomize: Deployments, HPA, PDB, Istio (VS, DR, mTLS, AuthZ)
k8s/plataforma/                          Gateway, telemetría, sonda de disponibilidad, generador de tráfico
k8s/observabilidad/                      Prometheus, Grafana, Kiali (+ LoadBalancers)
cluster/cluster.yaml                     EKS con eksctl (LabRole, auditoría del plano de control)
cloudwatch/dashboard.json, grafana/      Dashboards personalizados
.github/workflows/                       ci-cd.yml (pipeline completo) y codeql.yml
.github/dependabot.yml, CODEOWNERS, plantillas de PR e issues
scripts/                                 01..04 plataforma, ci/ (despliegue y métricas), 98/99 limpieza
docs/                                    Informe, estrategia de ramas, evidencias y capturas
```

## Ejecución local (Docker Compose)

```bash
cp .env.example .env          # cambiar las contraseñas
docker compose up -d --build --wait
# http://127.0.0.1:8080
cd services/productos && npm ci && npm test     # pruebas unitarias
docker build --target test -t productos:test services/productos && docker run --rm productos:test   # pruebas dentro del contenedor
cd tests/aceptacion && BASE_URL=http://127.0.0.1:8080 npm test   # aceptación (la prueba de Istio solo aplica en EKS)
docker compose down
```

## Pipeline CI/CD ([.github/workflows/ci-cd.yml](.github/workflows/ci-cd.yml))

Se dispara en **cada push a `develop` y `main`** y en **cada pull request a `main` y `develop`**.

| # | Job | Qué hace | Bloquea |
|---|---|---|---|
| 0 | Integraciones configuradas | Reporta qué integraciones tienen secrets. | — |
| 1 | Convenciones de ramas y PR | Valida `feature/*`, `hotfix/*` y título Conventional Commits. | ✔ |
| 2 | Pruebas unitarias (matriz) | ESLint + `node --test` con cobertura LCOV. | ✔ |
| 3 | SonarCloud | Análisis estático y **Quality Gate** (app de SonarCloud en cada PR y, con `SONAR_TOKEN`, desde Actions). | ✔ |
| 4 | Seguridad | `npm audit`, **Snyk**, **Gitleaks** (todo el historial), **Trivy** (secretos + IaC de Dockerfiles y K8s renderizado) y **Dependency Review**. | ✔ |
| 5 | Docker build (matriz) | Build de la etapa `test` → **pruebas unitarias dentro del contenedor** → imagen `runtime` → prueba de humo → **Trivy image** (HIGH/CRITICAL) → SBOM SPDX. | ✔ |
| 6 | Publicar imagen | Solo si todo pasó: push a **Amazon ECR** (escaneo al publicar) y a **Docker Hub** (si hay token), tag = SHA, SBOM y provenance. | — |
| 7 | CD staging | `kustomize` fija la imagen por SHA → `kubectl apply` → espera el rollout. | ✔ |
| 8 | Pruebas de aceptación | End-to-end contra staging vía Istio (incluye verificar el 403 de la AuthorizationPolicy). | ✔ |
| 9 | CD producción | **Aprobación manual** (environment `production`) → despliegue → pruebas de humo → **rollback automático** si fallan → release `v1.0.<run>`. | ✔ |
| 10 | Métricas del pipeline | Duración del CI, cobertura y resultado → resumen del run y CloudWatch. | — |

Además, **CodeQL** (SAST `security-extended`) en cada push y PR, y **Dependabot** semanal (npm, Docker y Actions) hacia `develop`.

### Secrets y variables

```powershell
.\scripts\cargar-secrets-github.ps1          # AWS (desde ~/.aws/credentials), Docker Hub, SonarCloud, Snyk
.\scripts\cargar-secrets-github.ps1 -SoloAws # renovar credenciales del Learner Lab (expiran cada ~4 h)
```

| Nombre | Tipo | Uso |
|---|---|---|
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN` | secret | ECR, EKS y CloudWatch (Learner Lab). |
| `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` | variable / secret | Publicación opcional en Docker Hub. |
| `SONAR_TOKEN` | secret | Análisis SonarCloud desde Actions (con cobertura). |
| `SNYK_TOKEN` | secret | Snyk test. |

## Plataforma en AWS (Learner Lab)

```bash
source scripts/env.sh
bash scripts/01-crear-cluster.sh      # EKS eft-tienda (~20 min)
bash scripts/02-istio.sh              # Istio demo + Gateway + sonda de disponibilidad + tráfico
bash scripts/03-observabilidad.sh     # Prometheus, Grafana (dashboard Tienda), Kiali
bash scripts/04-cloudwatch.sh         # Container Insights, filtro de errores, alarmas, dashboard
# ... el pipeline despliega staging y producción ...
bash scripts/99-limpieza.sh           # borra todo y verifica que no queden costos
```

## Matriz de cumplimiento de la pauta

| IE | Indicador | Evidencia |
|---|---|---|
| IE1 | Modelos de ramificación | [docs/ESTRATEGIA-RAMAS.md §1](docs/ESTRATEGIA-RAMAS.md): Git Flow, GitHub Flow, trunk-based, GitLab Flow y Release Flow, con su aplicabilidad en la nube. |
| IE2 | Repositorio con estrategia justificada | Ramas `main`, `develop`, `feature/*`, `hotfix/*` con protección. Justificación técnica en el mismo documento. |
| IE3 | Flujo colaborativo y trazabilidad | PRs de features y hotfix con issues, CODEOWNERS, revisión y back-merge. Trazabilidad commit → imagen `:sha` → `change-cause` → release (ver [INFORME §3](docs/INFORME.md)). |
| IE4 | Flujo DevOps CI/CD en la nube | `ci-cd.yml`: CI + CD a EKS con environments y aprobación. |
| IE5 | Convenciones y buenas prácticas | Conventional Commits, plantillas de PR e issue, DoD, validación automática de convenciones. |
| IE6 | Contenedores | Dockerfiles multi-etapa, no root, FS de solo lectura, sin npm en runtime, HEALTHCHECK, Compose con hardening, 0 CVE HIGH/CRITICAL corregibles. |
| IE7 | Pruebas automatizadas | Unitarias (cobertura > 95 %) en el runner y dentro del contenedor, humo de imagen y aceptación end-to-end en staging. |
| IE8 | Escalabilidad y seguridad en el pipeline | HPA + PDB + réplicas por overlay, ELB + Istio con reintentos y circuit breaker; Trivy, Snyk, Gitleaks, SonarCloud, CodeQL, secrets protegidos y environments. |
| IE9 | Despliegue automático con trazabilidad | CD por SHA, rollout verificado, rollback automático y releases versionados. |
| IE10 | Orquestación | Kubernetes (EKS) + Istio: balanceo, autoescalado, PDB, probes, mTLS y Compose para desarrollo. |
| IE12 | Métricas y dashboards | CloudWatch `TiendaPerritos-EFT` (CPU/memoria, disponibilidad, errores, duración del CI, cobertura, despliegues, lead time) + Grafana "Tienda Perritos" + Kiali. |
| IE13 | Cumplimiento y auditoría automatizada | Quality Gate, escaneos de seguridad bloqueantes, SBOM, provenance, branch protection, aprobación de producción, auditoría de EKS en CloudWatch, alarmas. |

## Uso de inteligencia artificial

Durante el proyecto se usó un asistente de IA como apoyo para revisar configuraciones, detectar errores y redactar parte de la documentación técnica. Los integrantes revisaron, ejecutaron y validaron cada componente. Las conclusiones y reflexiones del [informe](docs/INFORME.md) las escriben los integrantes.
