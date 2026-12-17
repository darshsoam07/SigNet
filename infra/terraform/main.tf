provider "kubernetes" {
  config_path = var.kubeconfig_path
}

module "platform" {
  source = "./modules/platform"

  namespace               = var.namespace
  web_image               = var.web_image
  orchestrator_image      = var.orchestrator_image
  replicas                = var.replicas
  llm_mode                = var.llm_mode
  approval_signing_secret = var.approval_signing_secret
  auth_jwt_secret         = var.auth_jwt_secret
}
