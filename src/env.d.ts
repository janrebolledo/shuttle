interface Env {
  ALERTS: DurableObjectNamespace<import('./worker').AlertStore>;
  ANALYTICS: DurableObjectNamespace<import('./worker').AnalyticsStore>;
  ANALYTICS_ADMIN_TOKEN?: string;
}
