# Política de seguridad

## Controles automatizados en el ciclo de vida

| Etapa | Control | Herramienta | Corta el pipeline |
|---|---|---|---|
| PR / push | Calidad, bugs, code smells, hotspots, cobertura (Quality Gate) | SonarCloud | Sí (`sonar.qualitygate.wait=true`) |
| PR / push | Vulnerabilidades en dependencias (≥ HIGH) | Snyk, `npm audit`, Dependency Review | Sí |
| PR / push | Secretos en el código y en todo el historial | Gitleaks, Trivy (secret), GitHub Secret Scanning + Push Protection | Sí |
| PR / push | Malas configuraciones en Dockerfiles y manifiestos K8s (≥ HIGH) | Trivy (misconfig) | Sí |
| PR / push | Análisis semántico (SAST) | CodeQL (security-extended) | Alertas en *Security* |
| Imagen | CVEs del sistema operativo y librerías (≥ HIGH con parche) | Trivy image | Sí |
| Imagen | SBOM SPDX + atestación de procedencia | anchore/sbom-action, BuildKit provenance | — |
| Semanal | Actualización de dependencias | Dependabot (npm, Docker, Actions) | — |
| Despliegue | Aprobación manual para producción | GitHub Environments (`production`) | Sí |
| Ejecución | mTLS STRICT + AuthorizationPolicy deny-by-default | Istio | — |
| Ejecución | Contenedores no root, FS de solo lectura, sin capacidades | securityContext K8s | — |
| Auditoría | Logs de auditoría del plano de control de EKS | CloudWatch Logs | — |

## Reporte de vulnerabilidades

Abre un *security advisory* privado en la pestaña **Security** del repositorio. No publiques detalles en issues públicos.
