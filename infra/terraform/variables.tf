variable "kubeconfig_path" {
  description = "Path to the kubeconfig for the target cluster."
  type        = string
  default     = "~/.kube/config"
}

variable "namespace" {
  description = "Namespace the platform is deployed into."
  type        = string
  default     = "signet"
}

variable "web_image" {
  description = "Container image for apps/web."
  type        = string
  default     = "signet/web:latest"
}

variable "orchestrator_image" {
  description = "Container image for services/orchestrator."
  type        = string
  default     = "signet/orchestrator:latest"
}

variable "replicas" {
  description = "Replica count for the web and orchestrator deployments."
  type        = number
  default     = 2
}

variable "llm_mode" {
  description = "LLM mode for the orchestrator. Live mode requires real secrets and provider keys."
  type        = string
  default     = "replay"

  validation {
    condition     = contains(["replay", "live"], var.llm_mode)
    error_message = "llm_mode must be \"replay\" or \"live\"."
  }
}

variable "approval_signing_secret" {
  description = "HMAC secret for signed dry-run diffs. Supply via TF_VAR_approval_signing_secret, never commit."
  type        = string
  sensitive   = true
}

variable "auth_jwt_secret" {
  description = "HS256 secret for approval JWTs. Supply via TF_VAR_auth_jwt_secret, never commit."
  type        = string
  sensitive   = true
}
