const numerals = {零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
function number(value) {
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
  if (value === '半') return .5;
  if (value.includes('十')) { const [a,b] = value.split('十'); return (a ? numerals[a] : 1)*10+(b ? numerals[b] : 0); }
  return numerals[value];
}
export function requestedMode(question) {
  if (/打车|驾车|开车|出租车|网约车/.test(question)) return 'driving';
  if (/骑行|单车|骑车/.test(question)) return 'cycling';
  if (/公交|公共交通/.test(question)) return 'transit';
  if (/地铁/.test(question)) return 'subway';
  if (/步行|走路/.test(question)) return 'walking';
  return null;
}
export function isEditRequest(question) {
  const positive=question.replace(/(?:不|不要|不用|无需)(?:修改|改变|调整|替换)(?:原有|当前|现有|任何|原)?(?:行程|安排|地点|顺序)?/g,'');
  return /新增|加入|添加|加在|加到|加一站|加一家|加一个|加家|排入|安排进|安排在.{0,45}(之后|之前|后面|前面)|帮我.{0,20}安排|替换|换成|改成|改为|修改|多(?:停留|留|待|逛)|少(?:停留|留|待|逛)|再(?:停留|留|待|逛)|延长|缩短|优化|重排|调整.{0,12}(顺序|行程|安排|时长)/.test(positive);
}
export function durationRequest(question) {
  const m = question.match(/(多(?:停留|留|待|逛)|再(?:停留|留|待|逛)|延长|增加|少(?:停留|留|待|逛)|缩短|减少|改成|改为|调整为|停留|待)(?:到|为|成)?\s*([\d.零一二两三四五六七八九十半]+)\s*(?:个)?\s*(半)?\s*(小时|分钟|分|h)(?:\s*(半)|\s*([\d零一二两三四五六七八九十]+)\s*(?:分钟|分))?/i);
  if (!m) return null;
  let minutes = number(m[2]) * (/小时|h/i.test(m[4]) ? 60 : 1);
  if (m[3] || m[5]) minutes += /小时|h/i.test(m[4]) ? 30 : .5;
  if (m[6]) minutes += number(m[6]);
  if (!Number.isFinite(minutes) || !Number.isInteger(minutes)) return null;
  const relative = /^(多|再|延长|增加|少|缩短|减少)/.test(m[1]);
  return { minutes, relative, delta: /^(少|缩短|减少)/.test(m[1]) ? -minutes : minutes };
}
