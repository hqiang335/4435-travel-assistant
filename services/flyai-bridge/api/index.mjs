import {fileURLToPath} from 'node:url';
import {createFlyaiBridgeHandler} from '../bridge.mjs';

const handler=createFlyaiBridgeHandler({env:{...process.env,
  FLYAI_CLI_PATH:process.env.FLYAI_CLI_PATH||fileURLToPath(new URL('../node_modules/@fly-ai/flyai-cli/dist/flyai-bundle.cjs',import.meta.url)),
}});
export default function handle(req,res){
  if(req.method==='GET')req.url='/healthz';
  return handler(req,res);
}
