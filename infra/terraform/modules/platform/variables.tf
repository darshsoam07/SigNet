variable "namespace" {
  type = string
}

variable "web_image" {
  type = string
}

variable "orchestrator_image" {
  type = string
}

variable "replicas" {
  type    = number
  default = 2
}

variable "llm_mode" {
  type    = string
  default = "replay"
}

variable "mongodb_uri" {
  type    = string
  default = "mongodb://mongodb:27017/signet"
}

variable "redis_url" {
  type    = string
  default = "redis://redis:6379/0"
}

variable "approval_signing_secret" {
  type      = string
  sensitive = true
}

variable "auth_jwt_secret" {
  type      = string
  sensitive = true
}
