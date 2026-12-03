// 测试 DSH 适配器：node scripts/dsh-ask.mjs "问题..."
import {askDsh} from '../lib/dsh-adapter.mjs';
const question = process.argv.slice(2).join(' ');
if (!question.trim()) { console.error('用法: node scripts/dsh-ask.mjs "问题"'); process.exit(2); }
const started = Date.now();
const result = await askDsh(question, { onLog: () => {} });
console.log('--- elapsed ' + Math.round((Date.now() - started) / 1000) + 's, exit ' + result.code + ' ---');
console.log(result.answer);
