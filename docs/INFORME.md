# Informe técnico · EFT Ingeniería DevOps (DOY0101) · Tienda Perritos

**Integrantes:** Cristian Alvarez B. (`CrAlvarezb`) · Cristian Caceres G. (`cristianzintro`)
**Repositorio:** https://github.com/CrAlvarezb/eft-devops-tienda-perritos
**Entorno cloud:** AWS Academy Learner Lab (us-east-1): Amazon EKS `eft-tienda`, Amazon ECR, Amazon CloudWatch

---

## 1. Resumen

Se automatizó el ciclo de vida completo de **Tienda Perritos**, una aplicación de microservicios construida durante el semestre (EP1: ramas y GitFlow, EP2: contenedores, pruebas y seguridad, EP3: EKS con Istio y CloudWatch), integrando todo en un solo repositorio:

- **Control de versiones:** Git Flow con `main` y `develop` protegidas, ramas `feature/*` y `hotfix/*`, PRs con plantillas, issues, CODEOWNERS y convenciones validadas por el pipeline.
- **CI:** pruebas unitarias (en el runner y **dentro del contenedor**), SonarCloud, Snyk/npm audit, Gitleaks, Trivy (secretos, IaC e imágenes), CodeQL y Dependency Review. **Cualquier hallazgo crítico corta el flujo.**
- **CD:** imágenes etiquetadas con el SHA en Amazon ECR (Docker Hub opcional) → **staging** en EKS → **pruebas de aceptación** → **aprobación manual** → **producción** con pruebas de humo, rollback automático y release versionado.
- **Plataforma:** Kubernetes (EKS) + **Istio** (mTLS STRICT, autorización zero-trust, reintentos, timeouts y circuit breaker), HPA, PDB, contenedores no root y de solo lectura.
- **Observabilidad:** Kiali, Prometheus, Grafana (dashboard propio), **CloudWatch** Container Insights, métrica de errores desde logs, sonda sintética de disponibilidad, métricas del pipeline (DORA, duración y cobertura), dashboard `TiendaPerritos-EFT` y alarmas.

```mermaid
flowchart LR
  A[feature/* hotfix/*] -->|PR + CI| B[develop]
  B -->|PR de liberación + aprobación| C[main]
  C --> D[CI: pruebas · SonarCloud · Snyk · Gitleaks · Trivy · CodeQL]
  D --> E[(ECR :sha)]
  E --> F[staging EKS] --> G{Pruebas de aceptación}
  G -->|OK| H{Aprobación production}
  H --> I[producción EKS] --> J{Humo}
  J -->|falla| K[rollback automático]
  J -->|OK| L[release v1.0.N + métricas DORA en CloudWatch]
```

## 2. Arquitectura de la aplicación

| Servicio | Imagen | Puerto | Responsabilidad |
|---|---|---|---|
| `frontend` | `nginx-unprivileged:mainline-alpine` (uid 101) | 8080 | Interfaz web (productos, pedidos y alerta de stock bajo). |
| `productos` | `node:22-alpine` (usuario `node`) | 3001 | CRUD, búsqueda, `stock-bajo`, descuento atómico de stock. |
| `pedidos` | `node:22-alpine` (usuario `node`) | 3002 | Pedidos: llama a `productos` (servicio a servicio, mTLS) y guarda el pedido. |
| `mysql` | `mysql:8.4` (uid 999) | 3306 | Persistencia. |

Rutas en Istio (`VirtualService tienda`): `/api/productos` → productos (timeout 5 s, 2 reintentos), `/api/pedidos` → pedidos (timeout 10 s), `/` → frontend. Cada microservicio expone `/metrics` (Prometheus) y escribe logs JSON de una línea que CloudWatch Logs Insights indexa por campo.

## 3. Control de versiones y flujo colaborativo (IE1, IE2, IE3, IE5)

La comparación de modelos (Git Flow, GitHub Flow, trunk-based, GitLab Flow y Release Flow), la justificación de Git Flow y las convenciones están en [ESTRATEGIA-RAMAS.md](ESTRATEGIA-RAMAS.md).

### 3.1 Protección de ramas y environments

![Gobernanza en GitHub](capturas/12-github-gobernanza.png)

- `main`: PR obligatorio con **1 aprobación** y **CODEOWNERS**, 9 checks requeridos (convenciones, pruebas, seguridad, imágenes ×3, CodeQL, SonarCloud), conversaciones resueltas, sin force-push ni borrado.
- `develop`: PR obligatorio y los mismos checks.
- Environments: `staging` (solo ramas protegidas) y `production` (**revisor obligatorio**).
- Seguridad del repositorio: Secret Scanning + **Push Protection**, alertas de Dependabot y actualizaciones automáticas de seguridad.

### 3.2 Historia de PRs (trazabilidad)

| PR / Issue | Rama → base | Propósito | Qué demostró |
|---|---|---|---|
| #1 | `feature/microservicios-docker` → develop | Microservicios, Dockerfiles y Compose | Commits atómicos con Conventional Commits. |
| #2 | `feature/kubernetes-istio-cloudwatch` → develop | EKS, kustomize, Istio, observabilidad | IaC versionada. |
| #3 | `feature/pipeline-ci-cd` → develop | Pipeline CI/CD | **SonarCloud bloqueó el PR** (acciones sin fijar por SHA, `npx` con scripts) y **Trivy bloqueó la imagen** (105 CVE HIGH/CRITICAL en la base NGINX). Se corrigió en la misma rama hasta quedar en verde. |
| #4 → #5 | `feature/alerta-stock-bajo` → develop | Nueva funcionalidad (issue #4) | **SonarCloud** (promesa sin manejar, contraste) y **CodeQL** (falta de *rate limiting*) bloquearon el PR; se agregó `express-rate-limit` y un módulo común. |
| #6 | `feature/documentacion-eft` → develop | Documentación técnica | — |
| #7 | `develop` → main | **Liberación** v1.0 | El Quality Gate sobre todo el código detectó *API traversal* y promesas sin manejar → **bloqueado** hasta integrar #8. Requiere **aprobación** para el merge. |
| #8 | `feature/calidad-sonarcloud` → develop | Corrección de hallazgos de la liberación | Quality Gate OK. |
| #9 → #10 | `hotfix/respuesta-json-malformado` → main | **Hotfix** de un error en producción (HTML ante JSON malformado) | Reproducido en producción, corregido con pruebas unitarias y de aceptación, desplegado por el CD (release v1.0.26). |
| #11 | `feature/evidencias-informe` → develop | Informe y evidencias | SonarCloud detectó *path traversal* y *argument injection* en la herramienta de capturas; se rediseñó. |
| #13 | `main` → develop | **Back-merge** del hotfix | Sincroniza `develop` con producción (Git Flow). |

![Historial Git](capturas/11-git-historial.png)

Comandos usados en el flujo (resumen):

```bash
git switch develop && git pull
git switch -c feature/alerta-stock-bajo
git add services/productos && git commit -m "feat(productos): endpoint /api/productos/stock-bajo ..."
git push -u origin feature/alerta-stock-bajo
gh pr create --base develop --title "feat(productos): alerta de stock bajo"
gh pr checks 5                      # esperar CI en verde
gh pr merge 5 --merge               # integra en develop
gh pr create --base main --head develop --title "release: v1.0 ..."
git switch -c hotfix/respuesta-json-malformado   # desde la base de producción
gh pr create --base main --title "hotfix: respuesta 400 JSON ante JSON malformado"
gh pr create --base develop --head main --title "chore: back-merge del hotfix"
```

**Cadena de trazabilidad:** issue → rama → commits → PR (revisión + checks) → run de Actions → imagen `tienda-*:<sha>` en ECR → Deployment con `kubernetes.io/change-cause` y anotación `tienda.cl/version=<sha>` → release `v1.0.<run>` → versión visible en la cabecera de la app.

![Trazabilidad de imágenes](capturas/09-trazabilidad-imagenes.png)

## 4. Contenedores (IE6)

Buenas prácticas aplicadas en los Dockerfiles ([productos](../services/productos/Dockerfile), [pedidos](../services/pedidos/Dockerfile), [frontend](../services/frontend/Dockerfile)):

- **Multi-etapa**: `test` (dependencias de desarrollo, lint y pruebas) y `runtime` (solo producción, `npm ci --omit=dev --ignore-scripts`, sin npm/yarn/corepack).
- **No root** (`node` / uid 101), `HEALTHCHECK`, `.dockerignore` en modo lista blanca y archivos copiados de solo lectura.
- `apk upgrade` en la base: la imagen inicial tenía **105 CVE HIGH/CRITICAL** que Trivy bloqueó; tras el parche quedaron **0 corregibles**.
- En Compose y K8s: `read_only`/`readOnlyRootFilesystem`, `no-new-privileges`/`allowPrivilegeEscalation: false`, `cap_drop: ALL`, `seccomp RuntimeDefault`, límites de CPU y memoria.
- SBOM SPDX y atestación de procedencia (*provenance*) en cada publicación.

## 5. Pruebas automatizadas (IE7)

| Nivel | Dónde | Resultado |
|---|---|---|
| Unitarias + cobertura | Job `Pruebas unitarias` (runner) | productos 15 pruebas (≈95 % líneas), pedidos 8 pruebas (≈100 %). |
| Unitarias **dentro del contenedor** | Job `Docker build` → `docker run tienda-*:test` | Mismas suites sobre la imagen de pruebas. |
| Humo de imagen | Job `Docker build` (frontend) | Healthcheck y HTML servido. |
| **Aceptación end-to-end** | Job `Pruebas de aceptación` contra **staging** vía Istio | 7 escenarios: frontend, salud + MySQL, catálogo/búsqueda, stock bajo, JSON malformado, **403 de la AuthorizationPolicy** y flujo completo producto → pedido → stock → limpieza. |
| Humo en producción | Job `CD producción` (`SMOKE=1`) | Si falla → **rollback automático**. |

![Pruebas de aceptación en EKS](capturas/05-pruebas-aceptacion-eks.png)

## 6. Pipeline CI/CD y despliegue automático (IE4, IE9)

El detalle de cada job está en el [README](../README.md#pipeline-cicd-githubworkflowsci-cdyml). Puntos clave:

- **Disparadores:** push a `develop` y `main`, PR a `main` y `develop`, y ejecución manual.
- **Bloqueos:** `publicar` depende de `imagenes`, `sonarcloud` y `seguridad`. El CD depende de `publicar`, producción depende de la aceptación en staging y de la **aprobación del environment**.
- **Despliegue declarativo** ([scripts/ci/desplegar.sh](../scripts/ci/desplegar.sh)): crea el namespace con inyección de Istio y el secret de MySQL **dentro del clúster** (nunca en Git), fija la imagen por SHA con `kustomize edit set image`, valida con `kubectl apply --dry-run=server`, aplica y espera el `rollout status` de cada Deployment.
- **Credenciales:** solo como *GitHub Secrets* (AWS del Learner Lab, tokens opcionales). Los Learner Lab no permiten crear roles IAM, así que no se usa OIDC (ver §11).
- **Registro:** Amazon ECR con `scanOnPush`. Docker Hub queda como espejo opcional (se activa al cargar `DOCKERHUB_TOKEN`).

Estado en EKS tras el despliegue (staging y producción):

![Producción en EKS](capturas/06-kubernetes-produccion.png)
![Staging en EKS](capturas/07-kubernetes-staging.png)

### 6.1 Ejecuciones reales del CD

| Run | Evento | Resultado | Release |
|---|---|---|---|
| [48428121053](https://github.com/CrAlvarezb/eft-devops-tienda-perritos/actions/runs/48428121053) | `workflow_dispatch` en main (liberación #7) | CI → ECR → staging → aceptación ✔ → **aprobación** → producción → humo ✔ | `v1.0.23` (commit `cedb051`) |
| [48433287153](https://github.com/CrAlvarezb/eft-devops-tienda-perritos/actions/runs/48433287153) | push a main (hotfix #10) | Igual, en 8 min | `v1.0.26` (commit `42a6eb1`) |
| [48427387066](https://github.com/CrAlvarezb/eft-devops-tienda-perritos/actions/runs/48427387066) | push a main antes de cargar credenciales AWS | CI ✔; el CD no pudo desplegar sin credenciales → se corrigió la condición del job en el hotfix | — |

`kubectl rollout history` registra en cada revisión el run y el commit que la desplegó, y la imagen de cada Deployment es `tienda-*:<sha>`:

![CD a producción y releases](capturas/14-cd-produccion-releases.png)

## 7. Escalabilidad y seguridad en la entrega (IE8)

**Escalabilidad y disponibilidad**
- `HorizontalPodAutoscaler` por CPU (70 %): staging 1–2 y producción 2–5 réplicas; `PodDisruptionBudget`; `RollingUpdate` con `maxUnavailable: 0`; probes de arranque, disponibilidad y vida.
- Balanceo: ELB → Istio Ingress Gateway → Envoy (balanceo entre réplicas), reintentos, timeouts y **circuit breaker** (`outlierDetection`).
- Nodo: grupo gestionado de 2 a 4 `t3.large`.

Prueba de carga ([k8s/plataforma/prueba-carga.yaml](../k8s/plataforma/prueba-carga.yaml)): el HPA escaló `productos` de **2 a 4 réplicas** al superar el 70 % de CPU.

![HPA escalando](capturas/13-hpa-autoescalado.png)

**Seguridad en el pipeline:** SonarCloud (Quality Gate), Snyk, npm audit, Dependency Review, Gitleaks, Trivy (secretos, IaC e imágenes), CodeQL, acciones fijadas por SHA, `npm --ignore-scripts`, permisos mínimos del `GITHUB_TOKEN`, secrets y environments protegidos.

**Seguridad en ejecución:** mTLS STRICT, `AuthorizationPolicy` *deny-by-default* (solo `pedidos` puede descontar stock y solo los servicios llegan a MySQL), *rate limiting* por pod, `automountServiceAccountToken: false` y contenedores restringidos.

![Seguridad Istio](capturas/08-istio-seguridad.png)

## 8. Orquestación (IE10)

- **Kubernetes (EKS)** con kustomize (`base` + overlays `staging`/`production`): 4 Deployments por ambiente, Services, HPA, PDB, ConfigMap generado desde `db/init.sql` y Secret creado en el clúster.
- **Istio** como malla: Gateway compartido, ruteo por host (staging: `staging.tienda.local`, producción: `*`), VirtualServices, DestinationRules y políticas de seguridad.
- **Docker Compose** para desarrollo: red privada, volumen, dependencias por *healthcheck* y hardening.

## 9. Monitoreo, logging y métricas (IE12)

| Fuente | Métricas | Dónde se ve |
|---|---|---|
| Container Insights | CPU y memoria por pod, pods en ejecución, reinicios, nodos | Dashboard CloudWatch `TiendaPerritos-EFT` |
| Logs JSON → filtro de métricas | `TiendaPerritos/Aplicacion · ErroresAplicacion` | Dashboard y alarma |
| Sonda sintética (CronJob) | `TiendaPerritos/Disponibilidad · Disponible, LatenciaMs` | Dashboard y alarma de disponibilidad |
| Pipeline | `TiendaPerritos/CICD · DuracionCIMinutos, CoberturaPruebas, EjecucionesCI, Despliegues*, PruebasAceptacion*, LeadTimeMinutos` | Dashboard y resumen de cada run |
| Istio + app (Prometheus) | Solicitudes/s, tasa de éxito, 4xx/5xx, latencia p95, pedidos, ventas, rechazos | Grafana "Tienda Perritos - Producción" y Kiali |
| Logs Insights | Últimos errores/warnings por servicio y códigos HTTP del ingress | Widgets de log del dashboard |

![CPU por microservicio](capturas/20-cw-cpu-pods.png)
![Memoria por microservicio](capturas/21-cw-memoria-pods.png)
![Disponibilidad y latencia](capturas/22-cw-disponibilidad.png)
![Pods en ejecución](capturas/23-cw-pods-running.png)

Métricas del propio pipeline (publicadas por los jobs en `TiendaPerritos/CICD`): despliegues y pruebas de aceptación por resultado, cobertura (productos 98,3 %), duración del CI y lead time de commit a producción.

![CI/CD despliegues](capturas/24-cw-cicd-despliegues.png)
![CI/CD calidad y tiempos](capturas/25-cw-cicd-calidad.png)

**Alarmas:** CPU alta y reinicios por servicio, errores de aplicación, disponibilidad de producción y pruebas de aceptación fallidas.

![Alarmas y auditoría](capturas/10-cloudwatch-alarmas-auditoria.png)

Uso para decisiones: el lead time y la tasa de fallos de despliegue indican la salud del proceso; la cobertura y la duración del CI muestran la deuda de pruebas y el costo del pipeline; CPU, HPA y latencia orientan el dimensionamiento (requests/limits y réplicas); los errores y la disponibilidad disparan alarmas y, en el CD, el rollback.

## 10. Cumplimiento y auditoría automatizada (IE13)

| Control automatizado | Herramienta / mecanismo | Referencia normativa |
|---|---|---|
| Revisión obligatoria, CODEOWNERS, checks requeridos, sin force-push | Branch protection | ISO/IEC 27001 A.8.32 (gestión de cambios), NIST SSDF PO.3 / PS.1 |
| Aprobación para producción y despliegue solo desde ramas protegidas | GitHub Environments | ISO/IEC 27001 A.8.31 (separación de ambientes), SOC 2 CC8.1 |
| Quality Gate de calidad y seguridad | SonarCloud | OWASP ASVS, ISO/IEC 25010 |
| SAST | CodeQL `security-extended` | OWASP Top 10 (A01, A03, A04), NIST SSDF PW.7 |
| Dependencias vulnerables | Snyk, npm audit, Dependency Review, Dependabot | OWASP Top 10 A06, NIST SSDF RV.1 |
| Secretos en código e historial | Gitleaks, Trivy, Secret Scanning + Push Protection | OWASP Top 10 A02/A07, CIS Controls 3 |
| Configuración segura de contenedores y K8s | Trivy misconfig, securityContext restringido, Pod Security `restricted` (warn) | CIS Docker Benchmark, CIS Kubernetes Benchmark |
| Vulnerabilidades de imágenes | Trivy image (bloqueante), ECR scan on push | CIS Controls 7, NIST SP 800-190 |
| Inventario y procedencia | SBOM SPDX + provenance BuildKit, acciones fijadas por SHA | SLSA, EO 14028 / NIST SSDF PS.3 |
| Cifrado y control de acceso entre servicios | Istio mTLS STRICT + AuthorizationPolicy | NIST SP 800-207 (Zero Trust) |
| Registro de auditoría | Logs `audit`/`api`/`authenticator` de EKS en CloudWatch, historial de Actions y deployments | ISO/IEC 27001 A.8.15 (registros) |
| Monitoreo y alertas | Alarmas CloudWatch | ISO/IEC 27001 A.8.16 |

### Hallazgos reales que el pipeline detuvo

| Dónde | Herramienta | Hallazgo | Corrección |
|---|---|---|---|
| PR #3 | SonarCloud | 22 vulnerabilidades: acciones sin fijar por SHA, `npx`/`npm ci` con scripts de ciclo de vida | Acciones fijadas por SHA, `--ignore-scripts`, Snyk CLI oficial |
| PR #3 | Trivy image | 105 CVE HIGH/CRITICAL en la imagen base del frontend (incluido NGINX) | `apk upgrade` y NGINX mainline → 0 corregibles |
| PR #5 | CodeQL | `js/missing-rate-limiting` | `express-rate-limit` en un módulo común |
| PR #5 | SonarCloud | Promesa sin manejar, contraste insuficiente, duplicación 4,6 % | `await`, colores accesibles, refactor |
| PR #7 | SonarCloud | *API traversal* (`jssecurity:S7044`), 6 promesas sin manejar, COPY con dueño no root | Validación y `encodeURIComponent` del ID, `.catch`, archivos de root |
| Producción | Prueba manual + issue #9 | Respuesta HTML ante JSON malformado | Hotfix #10 con pruebas |

## 11. Decisiones y limitaciones del entorno (Learner Lab)

- **Sin IAM nuevos:** el clúster y los nodos usan `LabRole`; no hay proveedor OIDC, por lo que GitHub Actions usa credenciales temporales del Lab como secrets (expiran cada ~4 h; se renuevan con `scripts/cargar-secrets-github.ps1 -SoloAws`).
- **MySQL con `emptyDir`:** el driver EBS CSI requiere un rol IAM propio. Es una producción *simulada*: los datos se reinician si el pod de MySQL se recrea (el pipeline no lo reinicia en cada despliegue).
- **HTTP sin TLS en el ELB:** no hay dominio ni certificado ACM. El tráfico interno sí va cifrado con mTLS de Istio.
- **Registro:** se priorizó Amazon ECR (lo leen los nodos con LabRole). Docker Hub está integrado y se activa con su token.
- **Aprobaciones:** las reglas exigen la revisión de otra persona en `main`. Durante la entrega, las liberaciones (#7, #10) las integró el integrante administrador con su autorización explícita (queda registrado en GitHub), y el despliegue a producción lo aprobó el revisor del environment `production` (`scripts/aprobar-produccion.ps1` equivale al botón *Review deployments*).
- **Costos:** `scripts/99-limpieza.sh` elimina el clúster, los balanceadores, los log groups, el dashboard y las alarmas, y `98-verificar-limpieza.sh` comprueba que no queden recursos con costo.

## 12. Acceso en vivo (mientras el clúster esté activo)

- Aplicación (producción): `http://<ELB istio-ingressgateway>/`
- Staging: `curl -H "Host: staging.tienda.local" http://<ELB>/`
- Kiali: `http://<ELB kiali-lb>/kiali` · Grafana: `http://<ELB grafana-lb>/d/tienda-perritos`
- CloudWatch: consola → Dashboards → `TiendaPerritos-EFT`

```bash
kubectl -n istio-system get svc istio-ingressgateway kiali-lb grafana-lb
```

## 13. Uso de inteligencia artificial

Se usó un asistente de IA como apoyo para revisar configuraciones, interpretar los hallazgos de las herramientas de calidad y seguridad y redactar parte de la documentación. Los integrantes ejecutaron, revisaron y validaron cada componente y decisión. Las conclusiones y reflexiones siguientes son de autoría de los integrantes.

## 14. Conclusiones del equipo

La integración continua y el despliegue continuo de CI/CD permite transformar el desarrollo manual en un proceso repetible, auditado y seguro. A lo largo del proyecto se comprobó que establecer controles automatizados desde la creación de ramas y pull requests evita que errores de código, malas configuraciones de infraestructura o vulnerabilidades lleguen a producción. Asimismo, la combinación de Kubernetes con Istio y herramientas de observabilidad facilitó la operación de los microservicios bajo un enfoque Zero Trust, asegurando disponibilidad mediante autoescalado y la capacidad de respuesta rápida ante fallos, tales como quedó demostrado durante la resolución y el despliegue del hotfix en producción.

## 15. Reflexiones individuales

**Cristian Alvarez B.**

El desarrollo de este proyecto me permitió comprender en la práctica cómo se conectan todas las etapas de un ciclo de DevOps real, desde la gestión ordenada de las ramas en Git Flow hasta el despliegue automatizado en AWS EKS, enfrentar los bloqueos reales del pipeline como las vulnerabilidades detectadas por Trivy o los hallazgos de calidad y seguridad de SonarQube y CodeQL. Demostró que la seguridad debe integrarse desde el inicio del desarrollo y no como una revisión final. Además, trabajar con las restricciones propias de AWS Academy exigió buscar soluciones prácticas para gestionar credenciales temporales y mantener una trazabilidad completa de cada versión desplegada.

**Cristian Caceres G.**

Implementar esta solución reforzó la importancia del trabajo colaborativo, estructurado y de la automatización en la entrega del software, el uso de revisión obligatoria, prueba automatizada en distintos niveles y entornos separados de staging y producción aportó confianza al momento de liberar cambios y corregir incidentes sin afectar la disponibilidad del servicio. Por otro lado, configurar la observabilidad con métricas de pipeline y de la aplicación permitió visualizar el impacto real de cada despliegue, entendiendo que operar un sistema en la nube requiere monitoreo constante para tomar decisiones informadas.
