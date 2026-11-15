import {createServer} from 'node:http';
import {createFlyaiBridgeHandler} from './bridge.mjs';

const port = Number(process.env.PORT || 8789);
const host = process.env.FLYAI_BRIDGE_HOST || '127.0.0.1';
const server = createServer(createFlyaiBridgeHandler());
server.requestTimeout = 130000;
server.headersTimeout = 10000;
server.listen(port, host, () => process.stdout.write(`FlyAI bridge listening on ${host}:${port}\n`));
