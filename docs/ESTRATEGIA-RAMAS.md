# Estrategia de ramificación y convenciones del repositorio

El repositorio usa **GitFlow simplificado**: `main` siempre refleja lo que está en producción y `develop` integra el trabajo terminado. Todo cambio entra por **pull request**; nadie hace push directo a `main` ni a `develop` (las reglas de protección lo impiden).

```
main      ●────────────●───────────────●──────────●─────────▶  (producción: cada merge despliega a EKS)
           \          / \             /  \        /
hotfix/*    \        /   \           /    ●──────●  hotfix/respuesta-json-malformado
             \      /     \         /             \
develop       ●────●───────●───────●───────────────●──────▶  (integración: CI en cada push)
               \  /         \     /
feature/*       ●●           ●───●   feature/alerta-stock-bajo
```

## Ramas

| Rama | Propósito | Nace de | Se integra en | Protección |
|---|---|---|---|---|
| `main` | Código en producción. Cada merge dispara el CD: staging → pruebas de aceptación → aprobación → producción. | — | — | PR obligatorio con **1 aprobación**, CODEOWNERS, checks de CI en verde, conversaciones resueltas, sin force-push ni borrado. |
| `develop` | Integración continua del trabajo terminado. Cada push ejecuta el CI completo y publica imágenes `:develop` en Docker Hub. | `main` | `main` (PR de liberación) | PR obligatorio, checks de CI en verde, sin force-push ni borrado. |
| `feature/<descripcion>` | Una funcionalidad nueva. La descripción va en kebab-case y explica el cambio (`feature/alerta-stock-bajo`). | `develop` | `develop` | Temporal: se elimina al hacer merge. |
| `hotfix/<descripcion>` | Corrección urgente de producción (`hotfix/respuesta-json-malformado`). | `main` | `main` y luego back-merge a `develop` | Temporal: se elimina al hacer merge. |
| `release/<version>` | Opcional, para estabilizar una liberación grande. | `develop` | `main` | Temporal. |
| `dependabot/*` | PRs automáticos de actualización de dependencias. | `develop` | `develop` | Gestionadas por Dependabot. |

El job **Convenciones de ramas y PR** del pipeline valida automáticamente estas reglas: a `main` solo pueden llegar `develop`, `release/*` y `hotfix/*`; a `develop`, solo `feature/*`, `hotfix/*` o `main` (back-merge).

## Flujo de una funcionalidad

```bash
git switch develop && git pull
git switch -c feature/alerta-stock-bajo
# ... cambios + pruebas locales (npm test) ...
git commit -m "feat(productos): endpoint de productos con stock bajo"
git push -u origin feature/alerta-stock-bajo
gh pr create --base develop --title "feat(productos): alerta de stock bajo"
# CI en verde -> merge a develop -> PR de liberación develop -> main (requiere aprobación)
```

## Flujo de un hotfix

```bash
git switch main && git pull
git switch -c hotfix/respuesta-json-malformado
git commit -m "fix: responder 400 JSON ante cuerpo JSON malformado"
gh pr create --base main --title "hotfix: respuesta 400 JSON ante JSON malformado"
# aprobación + CI -> merge a main -> CD a producción
gh pr create --base develop --head main --title "chore: back-merge del hotfix a develop"
```

## Convención de commits y títulos de PR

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

## Versionado y trazabilidad

- Cada imagen se publica en Docker Hub con el **SHA completo del commit** (`tienda-productos:<sha>`), además de `develop` o `latest` (main).
- El despliegue fija ese SHA en los Deployments (`kustomize edit set image`) y lo anota en los pods (`tienda.cl/version`) y en `kubernetes.io/change-cause`: `kubectl rollout history` muestra qué run de GitHub Actions desplegó cada revisión.
- Tras un despliegue exitoso en producción, el pipeline crea el release `v1.0.<run>` apuntando al commit desplegado.
- El frontend muestra la versión (SHA corto) de cada microservicio en la cabecera.

## Buenas prácticas acordadas

1. Ramas cortas: una funcionalidad por rama, merge en pocos días.
2. Se actualiza la rama con `develop` antes de pedir revisión.
3. No se versionan secretos: `.env` está en `.gitignore`, las credenciales del clúster se generan dentro del clúster y los tokens viven en *GitHub Secrets*. Gitleaks y Trivy revisan cada PR.
4. Los PR usan la plantilla (`.github/pull_request_template.md`) e indican riesgos y rollback.
5. Dependabot abre PRs semanales contra `develop`; pasan por el mismo pipeline.
