## Descripción del cambio
<!-- ¿Qué cambia y por qué? Enlaza el issue si existe (Closes #N) -->

## Tipo de rama
- [ ] `feature/<descripcion>` → develop
- [ ] `hotfix/<descripcion>` → main (y luego back-merge a develop)
- [ ] `develop` / `release/*` → main (liberación)

## Verificación
- [ ] Pruebas unitarias locales (`npm test`) en los servicios modificados
- [ ] El pipeline CI está en verde (pruebas, SonarCloud, Snyk, Gitleaks, Trivy, CodeQL)
- [ ] Documentación actualizada (README / docs) si corresponde

## Riesgos y rollback
<!-- Impacto en producción y cómo revertir (kubectl rollout undo / revert del PR) -->
