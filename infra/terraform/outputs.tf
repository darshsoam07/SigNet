output "namespace" {
  description = "Namespace the platform was deployed into."
  value       = module.platform.namespace
}

output "web_service" {
  description = "Web service name (port 3000)."
  value       = module.platform.web_service
}

output "orchestrator_service" {
  description = "Orchestrator service name (port 8000)."
  value       = module.platform.orchestrator_service
}
