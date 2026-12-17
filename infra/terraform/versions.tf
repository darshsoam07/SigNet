terraform {
  required_version = ">= 1.6.0"

  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = "~> 2.30"
    }
  }

  # Configure a remote backend per environment before shared use, e.g.
  # backend "s3" { ... } — intentionally left to the operator.
}
