#!/usr/bin/env bash
# Despliegue continuo a EKS (lo ejecuta GitHub Actions).
# Entradas: AMBIENTE (staging|production), NAMESPACE, CLUSTER_NAME, AWS_REGION, GITHUB_SHA
# Registro de imágenes: Amazon ECR de la cuenta (los nodos EKS lo leen con LabRole; Docker Hub es un espejo opcional)
set -euo pipefail
: "${AMBIENTE:?}" "${NAMESPACE:?}" "${CLUSTER_NAME:?}" "${AWS_REGION:?}"
REGISTRY="${REGISTRY:-$(aws sts get-caller-identity --query Account --output text).dkr.ecr.$AWS_REGION.amazonaws.com}"
SHA="${GITHUB_SHA:-$(git rev-parse HEAD)}"
MANIFIESTO="${RUNNER_TEMP:-.}/manifiesto-$AMBIENTE.yaml"
OVERLAY="k8s/overlays/$AMBIENTE"

aws eks update-kubeconfig --name "$CLUSTER_NAME" --region "$AWS_REGION" >/dev/null
kubectl version --client=false -o json | jq -r '"Servidor Kubernetes: " + .serverVersion.gitVersion'

# 1) Namespace con inyección de Istio y credenciales de BD generadas en el clúster (nunca en Git)
kubectl apply -f "$OVERLAY/namespace.yaml"
if ! kubectl -n "$NAMESPACE" get secret mysql-credentials >/dev/null 2>&1; then
  kubectl -n "$NAMESPACE" create secret generic mysql-credentials \
    --from-literal=root-password="$(openssl rand -hex 24)" \
    --from-literal=app-password="$(openssl rand -hex 24)"
  echo "Secret mysql-credentials creado"
fi

# 2) Fijar versión exacta: imagen = SHA del commit (trazabilidad commit -> imagen -> pod)
cat >> "$OVERLAY/kustomization.yaml" <<YAML
  - target: { kind: Deployment, name: "productos|pedidos|frontend" }
    patch: |-
      - op: add
        path: /spec/template/metadata/annotations/tienda.cl~1version
        value: "$SHA"
      - op: add
        path: /metadata/annotations
        value:
          kubernetes.io/change-cause: "GitHub Actions run ${GITHUB_RUN_ID:-local} commit $SHA"
          tienda.cl/repositorio: "${GITHUB_REPOSITORY:-local}"
YAML
(
  cd "$OVERLAY"
  for s in productos pedidos frontend; do
    kustomize edit set image "tienda-$s=$REGISTRY/tienda-$s:$SHA"
  done
)
kustomize build --load-restrictor LoadRestrictionsNone "$OVERLAY" > "$MANIFIESTO"
grep -E "image:" "$MANIFIESTO" | sort -u

# 3) Validación del servidor + aplicación declarativa
kubectl apply --dry-run=server -f "$MANIFIESTO" >/dev/null
kubectl apply -f "$MANIFIESTO"

# 4) Esperar el rollout (falla el job si no queda sano)
for d in mysql productos pedidos frontend; do
  kubectl -n "$NAMESPACE" rollout status "deploy/$d" --timeout=420s
done
kubectl -n "$NAMESPACE" get pods -o wide
kubectl -n "$NAMESPACE" get hpa

# El ELB del Learner Lab no tiene certificado TLS (sin dominio/ACM): el esquema es configurable
ESQUEMA="${ESQUEMA:-http}"
INGRESS=$(kubectl -n istio-system get svc istio-ingressgateway -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')
echo "ingress=$INGRESS" >> "${GITHUB_OUTPUT:-/dev/null}"
echo "url=$ESQUEMA://$INGRESS/" >> "${GITHUB_OUTPUT:-/dev/null}"
{
  echo "### Despliegue $AMBIENTE"
  echo "- Namespace: \`$NAMESPACE\` · Commit: \`$SHA\`"
  echo "- Ingress: $ESQUEMA://$INGRESS/ $( [[ "$AMBIENTE" = staging ]] && echo '(cabecera Host: staging.tienda.local)')"
  echo '```'; kubectl -n "$NAMESPACE" get deploy -o wide; echo '```'
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
