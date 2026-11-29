import { installContextualConsole } from '@uptime/observability';
installContextualConsole('incidents');

import app from './app.js';
import { startIncidentsMessaging } from './checkResults.js';

const port = process.env.PORT || 3002;
startIncidentsMessaging();
app.listen(port, () => console.log(`Serviço Incidentes ouvindo na porta ${port}.`));
