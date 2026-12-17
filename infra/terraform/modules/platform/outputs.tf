output "namespace" {
  value = kubernetes_namespace.platform.metadata[0].name
}

output "web_service" {
  value = kubernetes_service.web.metadata[0].name
}

output "orchestrator_service" {
  value = kubernetes_service.orchestrator.metadata[0].name
}
