import { installContextualConsole } from '@uptime/observability';
installContextualConsole('core');

import app from './app.js';
import { startCoreMessaging, startMonitoring, sweepProvisionings } from './monitoringWorkflow.js';

const PORT = process.env.PORT || 3000;
startCoreMessaging();
void sweepProvisionings();

app.listen(PORT, () => {
  console.log(`🚀 UptimeCore API rodando em http://localhost:${PORT}`);

  // Dá inicio ao motor de monitoramento!
  startMonitoring();
});
