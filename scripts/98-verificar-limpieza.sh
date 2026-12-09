#!/usr/bin/env bash
# Verifica que no queden recursos del proyecto (clúster eft-tienda) que generen costo
source "$(dirname "$0")/env.sh"
v(){ [[ -z "$1" ]] && echo "   (ninguno) ✔" || echo "   $1"; }
echo "== Clústeres EKS ==";                         v "$(aws eks list-clusters --query clusters --output text)"
echo "== Instancias EC2 del clúster (no terminadas) =="; v "$(aws ec2 describe-instances --filters Name=tag:eks:cluster-name,Values=$CLUSTER Name=instance-state-name,Values=pending,running,stopping,stopped --query 'Reservations[].Instances[].InstanceId' --output text)"
echo "== Volúmenes EBS del clúster ==";              v "$(aws ec2 describe-volumes --filters Name=tag:eks:cluster-name,Values=$CLUSTER --query 'Volumes[].VolumeId' --output text)"
echo "== Load Balancers (ELB clásico / ALB / NLB) =="; v "$(aws elb describe-load-balancers --query 'LoadBalancerDescriptions[].LoadBalancerName' --output text) $(aws elbv2 describe-load-balancers --query 'LoadBalancers[].LoadBalancerName' --output text)" | sed 's/^    *$/   (ninguno) ✔/'
echo "== NAT Gateways activos ==";                   v "$(aws ec2 describe-nat-gateways --filter Name=state,Values=available,pending --query 'NatGateways[].NatGatewayId' --output text)"
echo "== Elastic IPs ==";                            v "$(aws ec2 describe-addresses --query 'Addresses[].PublicIp' --output text)"
echo "== VPC de eksctl ==";                          v "$(aws ec2 describe-vpcs --filters Name=tag:alpha.eksctl.io/cluster-name,Values=$CLUSTER --query 'Vpcs[].VpcId' --output text)"
echo "== Stacks CloudFormation de eksctl activos =="; v "$(aws cloudformation list-stacks --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE DELETE_FAILED ROLLBACK_COMPLETE CREATE_IN_PROGRESS DELETE_IN_PROGRESS --query "StackSummaries[?starts_with(StackName,'eksctl-$CLUSTER')].StackName" --output text)"
echo "== Log groups de CloudWatch del clúster ==";    v "$(aws logs describe-log-groups --query "logGroups[?contains(logGroupName,'$CLUSTER')].logGroupName" --output text)"
echo
echo "== Otros recursos de la cuenta NO creados por este proyecto (informativo) =="
aws ec2 describe-instances --filters Name=instance-state-name,Values=running,stopped --query "Reservations[].Instances[?!(Tags[?Key=='eks:cluster-name'])].[InstanceId,InstanceType,State.Name,Tags[?Key=='Name']|[0].Value]" --output text | sed 's/^/   /'
