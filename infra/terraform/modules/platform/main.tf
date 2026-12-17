# Platform module skeleton: namespace, config, secrets and the two
# application deployments/services. MongoDB and Redis are expected from
# infra/k8s/data.yaml or a managed service; point mongodb_uri/redis_url
# at them. Mirrors the baseline manifests in infra/k8s/.

locals {
  labels = {
    "app.kubernetes.io/part-of" = "signet"
  }
}

resource "kubernetes_namespace" "platform" {
  metadata {
    name   = var.namespace
    labels = local.labels
  }
}

resource "kubernetes_config_map" "platform" {
  metadata {
    name      = "platform-config"
    namespace = kubernetes_namespace.platform.metadata[0].name
  }

  data = {
    LLM_MODE              = var.llm_mode
    MONGODB_URI           = var.mongodb_uri
    MONGODB_DB            = "signet"
    REDIS_URL             = var.redis_url
    AUTH_ALLOW_DEV_TOKENS = "false"
    LOG_LEVEL             = "INFO"
  }
}

resource "kubernetes_secret" "platform" {
  metadata {
    name      = "platform-secrets"
    namespace = kubernetes_namespace.platform.metadata[0].name
  }

  type = "Opaque"

  data = {
    APPROVAL_SIGNING_SECRET = var.approval_signing_secret
    AUTH_JWT_SECRET         = var.auth_jwt_secret
  }
}

resource "kubernetes_deployment" "orchestrator" {
  metadata {
    name      = "orchestrator"
    namespace = kubernetes_namespace.platform.metadata[0].name
    labels    = merge(local.labels, { "app.kubernetes.io/name" = "orchestrator" })
  }

  spec {
    replicas = var.replicas

    selector {
      match_labels = { "app.kubernetes.io/name" = "orchestrator" }
    }

    template {
      metadata {
        labels = merge(local.labels, { "app.kubernetes.io/name" = "orchestrator" })
      }

      spec {
        security_context {
          run_as_non_root = true
        }

        container {
          name  = "orchestrator"
          image = var.orchestrator_image

          port {
            container_port = 8000
          }

          env_from {
            config_map_ref {
              name = kubernetes_config_map.platform.metadata[0].name
            }
          }

          env_from {
            secret_ref {
              name = kubernetes_secret.platform.metadata[0].name
            }
          }

          readiness_probe {
            http_get {
              path = "/readyz"
              port = 8000
            }
            initial_delay_seconds = 5
            period_seconds        = 10
          }

          liveness_probe {
            http_get {
              path = "/healthz"
              port = 8000
            }
            initial_delay_seconds = 15
            period_seconds        = 20
          }

          resources {
            requests = {
              cpu    = "100m"
              memory = "256Mi"
            }
            limits = {
              cpu    = "500m"
              memory = "512Mi"
            }
          }

          security_context {
            allow_privilege_escalation = false
            read_only_root_filesystem  = true
            capabilities {
              drop = ["ALL"]
            }
          }
        }
      }
    }
  }
}

resource "kubernetes_service" "orchestrator" {
  metadata {
    name      = "orchestrator"
    namespace = kubernetes_namespace.platform.metadata[0].name
  }

  spec {
    selector = { "app.kubernetes.io/name" = "orchestrator" }

    port {
      name        = "http"
      port        = 8000
      target_port = 8000
    }
  }
}

resource "kubernetes_deployment" "web" {
  metadata {
    name      = "web"
    namespace = kubernetes_namespace.platform.metadata[0].name
    labels    = merge(local.labels, { "app.kubernetes.io/name" = "web" })
  }

  spec {
    replicas = var.replicas

    selector {
      match_labels = { "app.kubernetes.io/name" = "web" }
    }

    template {
      metadata {
        labels = merge(local.labels, { "app.kubernetes.io/name" = "web" })
      }

      spec {
        security_context {
          run_as_non_root = true
        }

        container {
          name  = "web"
          image = var.web_image

          port {
            container_port = 3000
          }

          readiness_probe {
            http_get {
              path = "/api/health"
              port = 3000
            }
            initial_delay_seconds = 5
            period_seconds        = 10
          }

          liveness_probe {
            http_get {
              path = "/api/health"
              port = 3000
            }
            initial_delay_seconds = 15
            period_seconds        = 20
          }

          resources {
            requests = {
              cpu    = "100m"
              memory = "256Mi"
            }
            limits = {
              cpu    = "500m"
              memory = "512Mi"
            }
          }

          security_context {
            allow_privilege_escalation = false
            read_only_root_filesystem  = true
            capabilities {
              drop = ["ALL"]
            }
          }
        }
      }
    }
  }
}

resource "kubernetes_service" "web" {
  metadata {
    name      = "web"
    namespace = kubernetes_namespace.platform.metadata[0].name
  }

  spec {
    selector = { "app.kubernetes.io/name" = "web" }

    port {
      name        = "http"
      port        = 3000
      target_port = 3000
    }
  }
}
