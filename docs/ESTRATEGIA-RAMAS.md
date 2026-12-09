# Estrategia de ramificación y convenciones del repositorio

## 1. Modelos de ramificación evaluados

| Modelo | Cómo funciona | Ventajas en equipos que trabajan en la nube | Limitaciones | Cuándo conviene |
|---|---|---|---|---|
| **Git Flow** | Ramas permanentes `main` (producción) y `develop` (integración), más ramas temporales `feature/*`, `release/*` y `hotfix/*`. | Separa con claridad lo que está en producción de lo que está en integración. Los hotfix tienen un camino propio y rápido. Encaja con ambientes separados (develop → staging, main → producción) y con aprobaciones por ambiente. | Más ramas y merges. Si las ramas viven mucho tiempo aparecen conflictos. Exige disciplina con los back-merges. | Equipos con liberaciones planificadas, varios ambientes y necesidad de auditar qué llegó a producción. |
| **GitHub Flow** | Una sola rama permanente (`main`). Cada cambio se hace en una rama corta y se integra por PR; se despliega desde `main`. | Muy simple y rápido. Ideal para despliegue continuo de servicios web. Poco costo de coordinación. | No distingue integración de producción. Todo merge a `main` debe poder desplegarse, lo que exige pruebas muy maduras y *feature flags*. | Equipos pequeños con despliegues varias veces al día y buena cobertura automática. |
| **Trunk-Based Development** | Todos integran en `main` (el trunk) al menos una vez al día, con ramas de horas o commits directos detrás de *feature flags*. | Integración continua real: casi sin conflictos de merge y *lead time* mínimo. Es la práctica asociada a los equipos de alto desempeño (DORA). | Requiere CI muy rápido y confiable, *feature flags* y revisión ágil. Es riesgoso con poca experiencia o sin pruebas suficientes. | Equipos experimentados con alta automatización y entrega continua a producción. |
| **GitLab Flow** | GitHub Flow más ramas de ambiente (`staging`, `production`) o de versión; los cambios fluyen “aguas abajo” entre ellas. | Modela los ambientes como ramas, lo que da trazabilidad del promovido entre ambientes. | Mantener varias ramas de ambiente puede duplicar merges. | Cuando el despliegue a cada ambiente se controla por rama. |
| **Release Flow / ramas por versión** | `main` más ramas `release/x.y` de larga vida para dar soporte a varias versiones. | Permite mantener versiones antiguas en paralelo. | Más complejo; hay que aplicar los parches en varias ramas (*cherry-pick*). | Productos instalables con varias versiones soportadas. |

### Por qué elegimos Git Flow (simplificado)

1. **Ambientes en la nube separados**: el proyecto tiene *staging* y *producción* en EKS. `develop` valida continuamente (CI + imágenes `:develop`) y `main` representa lo aprobado para producción. Cada merge a `main` dispara el CD con pruebas de aceptación y aprobación manual.
2. **Camino explícito para incidentes**: el `hotfix/*` sale de `main` y vuelve a `main` sin arrastrar funcionalidades a medio terminar de `develop`. Lo demostramos con `hotfix/respuesta-json-malformado`.
3. **Trazabilidad y auditoría** (requisito de gobernanza): los PR hacia `main` exigen aprobación, CODEOWNERS y checks, de modo que cada versión en producción queda asociada a un PR revisado, un run del pipeline, una imagen con el SHA y un release.
4. **Equipo pequeño de dos personas que aprende el flujo**: con trunk-based o GitHub Flow, un error de integración llegaría directo a producción. Git Flow da una etapa intermedia (`develop`) para estabilizar.
5. **Simplificación**: no usamos ramas `release/*` de larga vida (salvo que una liberación lo requiera) y mantenemos las `feature/*` cortas para evitar el principal problema de Git Flow (merges grandes).

Si el equipo madurara (más cobertura y *feature flags*), el paso natural sería migrar a **GitHub Flow o trunk-based**, ya que el pipeline actual soporta desplegar desde `main` en cada merge.

## 2. Estrategia aplicada en este repositorio

El repositorio usa **Git Flow simplificado**: `main` siempre refleja lo que está en producción y `develop` integra el trabajo terminado. Todo cambio entra por **pull request**; nadie hace push directo a `main` ni a `develop` (las reglas de protección lo impiden).

```
main      ●────────────●───────────────●──────────●─────────▶  (producción: cada merge despliega a EKS)
           \          / \             /  \        /
hotfix/*    \        /   \           /    ●──────●  hotfix/respuesta-json-malformado
             \      /     \         /             \
develop       ●────●───────●───────●───────────────●──────▶  (integración: CI en cada push)
               \  /         \     /
feature/*       ●●           ●───●   feature/alerta-stock-bajo
```

### Ramas

| Rama | Propósito | Nace de | Se integra en | Protección |
|---|---|---|---|---|
| `main` | Código en producción. Cada merge dispara el CD: staging → pruebas de aceptación → aprobación → producción. | — | — | PR obligatorio con **1 aprobación**, CODEOWNERS, checks de CI en verde, conversaciones resueltas, sin force-push ni borrado. |
| `develop` | Integración continua del trabajo terminado. Cada push ejecuta el CI completo y publica imágenes `:develop`. | `main` | `main` (PR de liberación) | PR obligatorio, checks de CI en verde, sin force-push ni borrado. |
| `feature/<descripcion>` | Una funcionalidad nueva. La descripción va en kebab-case y explica el cambio (`feature/alerta-stock-bajo`). | `develop` | `develop` | Temporal: se elimina al hacer merge. |
| `hotfix/<descripcion>` | Corrección urgente de producción (`hotfix/respuesta-json-malformado`). | `main` | `main` y luego back-merge a `develop` | Temporal: se elimina al hacer merge. |
| `release/<version>` | Opcional, para estabilizar una liberación grande. | `develop` | `main` | Temporal. |
| `dependabot/*` | PRs automáticos de actualización de dependencias. | `develop` | `develop` | Gestionadas por Dependabot. |

El job **Convenciones de ramas y PR** del pipeline valida automáticamente estas reglas: a `main` solo pueden llegar `develop`, `release/*` y `hotfix/*`; a `develop`, solo `feature/*`, `hotfix/*` o `main` (back-merge).

### Flujo de una funcionalidad

```bash
git switch develop && git pull
git switch -c feature/alerta-stock-bajo
# ... cambios + pruebas locales (npm test) ...
git commit -m "feat(productos): endpoint de productos con stock bajo"
git push -u origin feature/alerta-stock-bajo
gh pr create --base develop --title "feat(productos): alerta de stock bajo"
# CI en verde -> merge a develop -> PR de liberación develop -> main (requiere aprobación)
```

### Flujo de un hotfix

```bash
git switch main && git pull
git switch -c hotfix/respuesta-json-malformado
git commit -m "fix: responder 400 JSON ante cuerpo JSON malformado"
gh pr create --base main --title "hotfix: respuesta 400 JSON ante JSON malformado"
# aprobación + CI -> merge a main -> CD a producción
gh pr create --base develop --head main --title "chore: back-merge del hotfix a develop"
```

## 3. Convención de commits y títulos de PR

Se usa [Conventional Commits](https://www.conventionalcommits.org/es/): `tipo(alcance): descripción en imperativo`.

| Tipo | Uso |
|---|---|
| `feat` | Nueva funcionalidad |
| `fix` / `hotfix` | Corrección de errores |
| `ci` | Pipeline y automatización |
| `docs` | Documentación |
| `test` | Pruebas |
| `chore` / `build` | Mantenimiento, dependencias, imágenes |
| `refactor` / `perf` | Mejoras internas sin cambio funcional |

## 4. Versionado y trazabilidad

- Cada imagen se publica en **Amazon ECR** (registro del despliegue, con escaneo al publicar) y, si está configurado, en **Docker Hub**, con el **SHA completo del commit** (`tienda-productos:<sha>`) además de `develop` o `latest` (main).
- El despliegue fija ese SHA en los Deployments (`kustomize edit set image`) y lo anota en los pods (`tienda.cl/version`) y en `kubernetes.io/change-cause`: `kubectl rollout history` muestra qué run de GitHub Actions desplegó cada revisión.
- Tras un despliegue exitoso en producción, el pipeline crea el release `v1.0.<run>` apuntando al commit desplegado.
- El frontend muestra la versión (SHA corto) de cada microservicio en la cabecera.

## 5. Buenas prácticas acordadas (marco ágil)

1. Ramas cortas: una funcionalidad por rama, merge en pocos días.
2. Se actualiza la rama con `develop` antes de pedir revisión.
3. No se versionan secretos: `.env` está en `.gitignore`, las credenciales del clúster se generan dentro del clúster y los tokens viven en *GitHub Secrets*. Gitleaks y Trivy revisan cada PR.
4. Los PR usan la plantilla (`.github/pull_request_template.md`) e indican riesgos y rollback.
5. Dependabot abre PRs semanales contra `develop`; pasan por el mismo pipeline.
6. **Definition of Done** de cada historia (issue con plantilla `feature`): código con pruebas unitarias, pipeline en verde (Quality Gate de SonarCloud incluido), documentación actualizada, PR revisado e integrado en `develop`.
7. **Trabajo en iteraciones cortas**: cada sprint termina con un PR de liberación `develop → main`, que es la *review* del incremento desplegado en staging y producción.
8. **Revisión entre pares**: el revisor comprueba el código, los resultados del pipeline (SonarCloud, Trivy, Snyk) y el plan de rollback indicado en la plantilla del PR.
