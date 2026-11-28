import app from './app.js';
import { startCheckConsumer } from './checkResults.js';

const port = process.env.PORT || 3002;
startCheckConsumer();
app.listen(port, () => console.log(`Serviço Incidentes ouvindo na porta ${port}.`));
