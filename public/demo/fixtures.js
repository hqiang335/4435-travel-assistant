export const clone = x => JSON.parse(JSON.stringify(x));
export const places = [
    { id: 'tea', name: '鹤鸣茶社', kind: '茶馆', area: '人民公园 · 青羊区', x: 210, y: 260, emoji: '茶', duration: 45, cost: 30 },
    { id: 'park', name: '人民公园', kind: '公园', area: '祠堂街 · 青羊区', x: 245, y: 340, emoji: '园', duration: 75, cost: 0 },
    { id: 'coffee', name: '街角休息', kind: '休息', area: '人民公园附近 · 模拟活动位置', x: 355, y: 300, emoji: '歇', duration: 60, cost: null },
    { id: 'lunch', name: '午餐时间', kind: '餐饮', area: '天府广场附近 · 模拟活动位置', x: 445, y: 385, emoji: '食', duration: 60, cost: 45 },
    { id: 'museum', name: '成都博物馆', kind: '景点', area: '天府广场 · 青羊区', x: 510, y: 285, emoji: '博', duration: 90, cost: 0 },
    { id: 'hotel', name: '返回住处', kind: '酒店', area: '春熙路附近 · 模拟住宿位置', x: 760, y: 310, emoji: '宿', duration: 30, cost: 120 },
    { id: 'kuan', name: '宽窄巷子', kind: '街区', area: '长顺上街 · 青羊区', x: 240, y: 140, emoji: '巷', duration: 90, cost: 0 },
    { id: 'daci', name: '大慈寺', kind: '景点', area: '太古里 · 锦江区', x: 790, y: 440, emoji: '寺', duration: 60, cost: 0 },
    { id: 'book', name: '方所书店', kind: '室内', area: '太古里 · 锦江区', x: 610, y: 170, emoji: '书', duration: 45, cost: 0 },
    { id: 'station', name: '成都东站', kind: '车站', area: '成华区 · 返程锚点', x: 890, y: 580, emoji: '站', duration: 30, cost: null }
];
const providerIds = { tea: 'B0FFH4YYGC', park: 'B001C7X8QA', museum: 'B001C8SBG2', kuan: 'B001C7YCM4', daci: 'B001C00869', book: 'B0FFGHAK5B', station: 'B001C80DL2' };
for (const p of places) {
    p.providerId = providerIds[p.id] || null;
    p.coordinateSystem = 'GCJ-02';
}
// Durations below are authored synthetic test inputs, never real routing results.
export const matrix = { 'tea:park': 20, 'park:coffee': 10, 'coffee:lunch': 15, 'lunch:museum': 15, 'museum:hotel': 25, 'park:lunch': 20, 'park:book': 25, 'book:lunch': 20, 'kuan:daci': 35, 'daci:station': 45 };
export function samplePlaces(city) {
    return [
        ['park', '城市公园', '公园', 60],
        ['tea', '街角茶馆', '茶馆', 45],
        ['museum', '市民展馆', '景点', 90],
        ['lunch', '午餐地点', '餐饮', 60],
    ].map(([id, name, kind, duration]) => ({
        id: 'sample-' + id, name: name + '（示例）', kind, duration, cost: null, city,
        area: city + ' · 示例地点，非真实地址', provider: 'fixture', providerId: null, coordinateSystem: 'GCJ-02',
    }));
}
export function legacyInitial(empty = false) {
    return { schema: 1, version: 1, title: '在成都，慢一点', party: 2, budget: 600, day: 1, favorites: ['kuan', 'daci', 'book'], activities: empty ? [] : [
            { id: 'a1', place: 'tea', day: 1, duration: 45, start: 540, done: true },
            { id: 'a2', place: 'park', day: 1, duration: 75 },
            { id: 'a3', place: 'coffee', day: 1, duration: 60 },
            { id: 'a4', place: 'lunch', day: 1, duration: 60 },
            { id: 'a5', place: 'museum', day: 1, duration: 90, locked: true, fixed: 870, reason: '14:30 预约入场（模拟）' },
            { id: 'a6', place: 'hotel', day: 1, duration: 30, locked: true, fixed: 1080, reason: '18:00 返回已订住处（模拟）' },
            { id: 'b1', place: 'kuan', day: 2, duration: 90 },
            { id: 'b2', place: 'daci', day: 2, duration: 60 },
            { id: 'b3', place: 'station', day: 2, duration: 30, locked: true, fixed: 960, reason: '16:00 到站，预留返程缓冲（模拟）' }
        ], paid: [{ id: 'hotel-paid', name: '已订住处 · 1 晚', amount: 240, scope: 'group', status: 'paid' }] };
}
